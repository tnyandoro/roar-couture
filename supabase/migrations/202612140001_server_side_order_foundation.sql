-- Server-authoritative order creation and inventory reservations.
-- Checkout remains disabled until the Linkwa integration is verified.

alter table public.product_variants
  add column if not exists reserved_quantity integer not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'product_variants_reserved_quantity_nonnegative'
      and conrelid = 'public.product_variants'::regclass
  ) then
    alter table public.product_variants
      add constraint product_variants_reserved_quantity_nonnegative
      check (reserved_quantity >= 0);
  end if;
end $$;

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  idempotency_key uuid not null unique,
  status text not null default 'pending_payment'
    check (status in ('pending_payment', 'paid', 'payment_failed', 'cancelled', 'expired', 'fulfilled')),
  customer_name text not null,
  customer_email text not null,
  customer_phone text not null,
  shipping_address jsonb not null default '{}'::jsonb,
  currency text not null check (currency in ('USD', 'ZAR')),
  subtotal_cents bigint not null check (subtotal_cents > 0),
  total_cents bigint not null check (total_cents > 0),
  reservation_expires_at timestamptz not null,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  variant_id uuid references public.product_variants(id) on delete set null,
  product_name text not null,
  product_slug text not null,
  size text not null,
  sku text,
  image_url text,
  unit_price_cents bigint not null check (unit_price_cents > 0),
  quantity integer not null check (quantity > 0),
  line_total_cents bigint not null check (line_total_cents > 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_orders_status_expiry
  on public.orders(status, reservation_expires_at);
create index if not exists idx_orders_created
  on public.orders(created_at desc);
create index if not exists idx_order_items_order
  on public.order_items(order_id);

alter table public.orders enable row level security;
alter table public.order_items enable row level security;
revoke all on public.orders, public.order_items from anon, authenticated;
grant all on public.orders, public.order_items to service_role;

create or replace function public.expire_pending_orders()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  expired_order record;
  reserved_item record;
  expired_count integer := 0;
begin
  for expired_order in
    select id from public.orders
    where status = 'pending_payment' and reservation_expires_at <= now()
    order by reservation_expires_at
    for update skip locked
  loop
    for reserved_item in
      select variant_id, quantity from public.order_items
      where order_id = expired_order.id and variant_id is not null
    loop
      update public.product_variants
      set reserved_quantity = greatest(0, reserved_quantity - reserved_item.quantity),
          updated_at = now()
      where id = reserved_item.variant_id;
    end loop;

    update public.orders
    set status = 'expired', updated_at = now()
    where id = expired_order.id and status = 'pending_payment';
    expired_count := expired_count + 1;
  end loop;
  return expired_count;
end;
$$;

create or replace function public.create_pending_order(
  p_customer_name text,
  p_customer_email text,
  p_customer_phone text,
  p_shipping_address jsonb,
  p_items jsonb,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  existing_order public.orders%rowtype;
  item jsonb;
  variant_row record;
  order_id uuid;
  order_ref text;
  order_currency text;
  order_subtotal bigint := 0;
  item_quantity integer;
begin
  if p_idempotency_key is null then
    raise exception 'An idempotency key is required.';
  end if;

  -- Serialize retries that reuse the same key before checking for an order.
  perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text, 0));

  select * into existing_order from public.orders
  where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object(
      'created', false, 'order_id', existing_order.id,
      'order_number', existing_order.order_number, 'status', existing_order.status,
      'currency', existing_order.currency, 'total_cents', existing_order.total_cents,
      'reservation_expires_at', existing_order.reservation_expires_at
    );
  end if;

  if length(trim(coalesce(p_customer_name, ''))) < 2
    or length(trim(coalesce(p_customer_name, ''))) > 120
    or length(trim(coalesce(p_customer_email, ''))) > 254
    or trim(coalesce(p_customer_email, '')) !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$'
    or length(trim(coalesce(p_customer_phone, ''))) < 5
    or length(trim(coalesce(p_customer_phone, ''))) > 30
    or jsonb_typeof(p_items) <> 'array'
    or jsonb_array_length(p_items) < 1
    or jsonb_array_length(p_items) > 20 then
    raise exception 'Order details are invalid.';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_items) as x(variant_id uuid, quantity integer)
    group by variant_id having count(*) > 1
  ) then
    raise exception 'Each product size may appear only once in an order.';
  end if;

  perform public.expire_pending_orders();

  -- Lock and reserve each variant in a deterministic order. The transaction
  -- rolls back every reservation if any line fails validation.
  for item in
    select value from jsonb_array_elements(p_items)
    order by value->>'variant_id'
  loop
    if coalesce(item->>'quantity', '') !~ '^[1-9][0-9]*$' then
      raise exception 'Each quantity must be a positive whole number.';
    end if;
    item_quantity := (item->>'quantity')::integer;
    if item_quantity > 10 then
      raise exception 'A maximum of 10 units per size may be ordered.';
    end if;

    select pv.id, pv.product_id, pv.size, pv.sku, pv.stock_quantity,
           pv.reserved_quantity, p.slug, p.name, p.price_cents,
           p.currency, p.images
      into variant_row
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
    where pv.id = (item->>'variant_id')::uuid
      and pv.is_active = true and p.is_active = true
    for update of pv, p;

    if not found then
      raise exception 'A selected product size is no longer available.';
    end if;
    if variant_row.stock_quantity - variant_row.reserved_quantity < item_quantity then
      raise exception 'There is not enough stock for one or more selected sizes.';
    end if;
    if variant_row.price_cents <= 0 then
      raise exception 'A selected product has an invalid price.';
    end if;
    if order_currency is null then
      order_currency := variant_row.currency;
    elsif order_currency <> variant_row.currency then
      raise exception 'An order cannot contain products in different currencies.';
    end if;

    order_subtotal := order_subtotal + (variant_row.price_cents::bigint * item_quantity);
    update public.product_variants
    set reserved_quantity = reserved_quantity + item_quantity,
        updated_at = now()
    where id = variant_row.id;
  end loop;

  order_id := gen_random_uuid();
  order_ref := 'RC-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));

  insert into public.orders (
    id, order_number, idempotency_key, customer_name, customer_email,
    customer_phone, shipping_address, currency, subtotal_cents, total_cents,
    reservation_expires_at
  ) values (
    order_id, order_ref, p_idempotency_key, trim(p_customer_name),
    lower(trim(p_customer_email)), trim(p_customer_phone),
    coalesce(p_shipping_address, '{}'::jsonb), order_currency,
    order_subtotal, order_subtotal, now() + interval '15 minutes'
  );

  for item in select value from jsonb_array_elements(p_items)
  loop
    select pv.id, pv.product_id, pv.size, pv.sku,
           p.slug, p.name, p.price_cents, p.images
      into variant_row
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
    where pv.id = (item->>'variant_id')::uuid;

    item_quantity := (item->>'quantity')::integer;
    insert into public.order_items (
      order_id, product_id, variant_id, product_name, product_slug,
      size, sku, image_url, unit_price_cents, quantity, line_total_cents
    ) values (
      order_id, variant_row.product_id, variant_row.id, variant_row.name,
      variant_row.slug, variant_row.size, variant_row.sku,
      variant_row.images[1], variant_row.price_cents,
      item_quantity, variant_row.price_cents::bigint * item_quantity
    );
  end loop;

  return jsonb_build_object(
    'created', true, 'order_id', order_id, 'order_number', order_ref,
    'status', 'pending_payment', 'currency', order_currency,
    'total_cents', order_subtotal,
    'reservation_expires_at', now() + interval '15 minutes'
  );
end;
$$;

revoke all on function public.expire_pending_orders() from public, anon, authenticated;
revoke all on function public.create_pending_order(text, text, text, jsonb, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.expire_pending_orders() to service_role;
grant execute on function public.create_pending_order(text, text, text, jsonb, jsonb, uuid) to service_role;
