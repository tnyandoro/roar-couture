# Payment ledger foundation

This migration adds a private payment-attempt ledger and webhook-event deduplication table for Linkwa.

## What it guarantees

- Payment attempts are created only for existing, unexpired pending orders.
- A single pending Linkwa attempt is allowed per order; retries use a stable idempotency key.
- The Linkwa external payment-link ID and HTTPS hosted checkout URL are stored against the attempt, with a unique provider-link constraint.
- A service-role-only RPC attaches the checkout session once; repeating the same response is safe, while replacing it with a different session is rejected.
- Amount and currency are copied from the server-authoritative order total.
- Webhook event IDs are unique per provider, and only a SHA-256 payload digest is retained (not the raw customer/payment payload).
- Only the service role can read or write payment attempts and webhook events.
- The payment-finalisation RPC is service-role-only and requires the verified provider reference, amount and currency.
- Finalisation locks the order and inventory rows, checks the reservation, deducts physical stock and releases reserved stock in one transaction.
- Repeated delivery of the same successful provider reference is idempotent.

## Confirmed Linkwa API contract

The recovered Linkwa Developer API specification confirms:

- Sandbox base URL: `https://sandbox.linkwa.co.zw/api/v1/third-party`
- Authentication: Bearer Developer API key.
- Required headers: `Content-Type: application/json`, `Accept: application/json`.
- Create hosted checkout: `POST /payment-links`.
- Check payment: `GET /payment-links/{short_url}/payments/{payment_reference}/status`.
- Create-link success response includes `product.checkout_url` and `product.external_payment_link_id`.
- The return URL receives `short_url` and `payment_reference`; the server must verify the status using the API before treating the order as paid.

## Integration boundary

This migration does not call Linkwa, accept a browser success redirect as proof, verify a webhook signature, or enable checkout. The server must confirm payment status with Linkwa and compare the exact amount, currency, provider reference and order mapping before calling `finalize_linkwa_payment_attempt`.

The separate Linkwa Webhooks documentation / Postman request examples must be consulted for the exact event envelope, signature header, signature construction and acknowledgement semantics. Do not infer or implement signature verification from the payment API alone.

The migration tolerates the two order schemas currently found in this repository/deployment:
- `reservation_expires_at` / `variant_id` from the original migration files.
- `expires_at` / `product_variant_id` in the deployed Supabase schema.
