# Server-side order foundation

The storefront must never submit prices or totals as trusted values. The order endpoint accepts selected variant IDs and quantities only; the database reads current active product prices and calculates the total inside one transaction.

## Create a pending order

POST /api/orders (also available as POST /orders). The endpoint returns HTTP 503 unless the server environment variable ORDERS_ENABLED is explicitly set to true; leave it unset until checkout is ready.

Required header: **Idempotency-Key: UUID generated once for this checkout attempt**.

Example request:

    {
      "customer_name": "Customer Name",
      "customer_email": "customer@example.com",
      "customer_phone": "+263...",
      "shipping_address": { "line1": "Street address", "city": "Harare", "country": "ZW" },
      "items": [
        { "variant_id": "00000000-0000-4000-8000-000000000000", "quantity": 1 }
      ]
    }

The UUID above is illustrative; clients must send real variant IDs from the live catalogue.

The API validates contact details and item shape. The database then:
- checks that every product and size is active;
- locks selected variants and checks available stock (stock_quantity minus reserved_quantity);
- reads prices and currency from the database, rejecting mixed-currency orders;
- reserves requested quantities atomically;
- stores product, size, SKU and unit-price snapshots on order items;
- returns an order reference and a 15-minute reservation expiry.

A repeated request with the same idempotency key returns the original order rather than reserving stock twice. A different checkout attempt must use a new key.

## Response

A successful new order returns HTTP 201; an idempotent replay returns HTTP 200.

The response contains order_id, order_number, status, currency, total_cents and reservation_expires_at. It does not create a payment session or mark the order paid.

## Inventory and payment boundary

Expired pending reservations are released automatically by the Supabase Cron job installed by migration `202612140002_schedule_order_reservation_expiry.sql`. The scheduler detects the expiry function provided by the installed schema (`public.expire_pending_store_orders()` on the deployed production schema, or `public.expire_pending_orders()` on the newer foundation schema) and runs it once per minute. The API uses the same compatibility fallback when loading the catalogue or creating an order. Supabase Cron records execution history in its Cron dashboard.

The scheduler migration enables the `pg_cron` extension if needed, grants the documented scheduler schema access to the `postgres` role, and registers the job under the stable name `roar-couture-expire-pending-orders`. It fails safely if neither supported expiry function exists. Applying the migration requires a database role permitted to enable the extension and schedule jobs.

Product API responses include both physical stock and reserved stock; the storefront displays only the remaining available quantity. Inventory responses use `Cache-Control: no-store`, and the API releases expired reservations before returning availability so intermediary caches cannot preserve stale stock counts.

Admin product edits are also checked against outstanding reservations. A size with reserved units cannot be removed, deactivated, or reduced below its reserved quantity. Migration `202612140003_protect_reserved_inventory.sql` adds a database constraint (`stock_quantity >= reserved_quantity`) so concurrent order reservations and catalogue edits cannot violate that invariant. Apply this migration before relying on the protection in production.

This foundation does not initiate Linkwa payments, mark orders paid, deduct physical stock, or enable checkout. Those transitions must be added only after Linkwa's current API and webhook contract has been verified. Checkout remains disabled.

## Database regression tests

The pgTAP suite at `supabase/tests/database/order_foundation.test.sql` covers server-calculated totals, inventory reservation, idempotent retries, oversell rejection, reservation expiry and the anonymous-role access boundary. Run it against a local Supabase database after applying the migrations with `supabase test db`. The test runs inside a transaction and rolls back its fixture records. Do not run the migration or tests against production as a substitute for a staging validation.
