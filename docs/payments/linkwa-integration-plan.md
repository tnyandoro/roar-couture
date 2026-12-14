# Linkwa payment integration plan

ROAR COUTURE will use Linkwa as its first payment provider, with Zimbabwean mobile-money methods and card payments.

## Confirmed provider capabilities

- Payment methods include EcoCash, InnBucks, OneMoney, Omari, SmileCash, Visa and Mastercard.
- Linkwa supports hosted payment links, payment-status lookup and signed webhooks.
- Sandbox and production environments are isolated; sandbox credentials must never be sent to production.
- Production API access requires the Developer plan.
- Linkwa's public documentation describes USD payment examples. The merchant account and supported currency must be confirmed before enabling checkout.

References:
- https://linkwa.co.zw/
- https://linkwa.co.zw/faqs
- https://linkwa.co.zw/developer-apps/docs

## Confirmed sandbox API contract

The saved Linkwa Developer API specification confirms:

- Sandbox Developer API base URL: `https://sandbox.linkwa.co.zw/api/v1/third-party`
- Production Developer API base URL: `https://linkwa.co.zw/api/v1/third-party`
- Authentication: `Authorization: Bearer <developer_api_key>`
- Required headers: `Content-Type: application/json` and `Accept: application/json`
- Create hosted payment link: `POST /payment-links`
- Check payment status: `GET /payment-links/{short_url}/payments/{payment_reference}/status`

A payment-link request uses the documented fields `amount`, `currency_code`, `payment_link_name`, and optionally `description`, `image_url`, `return_url`, `disallowed_payment_gateways`, `stock`, `autofill_contact_details`, `required_contact_fields`, and `skip_contact_step`. The successful response contains `product.checkout_url` and `product.external_payment_link_id`.

The buyer return URL receives `short_url` and `payment_reference`. The server must use those values to call the status endpoint; a browser redirect is never proof of payment.

Linkwa also documents a separate Integration API key with base URL `https://sandbox.linkwa.co.zw/api/v1/integrations` (production: `https://linkwa.co.zw/api/v1/integrations`). Integration keys are restricted to payment-link creation and status lookup, and return URLs must match the registered store domain. ROAR COUTURE's existing sandbox app is configured with the Developer API base URL above; keep using that matching key/base URL pair unless the merchant deliberately changes the app credential type.

## Proposed checkout flow

1. Customer adds products and selected sizes to the cart.
2. Server validates live product/variant availability and calculates the order total from trusted catalogue data.
3. Server creates a pending order and reserves stock transactionally.
4. Server creates a Linkwa payment attempt using a stable idempotency key and the server-held sandbox credential.
5. Server sends the documented `POST /payment-links` request using the order's amount and currency; it stores the returned Linkwa link identifier and checkout URL against the payment attempt.
6. Customer is redirected to Linkwa's hosted checkout.
7. Linkwa returns the customer to the store with `short_url` and `payment_reference`; the return page asks the server to reconcile status.
8. Server verifies the authoritative Linkwa status using the documented status endpoint.
9. Only a verified `PAID` response matching the exact amount, currency, payment-link/order mapping and unexpired reservation can reach the atomic finalisation RPC.
10. Webhook events are verified and processed idempotently. They trigger reconciliation, not blind stock deduction.
11. Admin can inspect payment reference, status, timestamps and webhook processing history.

## Security and reliability requirements

- Never put Linkwa API credentials or webhook secrets in React/Vite client code.
- Keep credentials in backend environment variables or a secrets manager.
- Use the exact sandbox base URL with sandbox credentials and the production base URL with production credentials.
- Do not trust query parameters or the browser success redirect as proof of payment.
- Confirm payment status with Linkwa and compare provider amount/currency/reference to the pending order before finalising.
- Make payment attempts and webhook processing idempotent.
- Deduct stock and release reservations exactly once, in one database transaction.
- Handle pending, paid/completed, failed, cancelled and expired outcomes without treating unknown states as success.
- Do not poll the balance or statement endpoints to detect customer payments; Linkwa explicitly warns against ledger polling. Use webhooks and targeted payment-status reconciliation.
- Do not expose buyer personal details unnecessarily in logs.
- Use sandbox wallet/card scenarios before enabling production.

## Webhook contract still requiring exact confirmation

The saved Developer API document points to Linkwa's separate Webhooks documentation, but that section is not present in the recovered API text. Before implementing verification, confirm directly from the official webhook page or the app's Postman collection:

- Exact event envelope and event ID field.
- Exact event type values and payment-success state mapping.
- Exact signature header name, signature encoding, canonical bytes/string and HMAC algorithm.
- Whether a timestamp is signed and the permitted replay window.
- Retry schedule, timeout expectations and required acknowledgement response.

Do not infer these details from a sample event or from the payment status response. Until confirmed, webhook handling must not mark orders paid. The status endpoint above is documented and can be used for a server-side reconciliation path.

## Sandbox test values

The saved API specification documents the following checkout test values:

- Mobile-money successful payment: `0788687707` (status `COMPLETED`).
- Insufficient funds: `0711000001` (status `FAILED`).
- Buyer cancelled: `0711000000` (status `CANCELLED`).
- Payment timeout: `0712000000` (status `EXPIRED`).
- Wallet not found: `0713000000` (status `FAILED`).
- Transaction limit exceeded: `0714000000` (status `FAILED`).
- Gateway/connection error: `0715000000` (status `FAILED`).
- Omari/SmileCash OTP success: `000000`; incorrect OTP: `111111`.
- Successful test cards: `5123450000000008` and `4242424242424242`.

Use these only against the Linkwa sandbox checkout.

## ROAR COUTURE sandbox app

- App: ROAR COUTURE
- Environment: Sandbox / Test
- API base URL: `https://sandbox.linkwa.co.zw/api/v1/third-party`
- Sandbox test phone previously supplied in the dashboard: `263711111111`
- Auto-payouts: Disabled
- Webhooks: Not yet configured

The sandbox secret key and Owner External User ID must never be committed to the repository or exposed in frontend variables. Store the secret key only in backend secret configuration. Incoming customer checkout does not require outbound payout functionality; leave auto-payouts disabled.

## Implementation boundary

The payment ledger migration in this PR is database groundwork only. It does not call Linkwa, verify webhooks, or enable checkout. The API contract above is sufficiently documented to implement hosted payment-link creation and status lookup in a trusted server environment. Webhook verification remains blocked on the exact official webhook contract. Do not apply the ledger migration to production or enable checkout until the database migration is validated in an isolated environment and the end-to-end sandbox tests pass.
