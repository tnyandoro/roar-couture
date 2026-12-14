-- Release abandoned pending-order reservations automatically.
-- Existing production databases expose expire_pending_store_orders(); newer
-- foundation installs expose expire_pending_orders(). Select the function that
-- exists so the same scheduler migration works with either deployed schema.

create extension if not exists pg_cron with schema pg_catalog;

grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

do $$
declare
  expiry_command text;
begin
  if to_regprocedure('public.expire_pending_store_orders()') is not null then
    expiry_command := 'select public.expire_pending_store_orders();';
  elsif to_regprocedure('public.expire_pending_orders()') is not null then
    expiry_command := 'select public.expire_pending_orders();';
  else
    raise exception 'No supported pending-order expiry function exists. Apply the order foundation migration first.';
  end if;

  perform cron.schedule(
    'roar-couture-expire-pending-orders',
    '* * * * *',
    expiry_command
  );
end $$;
