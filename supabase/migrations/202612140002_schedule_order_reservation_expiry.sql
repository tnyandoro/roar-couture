-- Release abandoned pending-order reservations automatically.
-- Supabase Cron runs the database function directly; no service key or HTTP endpoint is needed.
-- The migration creates the extension if it is not already enabled and registers one
-- idempotently named job. Re-running cron.schedule with this name replaces the job.

create extension if not exists pg_cron with schema pg_catalog;

grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

select cron.schedule(
  'roar-couture-expire-pending-orders',
  '* * * * *',
  'select public.expire_pending_orders();'
);
