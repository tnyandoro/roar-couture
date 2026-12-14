-- Durable Linkwa payment-attempt and webhook ledger.
-- This migration does not enable checkout or call Linkwa. Provider requests and
-- signature verification remain server-side and must follow the official API spec.

alter table public.orders
  add column if not exists payment_status text not null default 'pending',
  add column if not exists payment_provider text,
  add column if not exists payment_reference text,
  add column if not exists paid_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'orders_payment_status_check'
      and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders
      add constraint orders_payment_status_check
      check (payment_status in ('pending', 'succeeded', 'failed', 'cancelled', 'refunded'));
  end if;
end $$;

create table if not exists public.payment_attempts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  provider text not null check (provider = 'linkwa'),
  idempotency_key uuid not null,
  amount_cents bigint not null check (amount_cents > 0),
  currency text not null check (currency in ('USD', 'ZAR')),
  status text not null default 'pending'
    check (status in ('pending', 'succeeded', 'failed', 'cancelled', 'expired')),
  provider_reference text,
  external_payment_link_id text,
  checkout_url text,
  failure_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (provider, idempotency_key)
);

create unique index if not exists payment_attempts_external_link_unique
  on public.payment_attempts(provider, external_payment_link_id)
  where external_payment_link_id is not null;

create unique index if not exists payment_attempts_provider_reference_unique
  on public.payment_attempts(provider, provider_reference)
  where provider_reference is not null;

create unique index if not exists payment_attempts_one_pending_per_order
  on public.payment_attempts(order_id)
  where status = 'pending';

create index if not exists payment_attempts_order_created
  on public.payment_attempts(order_id, created_at desc);

create table if not exists public.payment_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider = 'linkwa'),
  event_id text not null check (length(event_id) between 1 and 200),
  event_type text not null check (length(event_type) between 1 and 120),
  payload_sha256 text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  signature_verified boolean not null default false,
  processing_status text not null default 'received'
    check (processing_status in ('received', 'processed', 'ignored', 'failed')),
  payment_attempt_id uuid references public.payment_attempts(id) on delete set null,
  order_id uuid references public.orders(id) on delete set null,
  failure_code text,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (provider, event_id)
);

create index if not exists payment_webhook_events_received
  on public.payment_webhook_events(received_at desc);

alter table public.payment_attempts enable row level security;
alter table public.payment_webhook_events enable row level security;
revoke all on public.payment_attempts, public.payment_webhook_events from anon, authenticated;
grant all on public.payment_attempts, public.payment_webhook_events to service_role;

-- Create one pending Linkwa attempt for an existing, unexpired order. The order
-- row lock serialises concurrent checkout clicks for the same order.
create or replace function public.create_linkwa_payment_attempt(
  p_order_id uuid,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_order public.orders%rowtype;
  v_attempt public.payment_attempts%rowtype;
  v_expiry timestamptz;
begin
  if p_order_id is null or p_idempotency_key is null then
    raise exception 'An order and idempotency key are required.'
      using errcode = '22023';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found.' using errcode = 'P0002';
  end if;

  select * into v_attempt
  from public.payment_attempts
  where provider = 'linkwa' and idempotency_key = p_idempotency_key;

  if found then
    if v_attempt.order_id <> p_order_id then
      raise exception 'The payment idempotency key belongs to another order.'
        using errcode = '22023';
    end if;
    return jsonb_build_object(
      'created', false, 'attempt_id', v_attempt.id,
      'order_id', v_attempt.order_id, 'amount_cents', v_attempt.amount_cents,
      'currency', v_attempt.currency, 'status', v_attempt.status
    );
  end if;

  if v_order.status <> 'pending_payment'
    or coalesce(to_jsonb(v_order)->>'payment_status', 'pending') <> 'pending' then
    raise exception 'Only pending-payment orders can start checkout.'
      using errcode = '22023';
  end if;

  v_expiry := coalesce(
    (to_jsonb(v_order)->>'expires_at')::timestamptz,
    (to_jsonb(v_order)->>'reservation_expires_at')::timestamptz
  );
  if v_expiry is not null and v_expiry <= now() then
    raise exception 'The order reservation has expired.'
      using errcode = '22023';
  end if;

  if exists (
    select 1 from public.payment_attempts
    where order_id = p_order_id and status = 'pending'
  ) then
    raise exception 'A payment attempt is already in progress.'
      using errcode = '23505';
  end if;

  insert into public.payment_attempts (
    order_id, provider, idempotency_key, amount_cents, currency
  ) values (
    p_order_id, 'linkwa', p_idempotency_key, v_order.total_cents, v_order.currency
  )
  returning * into v_attempt;

  return jsonb_build_object(
    'created', true, 'attempt_id', v_attempt.id,
    'order_id', v_attempt.order_id, 'amount_cents', v_attempt.amount_cents,
    'currency', v_attempt.currency, 'status', v_attempt.status
  );
end;
$$;

-- Call only after the server has verified Linkwa's signed event and confirmed
-- the transaction status/reference/amount with Linkwa. This is the single
-- transactional point that consumes reserved stock and marks the order paid.
create or replace function public.finalize_linkwa_payment_attempt(
  p_attempt_id uuid,
  p_provider_reference text,
  p_amount_cents bigint,
  p_currency text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_attempt public.payment_attempts%rowtype;
  v_order public.orders%rowtype;
  v_item record;
  v_variant record;
  v_variant_id uuid;
  v_expiry timestamptz;
  v_item_count integer := 0;
begin
  if p_attempt_id is null
    or length(trim(coalesce(p_provider_reference, ''))) not between 1 and 200
    or p_amount_cents is null or p_amount_cents <= 0
    or p_currency is null or p_currency not in ('USD', 'ZAR') then
    raise exception 'A valid payment attempt, provider reference, amount and currency are required.'
      using errcode = '22023';
  end if;

  select * into v_attempt
  from public.payment_attempts
  where id = p_attempt_id
  for update;

  if not found then
    raise exception 'Payment attempt not found.' using errcode = 'P0002';
  end if;

  if v_attempt.status = 'succeeded' then
    if v_attempt.provider_reference = p_provider_reference
      and v_attempt.amount_cents = p_amount_cents
      and v_attempt.currency = p_currency then
      return jsonb_build_object(
        'processed', false, 'already_processed', true,
        'order_id', v_attempt.order_id, 'attempt_id', v_attempt.id
      );
    end if;
    raise exception 'The completed payment attempt does not match this provider transaction.'
      using errcode = '22023';
  end if;

  if v_attempt.status <> 'pending' then
    raise exception 'Only pending payment attempts can be completed.'
      using errcode = '22023';
  end if;

  if v_attempt.amount_cents <> p_amount_cents or v_attempt.currency <> p_currency then
    raise exception 'The confirmed payment amount or currency does not match the order.'
      using errcode = '22023';
  end if;

  select * into v_order
  from public.orders
  where id = v_attempt.order_id
  for update;

  if not found then
    raise exception 'The order for this payment attempt no longer exists.'
      using errcode = 'P0002';
  end if;

  if v_order.status <> 'pending_payment'
    or coalesce(to_jsonb(v_order)->>'payment_status', 'pending') <> 'pending' then
    raise exception 'The order is no longer awaiting payment.'
      using errcode = '22023';
  end if;

  if v_order.total_cents <> p_amount_cents or v_order.currency <> p_currency then
    raise exception 'The confirmed payment does not match the order total.'
      using errcode = '22023';
  end if;

  v_expiry := coalesce(
    (to_jsonb(v_order)->>'expires_at')::timestamptz,
    (to_jsonb(v_order)->>'reservation_expires_at')::timestamptz
  );
  if v_expiry is not null and v_expiry <= now() then
    raise exception 'The order reservation has expired; payment requires manual reconciliation.'
      using errcode = '22023';
  end if;

  -- Support both the original migration's variant_id and the deployed
  -- production schema's product_variant_id without silently losing a line.
  for v_item in
    select
      coalesce(to_jsonb(oi)->>'product_variant_id', to_jsonb(oi)->>'variant_id') as variant_id,
      sum(oi.quantity)::integer as quantity
    from public.order_items oi
    where oi.order_id = v_order.id
    group by 1
    order by 1
  loop
    if v_item.variant_id is null then
      raise exception 'An order item is missing its stock variant.'
        using errcode = '22023';
    end if;
    v_variant_id := v_item.variant_id::uuid;
    v_item_count := v_item_count + 1;

    select stock_quantity, reserved_quantity
    into v_variant
    from public.product_variants
    where id = v_variant_id
    for update;

    if not found or v_variant.reserved_quantity < v_item.quantity
      or v_variant.stock_quantity < v_item.quantity then
      raise exception 'Reserved inventory no longer covers this order.'
        using errcode = '23514';
    end if;

    update public.product_variants
    set stock_quantity = stock_quantity - v_item.quantity,
        reserved_quantity = reserved_quantity - v_item.quantity,
        updated_at = now()
    where id = v_variant_id;
  end loop;

  if v_item_count = 0 then
    raise exception 'The order has no stock items to finalise.'
      using errcode = '22023';
  end if;

  update public.orders
  set status = 'paid',
      payment_status = 'succeeded',
      payment_provider = 'linkwa',
      payment_reference = p_provider_reference,
      paid_at = now(),
      updated_at = now()
  where id = v_order.id;

  update public.payment_attempts
  set status = 'succeeded',
      provider_reference = p_provider_reference,
      completed_at = now(),
      updated_at = now(),
      failure_code = null
  where id = v_attempt.id;

  return jsonb_build_object(
    'processed', true, 'already_processed', false,
    'order_id', v_order.id, 'attempt_id', v_attempt.id
  );
end;
$$;

-- Persist the hosted checkout returned by Linkwa. A retry may repeat the
-- same response, but it must never replace a different provider link.
create or replace function public.record_linkwa_checkout_session(
  p_attempt_id uuid, p_external_payment_link_id text, p_checkout_url text
) returns jsonb language plpgsql security definer set search_path = pg_catalog, public
as $body$
declare v_attempt public.payment_attempts%rowtype;
begin
  if p_attempt_id is null or length(trim(coalesce(p_external_payment_link_id, ''))) not between 1 and 200
    or p_checkout_url is null or p_checkout_url !~ '^https://[^[:space:]]+
revoke all on function public.finalize_linkwa_payment_attempt(uuid, text, bigint, text) from public, anon, authenticated;
revoke all on function public.record_linkwa_checkout_session(uuid, text, text) from public, anon, authenticated;
grant execute on function public.create_linkwa_payment_attempt(uuid, uuid) to service_role;
grant execute on function public.finalize_linkwa_payment_attempt(uuid, text, bigint, text) to service_role;
grant execute on function public.record_linkwa_checkout_session(uuid, text, text) to service_role;
 then
    raise exception 'A valid Linkwa payment-link ID and HTTPS checkout URL are required.' using errcode = '22023';
  end if;
  select * into v_attempt from public.payment_attempts where id = p_attempt_id and provider = 'linkwa' for update;
  if not found then raise exception 'Linkwa payment attempt not found.' using errcode = 'P0002'; end if;
  if v_attempt.status <> 'pending' then
    raise exception 'Only pending payment attempts can receive a checkout session.' using errcode = '22023';
  end if;
  if v_attempt.external_payment_link_id is not null then
    if v_attempt.external_payment_link_id = p_external_payment_link_id and v_attempt.checkout_url = p_checkout_url then
      return jsonb_build_object('recorded', false, 'attempt_id', v_attempt.id);
    end if;
    raise exception 'A different Linkwa checkout session is already attached to this attempt.' using errcode = '23505';
  end if;
  update public.payment_attempts set external_payment_link_id = p_external_payment_link_id, checkout_url = p_checkout_url, updated_at = now() where id = v_attempt.id;
  return jsonb_build_object('recorded', true, 'attempt_id', v_attempt.id);
end;
$body$;

revoke all on function public.create_linkwa_payment_attempt(uuid, uuid) from public, anon, authenticated;
revoke all on function public.finalize_linkwa_payment_attempt(uuid, text, bigint, text) from public, anon, authenticated;
grant execute on function public.create_linkwa_payment_attempt(uuid, uuid) to service_role;
grant execute on function public.finalize_linkwa_payment_attempt(uuid, text, bigint, text) to service_role;
