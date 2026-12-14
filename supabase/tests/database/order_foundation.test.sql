-- pgTAP regression tests for 202612140001_server_side_order_foundation.sql
-- Run with: supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(11);

insert into public.products (id, slug, name, price_cents, currency, images, is_active)
values ('10000000-0000-4000-8000-000000000001', 'pgtap-order-fixture', 'Order test garment', 2500, 'USD', array['https://example.test/garment.jpg'], true);
insert into public.product_variants (id, product_id, size, sku, stock_quantity, is_active)
values ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'M', 'PGTAP-ORDER-M', 3, true);

create temporary table order_test_result as
select public.create_pending_order(
  'Test Customer', 'customer@example.com', '+263771234567',
  '{"city":"Harare","country":"ZW"}'::jsonb,
  '[{"variant_id":"20000000-0000-4000-8000-000000000001","quantity":2}]'::jsonb,
  '30000000-0000-4000-8000-000000000001'::uuid
) as result;

select ok(not has_table_privilege('anon', 'public.orders', 'select'), 'anonymous users cannot read order records');
select ok(not has_function_privilege('anon', 'public.create_pending_order(text,text,text,jsonb,jsonb,uuid)', 'execute'), 'anonymous users cannot create orders through the database RPC');
select is((select (result->>'created')::boolean from order_test_result), true, 'first request creates a new order');
select is((select result->>'currency' from order_test_result), 'USD', 'order currency is taken from the product');
select is((select (result->>'total_cents')::bigint from order_test_result), 5000::bigint, 'total is calculated from the database price and quantity');
select is((select reserved_quantity from public.product_variants where id = '20000000-0000-4000-8000-000000000001'), 2, 'requested quantity is reserved');

create temporary table order_retry_result as
select public.create_pending_order(
  'Test Customer', 'customer@example.com', '+263771234567', '{}'::jsonb,
  '[{"variant_id":"20000000-0000-4000-8000-000000000001","quantity":2}]'::jsonb,
  '30000000-0000-4000-8000-000000000001'::uuid
) as result;
select is((select (result->>'created')::boolean from order_retry_result), false, 'retry with the same idempotency key does not create another order');
select is((select reserved_quantity from public.product_variants where id = '20000000-0000-4000-8000-000000000001'), 2, 'idempotent retry does not reserve stock twice');

select throws_ok(
  $$select public.create_pending_order(
    'Another Customer', 'another@example.com', '+263771234567', '{}'::jsonb,
    '[{"variant_id":"20000000-0000-4000-8000-000000000001","quantity":2}]'::jsonb,
    '30000000-0000-4000-8000-000000000002'::uuid
  )$$,
  'P0001', 'There is not enough stock for one or more selected sizes.',
  'overselling is rejected when requested quantity exceeds available stock'
);

update public.orders
set reservation_expires_at = now() - interval '1 minute'
where id = ((select result->>'order_id' from order_test_result)::uuid);

create temporary table post_expiry_result as
select public.create_pending_order(
  'Next Customer', 'next@example.com', '+263771234567', '{}'::jsonb,
  '[{"variant_id":"20000000-0000-4000-8000-000000000001","quantity":1}]'::jsonb,
  '30000000-0000-4000-8000-000000000003'::uuid
) as result;
select is((select status from public.orders where id = ((select result->>'order_id' from order_test_result)::uuid)), 'expired', 'expired pending order releases its reservation and changes status');
select is((select reserved_quantity from public.product_variants where id = '20000000-0000-4000-8000-000000000001'), 1, 'new order can reserve stock after the old reservation expires');

select * from finish();
rollback;