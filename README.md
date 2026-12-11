# ROAR COUTURE

Luxury fashion storefront and ecommerce API for the ROAR COUTURE brand.

## Stack

- Storefront: React, TypeScript and Vite
- API: Express 5 on Vercel Functions
- Database: Supabase PostgreSQL
- Payments: Linkwa (backend integration planned; sandbox credentials only on the server)
- Hosting: Vercel (storefront and API)

## Local development

```bash
npm install
cp .env.example .env.local
npm run dev
```

The Vite storefront runs at http://localhost:5173. The Express API is deployed as a Vercel Function; use `vercel dev` locally to run both together after installing the Vercel CLI.

## Environment variables

Configure these in Vercel Project Settings → Environment Variables. Never expose the Supabase service role key or Linkwa API keys through a `VITE_*` variable.

- `SUPABASE_URL`: Supabase project URL
- `SUPABASE_SERVICE_ROLE_KEY`: server-only Supabase service role key
- `FRONTEND_URL`: production storefront origin, e.g. https://your-domain.vercel.app
- `ORDERS_ENABLED`: set to `true` only when checkout is ready to accept orders; leave unset/false during development
- `VITE_API_BASE_URL`: optional browser API base URL; defaults to /api

## Supabase database

Run the SQL migration in `supabase/migrations/202612090001_initial_commerce_schema.sql` in the Supabase SQL Editor. It creates products and product variants with row-level security enabled. Public users can read active catalogue entries; writes are reserved for trusted server-side code.

Prices are stored as integer minor units (for example, 2599 = USD 25.99). The API returns the stored currency and product variants. No real products, prices, sizes or inventory have been invented or seeded.

## API endpoints

Public:
- `GET /api/health` — API configuration health check
- `GET /api/products` — active product catalogue with available stock (physical stock less pending reservations)
- `POST /api/orders` — create a pending order and reserve stock atomically; requires an `Idempotency-Key` header and customer contact/shipping details. Prices and currency are always read from the database.

Administrator endpoints require a Supabase Auth access token in the `Authorization: Bearer <token>` header. Access is granted only to user IDs listed in `public.admin_users`:
- `GET /api/admin/products` — list all products, including inactive products
- `POST /api/admin/products` — create a product and its size/stock variants
- `PATCH /api/admin/products/:id` — update product details and/or replace its active variant set
- `DELETE /api/admin/products/:id` — archive a product and deactivate its variants
- `POST /api/admin/product-images` — upload a product image (JPEG, PNG, WebP or AVIF; maximum 5 MB)

### Enable the first catalogue administrator

1. In Supabase, open Authentication → Users and create/invite the administrator account.
2. Copy that user's UUID.
3. Run the following in the SQL Editor, replacing the UUID:

```sql
insert into public.admin_users (user_id)
values ('00000000-0000-0000-0000-000000000000');
```

Only trusted administrators should be added to this table. The table has RLS enabled and no public policies; the API checks membership server-side after validating the Supabase Auth token. The image bucket is public-read for storefront display, while uploads are performed through the authenticated server API.

## Production deployment

1. Import `tnyandoro/roar-couture` into Vercel and select the `main` branch.
2. Use the Vite framework preset and default build command `npm run build`, output directory `dist`.
3. Add the server-side environment variables above.
4. Create a Supabase project and run the SQL migration.
5. Deploy and verify `/api/health` and `/api/products`.

## Current scope

The storefront includes the editorial landing page, live catalogue, size selection and a browser-persisted shopping bag. The order API creates guest orders with immutable product/price snapshots and reserves stock in one database transaction. Order records are private under row-level security; only the server-side service role can create/read them. Payment is not yet enabled: orders remain pending payment, and Linkwa must be verified by signed server-side webhooks before an order is marked paid or reserved stock is deducted.

Instagram: https://www.instagram.com/roar.couture.official/


## Product administration

The private catalogue dashboard is available at `/admin`. It uses Supabase Auth for administrator sign-in and the server-side API to manage products, images, sizes and inventory.

In Vercel, configure these **public browser** environment variables for the frontend:

- `VITE_SUPABASE_URL`: the ROAR COUTURE Supabase project URL.
- `VITE_SUPABASE_ANON_KEY`: the project's anon/publishable key (never the service-role key).

The existing server-only `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` variables remain required for API operations. Apply `supabase/migrations/202612090002_product_admin.sql`, create an Auth user, and add that user's UUID to `public.admin_users` before signing in. Then visit `/admin` on the deployed site.


## Orders and inventory reservations

After applying the first two migrations, apply `supabase/migrations/202612110001_order_foundation.sql`. It adds private `orders` and `order_items` tables, stock reservation tracking and the `create_store_order` database function. The function is executable only by the Supabase service role. Then run `supabase/tests/order_foundation_smoke.sql` in the Supabase SQL Editor to verify the tables, functions, RLS and privilege boundaries.

The public order endpoint accepts:
- `customer.full_name`, `customer.email`, `customer.phone`
- `customer.shipping_address.address_line_1`, `city`, and `country` (optional: `address_line_2`, `region`, `postal_code`)
- `items`: one or more `{ variant_id, quantity }` entries
- `Idempotency-Key`: a unique retry key generated by the checkout client

The order endpoint remains disabled unless the server-only `ORDERS_ENABLED=true` flag is explicitly set. The server validates the request, derives prices from active database products, rejects mixed-currency orders and unavailable sizes, and creates the order plus item snapshots in a single transaction. Pending orders reserve stock for 30 minutes. Expired reservations are released transactionally whenever the catalogue is loaded or a new order is submitted. The storefront must not treat order creation as payment confirmation. Successful-payment stock deduction and cancellation handling will be connected with the verified Linkwa webhook lifecycle before checkout is enabled.
