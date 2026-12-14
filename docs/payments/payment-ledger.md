# Payment ledger foundation

This migration adds a private payment-attempt ledger and webhook-event deduplication table for Linkwa.

## What it guarantees

- Payment attempts are created only for existing, unexpired pending orders.
- A single pending Linkwa attempt is allowed per order; retries use a stable idempotency key.
- Amount and currency are copied from the server-authoritative order total.
- Webhook event IDs are unique per provider, and only a SHA-256 payload digest is retained (not the raw customer/payment payload).
- Only the service role can read or write payment attempts and webhook events.
- The payment-finalisation RPC is service-role-only and requires the verified provider reference, amount and currency.
- Finalisation locks the order and inventory rows, checks the reservation, deducts physical stock and releases reserved stock in one transaction.
- Repeated delivery of the same successful provider reference is idempotent.

## Integration boundary

This is database groundwork only. It does not call Linkwa, accept a browser success redirect as proof, verify a webhook signature, or enable checkout. The server must first verify Linkwa's signature using the exact documented raw-body algorithm and confirm the payment with Linkwa before calling `finalize_linkwa_payment_attempt`.

The migration tolerates the two order schemas currently found in this repository/deployment:
- `reservation_expires_at` / `variant_id` from the original migration files.
- `expires_at` / `product_variant_id` in the deployed Supabase schema.

The Linkwa Developer Hub's official API/Postman specification is still required before implementing payment-session creation, webhook parsing/signature verification, or status lookup.
