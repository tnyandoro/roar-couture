-- ROAR COUTURE order and inventory reservation foundation.
-- Apply after the initial commerce schema and product administration migrations.

alter table public.product_variants
  add column if not exists reserved_quantity integer not null default 0
  check (reserved_quantity >= 0 and reserved_quantity <= stock_quantity);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique default ('RC-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))),
  idempotency_key text not null unique,
  customer_name text not null,
  customer_email text not null,
  customer_phone text not null,
  shipping_address jsonb not null,
  currency text not null check (currency in ('USD', 'ZAR')),
  subtotal_cents integer not null check (subtotal_cents > 0),
  total_cents integer not null check (total_cents > 0),
  status text not null default 'pending_payment' check (status in ('pending_payment', 'paid', 'cancelled', 'expired')),
  payment_status text not null default 'pending' check (payment_status in ('pending', 'succeeded', 'failed', 'cancelled', 'refunded')),
  payment_provider text,
  payment_reference text,
  expires_at timestamptz not null default (now() + interval '30 minutes'),
  paid_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  product_id uuid not null references public.products(id) on delete restrict,
  product_variant_id uuid not null references public.product_variants(id) on delete restrict,
  product_name text not null,
  product_slug text not null,
  size text not null,
  sku text,
  unit_price_cents integer not null check (unit_price_cents > 0),
  currency text not null check (currency in ('USD', 'ZAR')),
  quantity integer not null check (quantity > 0),
  line_total_cents integer not null check (line_total_cents > 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_orders_status_created on public.orders(status, created_at desc);
create index if not exists idx_orders_customer_email on public.orders(customer_email, created_at desc);
create index if not exists idx_order_items_order on public.order_items(order_id);
create index if not exists idx_product_variants_available on public.product_variants(product_id, is_active, stock_quantity, reserved_quantity);

alter table public.orders enable row level security;
alter table public.order_items enable row level security;

-- RLS controls row access; revoke table privileges as a second security boundary.
revoke all on table public.orders from public;
revoke all on table public.orders from anon;
revoke all on table public.orders from authenticated;
revoke all on table public.order_items from public;
revoke all on table public.order_items from anon;
revoke all on table public.order_items from authenticated;
grant all on table public.orders to service_role;
grant all on table public.order_items to service_role;

-- No anonymous or authenticated policies are created. Customer order data is
-- only accessed through the trusted server-side service role.

create or replace function public.create_store_order(
  p_idempotency_key text,
  p_customer jsonb,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_existing public.orders%rowtype;
  v_order public.orders%rowtype;
  v_item record;
  v_variant record;
  v_snapshot jsonb := '[]'::jsonb;
  v_currency text;
  v_subtotal bigint := 0;
  v_line_total bigint;
  v_item_count integer := 0;
begin
  if p_idempotency_key is null or length(p_idempotency_key) < 16 or length(p_idempotency_key) > 128 then
    raise exception 'A valid idempotency key is required' using errcode = '22023';
  end if;
  if coalesce(jsonb_typeof(p_customer), '') <> 'object'
    or coalesce(length(trim(p_customer->>'full_name')), 0) not between 2 and 120
    or coalesce(length(trim(p_customer->>'email')), 0) not between 5 and 254
    or coalesce(length(trim(p_customer->>'phone')), 0) not between 7 and 32
    or coalesce(jsonb_typeof(p_customer->'shipping_address'), '') <> 'object' then
    raise exception 'Valid customer contact and shipping details are required' using errcode = '22023';
  end if;
  if coalesce(jsonb_typeof(p_items), '') <> 'array' or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 30 then
    raise exception 'An order must contain between 1 and 30 product sizes' using errcode = '22023';
  end if;

  -- Serialise retries with the same key to prevent duplicate orders/reservations.
  perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key, 0));

  select * into v_existing from public.orders where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object(
      'id', v_existing.id, 'order_number', v_existing.order_number,
      'currency', v_existing.currency, 'subtotal_cents', v_existing.subtotal_cents,
      'total_cents', v_existing.total_cents, 'status', v_existing.status, 'created', false
    );
  end if;

  for v_item in
    select x.variant_id, sum(x.quantity)::integer as quantity
    from jsonb_to_recordset(p_items) as x(variant_id uuid, quantity integer)
    group by x.variant_id
    order by x.variant_id
  loop
    if v_item.variant_id is null or v_item.quantity is null or v_item.quantity < 1 or v_item.quantity > 20 then
      raise exception 'Each item needs a valid size and quantity between 1 and 20' using errcode = '22023';
    end if;

    select
      pv.id as variant_id, pv.product_id, pv.size, pv.sku,
      pv.stock_quantity, pv.reserved_quantity, pv.is_active as variant_active,
      p.slug, p.name, p.price_cents, p.currency, p.is_active as product_active
    into v_variant
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
    where pv.id = v_item.variant_id
    for update of pv, p;

    if not found then
      raise exception 'One or more selected products are no longer available' using errcode = 'P0001';
    end if;
    if not v_variant.variant_active or not v_variant.product_active then
      raise exception 'One or more selected products are no longer available' using errcode = 'P0001';
    end if;
    if v_variant.price_cents <= 0 then
      raise exception 'One or more selected products cannot be purchased at this price' using errcode = 'P0001';
    end if;
    if v_variant.stock_quantity - v_variant.reserved_quantity < v_item.quantity then
      raise exception 'Insufficient stock for size %', v_variant.size using errcode = 'P0001';
    end if;

    if v_currency is null then
      v_currency := v_variant.currency;
    elsif v_currency <> v_variant.currency then
      raise exception 'An order cannot contain products in different currencies' using errcode = '22023';
    end if;

    v_line_total := v_variant.price_cents::bigint * v_item.quantity;
    if v_line_total > 2147483647 or v_subtotal + v_line_total > 2147483647 then
      raise exception 'Order total is too large' using errcode = '22003';
    end if;
    v_subtotal := v_subtotal + v_line_total;
    v_item_count := v_item_count + 1;

    update public.product_variants
      set reserved_quantity = reserved_quantity + v_item.quantity, updated_at = now()
      where id = v_variant.variant_id;

    v_snapshot := v_snapshot || jsonb_build_array(jsonb_build_object(
      'product_id', v_variant.product_id,
      'product_variant_id', v_variant.variant_id,
      'product_name', v_variant.name,
      'product_slug', v_variant.slug,
      'size', v_variant.size,
      'sku', v_variant.sku,
      'unit_price_cents', v_variant.price_cents,
      'currency', v_variant.currency,
      'quantity', v_item.quantity,
      'line_total_cents', v_line_total
    ));
  end loop;

  if v_item_count = 0 or v_subtotal <= 0 then
    raise exception 'The order contains no purchasable items' using errcode = '22023';
  end if;

  insert into public.orders (
    idempotency_key, customer_name, customer_email, customer_phone,
    shipping_address, currency, subtotal_cents, total_cents
  ) values (
    p_idempotency_key, trim(p_customer->>'full_name'),
    lower(trim(p_customer->>'email')), trim(p_customer->>'phone'),
    p_customer->'shipping_address', v_currency, v_subtotal::integer, v_subtotal::integer
  ) returning * into v_order;

  insert into public.order_items (
    order_id, product_id, product_variant_id, product_name, product_slug,
    size, sku, unit_price_cents, currency, quantity, line_total_cents
  )
  select
    v_order.id, x.product_id, x.product_variant_id, x.product_name, x.product_slug,
    x.size, x.sku, x.unit_price_cents, x.currency, x.quantity, x.line_total_cents
  from jsonb_to_recordset(v_snapshot) as x(
    product_id uuid, product_variant_id uuid, product_name text, product_slug text,
    size text, sku text, unit_price_cents integer, currency text,
    quantity integer, line_total_cents bigint
  );

  return jsonb_build_object(
    'id', v_order.id, 'order_number', v_order.order_number,
    'currency', v_order.currency, 'subtotal_cents', v_order.subtotal_cents,
    'total_cents', v_order.total_cents, 'status', v_order.status, 'created', true
  );
end;
$$;


-- Release timed-out reservations. The API invokes this before displaying stock
-- and before accepting a new order, so abandoned checkout attempts do not
-- permanently reduce availability.
create or replace function public.expire_pending_store_orders()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order record;
  v_item record;
  v_expired_count integer := 0;
begin
  for v_order in
    select id
    from public.orders
    where status = 'pending_payment' and expires_at <= now()
    order by expires_at
    for update skip locked
  loop
    for v_item in
      select product_variant_id, sum(quantity)::integer as quantity
      from public.order_items
      where order_id = v_order.id
      group by product_variant_id
      order by product_variant_id
    loop
      update public.product_variants
        set reserved_quantity = greatest(0, reserved_quantity - v_item.quantity),
            updated_at = now()
        where id = v_item.product_variant_id;
    end loop;

    update public.orders
      set status = 'expired', payment_status = 'failed',
          cancelled_at = now(), updated_at = now()
      where id = v_order.id;
    v_expired_count := v_expired_count + 1;
  end loop;
  return v_expired_count;
end;
$$;

revoke all on function public.expire_pending_store_orders() from public;
revoke all on function public.expire_pending_store_orders() from anon;
revoke all on function public.expire_pending_store_orders() from authenticated;
grant execute on function public.expire_pending_store_orders() to service_role;

revoke all on function public.create_store_order(text, jsonb, jsonb) from public;
revoke all on function public.create_store_order(text, jsonb, jsonb) from anon;
revoke all on function public.create_store_order(text, jsonb, jsonb) from authenticated;
grant execute on function public.create_store_order(text, jsonb, jsonb) to service_role;
