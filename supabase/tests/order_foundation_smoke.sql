-- Run in the Supabase SQL Editor after applying the order foundation migration.
-- This is a read-only smoke test: it verifies schema objects and privilege boundaries.

do $$
begin
  if to_regclass('public.orders') is null then
    raise exception 'Missing public.orders';
  end if;
  if to_regclass('public.order_items') is null then
    raise exception 'Missing public.order_items';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'product_variants'
      and column_name = 'reserved_quantity'
  ) then
    raise exception 'Missing product_variants.reserved_quantity';
  end if;
  if to_regprocedure('public.create_store_order(text,jsonb,jsonb)') is null then
    raise exception 'Missing create_store_order(text,jsonb,jsonb)';
  end if;
  if to_regprocedure('public.expire_pending_store_orders()') is null then
    raise exception 'Missing expire_pending_store_orders()';
  end if;
  if has_function_privilege('anon', 'public.expire_pending_store_orders()', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.expire_pending_store_orders()', 'EXECUTE') then
    raise exception 'Only service_role may execute expire_pending_store_orders';
  end if;
  if not has_function_privilege('service_role', 'public.expire_pending_store_orders()', 'EXECUTE') then
    raise exception 'service_role must execute expire_pending_store_orders';
  end if;
  if has_function_privilege('anon', 'public.create_store_order(text,jsonb,jsonb)', 'EXECUTE') then
    raise exception 'anon must not execute create_store_order';
  end if;
  if has_function_privilege('authenticated', 'public.create_store_order(text,jsonb,jsonb)', 'EXECUTE') then
    raise exception 'authenticated must not execute create_store_order';
  end if;
  if not has_function_privilege('service_role', 'public.create_store_order(text,jsonb,jsonb)', 'EXECUTE') then
    raise exception 'service_role must execute create_store_order';
  end if;
  if has_table_privilege('anon', 'public.orders', 'SELECT')
    or has_table_privilege('authenticated', 'public.orders', 'SELECT')
    or has_table_privilege('anon', 'public.order_items', 'SELECT')
    or has_table_privilege('authenticated', 'public.order_items', 'SELECT') then
    raise exception 'order tables must not be readable by anon or authenticated';
  end if;
  if not (
    select relrowsecurity from pg_class where oid = 'public.orders'::regclass
  ) then
    raise exception 'RLS must be enabled on public.orders';
  end if;
  if not (
    select relrowsecurity from pg_class where oid = 'public.order_items'::regclass
  ) then
    raise exception 'RLS must be enabled on public.order_items';
  end if;
end;
$$;

select 'ROAR COUTURE order foundation smoke checks passed' as result;
