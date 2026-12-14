-- pgTAP tests for the Linkwa payment ledger.
-- Run with: supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

-- Exercise the deployed production column layout in this transaction. The
-- migration chain is applied to the repository schema before tests start;
-- these reversible changes model production's expires_at and
-- product_variant_id names, plus its order_items currency column.
do $BODY$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='orders'
      and column_name='reservation_expires_at'
  ) then
    alter table public.orders rename column reservation_expires_at to expires_at;
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='order_items'
      and column_name='variant_id'
  ) then
    alter table public.order_items rename column variant_id to product_variant_id;
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='order_items'
      and column_name='currency'
  ) then
    alter table public.order_items add column currency text not null default 'USD';
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='order_items'
      and column_name='image_url'
  ) then
    alter table public.order_items drop column image_url;
  end if;
end $BODY$;

select plan(20);

insert into public.products (id, slug, name, price_cents, currency, images, is_active)
values ('41000000-0000-4000-8000-000000000001', 'pgtap-payment-garment', 'Payment test garment', 2500, 'USD', array['https://example.test/garment.jpg'], true);
insert into public.product_variants (id, product_id, size, sku, stock_quantity, reserved_quantity, is_active)
values ('42000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000001', 'M', 'PGTAP-PAYMENT-M', 3, 2, true);

do $$
begin
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='orders' and column_name='reservation_expires_at') then
    execute $q$
      insert into public.orders (id, order_number, idempotency_key, customer_name, customer_email, customer_phone, shipping_address, currency, subtotal_cents, total_cents, reservation_expires_at)
      values ('43000000-0000-4000-8000-000000000001', 'RC-PGTAP-PAY-01', '43000000-0000-4000-8000-000000000011', 'Test Customer', 'customer@example.com', '+263771234567', '{"city":"Harare"}', 'USD', 5000, 5000, now() + interval '15 minutes')
    $q$;
    execute $q$
      insert into public.order_items (order_id, product_id, variant_id, product_name, product_slug, size, sku, image_url, unit_price_cents, quantity, line_total_cents)
      values ('43000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000001', '42000000-0000-4000-8000-000000000001', 'Payment test garment', 'pgtap-payment-garment', 'M', 'PGTAP-PAYMENT-M', 'https://example.test/garment.jpg', 2500, 2, 5000)
    $q$;
  else
    execute $q$
      insert into public.orders (id, order_number, idempotency_key, customer_name, customer_email, customer_phone, shipping_address, currency, subtotal_cents, total_cents, expires_at)
      values ('43000000-0000-4000-8000-000000000001', 'RC-PGTAP-PAY-01', '43000000-0000-4000-8000-000000000011', 'Test Customer', 'customer@example.com', '+263771234567', '{"city":"Harare"}', 'USD', 5000, 5000, now() + interval '15 minutes')
    $q$;
    execute $q$
      insert into public.order_items (order_id, product_id, product_variant_id, product_name, product_slug, size, sku, unit_price_cents, currency, quantity, line_total_cents)
      values ('43000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000001', '42000000-0000-4000-8000-000000000001', 'Payment test garment', 'pgtap-payment-garment', 'M', 'PGTAP-PAYMENT-M', 2500, 'USD', 2, 5000)
    $q$;
  end if;
end $$;

select ok(not has_table_privilege('anon', 'public.payment_attempts', 'select'), 'anonymous users cannot read payment attempts');
select ok(not has_table_privilege('authenticated', 'public.payment_webhook_events', 'select'), 'authenticated users cannot read webhook events');
select ok(not has_function_privilege('anon', 'public.create_linkwa_payment_attempt(uuid,uuid)', 'execute'), 'anonymous users cannot create payment attempts');

create temporary table attempt_result as
select public.create_linkwa_payment_attempt(
  '43000000-0000-4000-8000-000000000001',
  '43000000-0000-4000-8000-000000000021'
) as result;

select is((select (result->>'created')::boolean from attempt_result), true, 'first checkout creates a payment attempt');
select is((select (result->>'amount_cents')::bigint from attempt_result), 5000::bigint, 'payment amount is copied from the server-side order total');
select is((select result->>'currency' from attempt_result), 'USD', 'payment currency is copied from the server-side order');

select is(
  (public.create_linkwa_payment_attempt(
    '43000000-0000-4000-8000-000000000001',
    '43000000-0000-4000-8000-000000000021'
  )->>'created')::boolean,
  false,
  'retrying the same payment idempotency key reuses the attempt'
);
select is(
  public.create_linkwa_payment_attempt(
    '43000000-0000-4000-8000-000000000001',
    '43000000-0000-4000-8000-000000000021'
  )->>'attempt_id',
  (select result->>'attempt_id' from attempt_result),
  'idempotent retry returns the original payment attempt'
);
select is((public.record_linkwa_checkout_session(((select result->>'attempt_id' from attempt_result)::uuid), 'LINKWA-LINK-01', 'https://linkwa.com/pay/test01')->>'recorded')::boolean, true, 'provider checkout session is persisted');
select is((public.record_linkwa_checkout_session(((select result->>'attempt_id' from attempt_result)::uuid), 'LINKWA-LINK-01', 'https://linkwa.com/pay/test01')->>'recorded')::boolean, false, 'repeating same checkout session is idempotent');
select throws_ok($q$select public.record_linkwa_checkout_session(((select result->>'attempt_id' from attempt_result)::uuid), 'LINKWA-LINK-02', 'https://linkwa.com/pay/test02')$q$, '23505', 'A different Linkwa checkout session is already attached to this attempt.', 'a retry cannot replace a different session');
select throws_ok($q$select public.record_linkwa_checkout_session(((select result->>'attempt_id' from attempt_result)::uuid), 'LINKWA-LINK-03', 'http://linkwa.com/pay/test03')$q$, '22023', 'A valid Linkwa payment-link ID and HTTPS checkout URL are required.', 'non-HTTPS checkout URLs are rejected');

select throws_ok(
  $sql$select public.create_linkwa_payment_attempt(
    '43000000-0000-4000-8000-000000000001',
    '43000000-0000-4000-8000-000000000022'
  )$sql$,
  '23505', 'A payment attempt is already in progress.',
  'a second pending attempt for the same order is rejected'
);

select throws_ok(
  $$select public.finalize_linkwa_payment_attempt(
    ((select result->>'attempt_id' from attempt_result)::uuid),
    'LINKWA-TEST-REF-01', 4999, 'USD'
  )$$,
  '22023', 'The confirmed payment amount or currency does not match the order.',
  'a mismatched provider amount is rejected'
);

create temporary table finalize_result as
select public.finalize_linkwa_payment_attempt(
  ((select result->>'attempt_id' from attempt_result)::uuid),
  'LINKWA-TEST-REF-01', 5000, 'USD'
) as result;

select is((select (result->>'processed')::boolean from finalize_result), true, 'verified payment finalizes the order');
select is((select status from public.orders where id = '43000000-0000-4000-8000-000000000001'), 'paid', 'order status becomes paid');
select is((select payment_status from public.orders where id = '43000000-0000-4000-8000-000000000001'), 'succeeded', 'payment status becomes succeeded');
select is((select stock_quantity from public.product_variants where id = '42000000-0000-4000-8000-000000000001'), 1, 'physical stock is deducted exactly once');
select is((select reserved_quantity from public.product_variants where id = '42000000-0000-4000-8000-000000000001'), 0, 'reservation is released when stock is deducted');

select is(
  (public.finalize_linkwa_payment_attempt(
    ((select result->>'attempt_id' from attempt_result)::uuid),
    'LINKWA-TEST-REF-01', 5000, 'USD'
  )->>'already_processed')::boolean,
  true,
  'duplicate successful delivery is idempotent'
);

select * from finish();
rollback;
