# Linkwa payment integration plan

ROAR COUTURE will use Linkwa as its first payment provider, with Zimbabwean mobile-money methods and card payments.

## Confirmed provider capabilities

Based on Linkwa's published website and FAQ:

- Payment methods include EcoCash, InnBucks, OneMoney, Omari, SmileCash, Visa and Mastercard.
- Payments can be initiated through payment links or the Developer API.
- Linkwa provides a sandbox for development and testing.
- The Developer API supports payment creation and status checks.
- Signed webhooks with signature verification and automatic retries are available.
- Production API access requires the Developer plan.
- Linkwa currently prices payments in USD; published minimum item price is USD 1.
- Published checkout fees are 1% Linkwa platform fee plus 2% online payment cost, charged to the buyer at checkout.
- Card settlement follows card-network timelines; mobile-wallet settlement is described as real-time. Confirm the current payout destination and settlement fees in the merchant dashboard before launch.

References:
- https://linkwa.co.zw/
- https://linkwa.co.zw/faqs
- https://linkwa.co.zw/developer-apps/docs

## Proposed checkout flow

1. Customer adds products and selected sizes to the ROAR COUTURE cart.
2. Store validates product availability and calculates the USD order total on the server.
3. Server creates a pending order with a unique internal order reference.
4. Server requests a Linkwa checkout/payment session using server-held credentials.
5. Customer is redirected to Linkwa's hosted checkout.
6. Linkwa sends the customer back to the store's result page. This redirect is for user experience only; it must not mark an order as paid.
7. Linkwa sends a signed webhook to the server.
8. Server verifies the webhook signature, validates the event and amount/currency/reference, and processes it idempotently.
9. Server confirms payment status with Linkwa where supported, then marks the order paid and reserves/deducts stock exactly once.
10. Admin can inspect payment reference, status, timestamps and webhook processing history.

## Security and reliability requirements

- Never put Linkwa API credentials or webhook secrets in React/Vite client code.
- Keep credentials in backend environment variables or a secrets manager.
- Verify webhook signatures using Linkwa's documented algorithm and raw request body.
- Make webhook processing idempotent; duplicate delivery must not duplicate orders, stock deductions or fulfilment.
- Do not trust query parameters or the browser success redirect as proof of payment.
- Verify the provider transaction amount, currency and merchant/order reference against the pending order.
- Persist provider references and payment state transitions for audit and reconciliation.
- Handle pending, successful, failed, cancelled and expired payments.
- Do not expose buyer personal details unnecessarily in logs.
- Use Linkwa sandbox credentials and test wallet/card scenarios before enabling production.

## Items to confirm from the merchant dashboard / current API documentation

- Exact API base URLs and endpoint paths for creating and checking payments.
- Authentication header and credential format.
- Required request fields, supported currency fields and checkout redirect response.
- Webhook event names, signature header, signing algorithm and timestamp/replay rules.
- Whether payment status can be queried synchronously and the recommended reconciliation process.
- Current settlement destinations and any destination-specific fees.
- Refund and chargeback handling available to this merchant account.

## Implementation boundary

The current repository contains a React + TypeScript + Vite frontend only. A secure Linkwa integration requires a server-side component for order creation, credential storage, webhook verification and authoritative payment state. Do not implement API calls from the browser or invent undocumented Linkwa endpoints. Build the checkout UI against a backend contract, then connect the provider once the official developer documentation and sandbox credentials are available.


## ROAR COUTURE sandbox app (created)

Dashboard configuration supplied by the merchant:

- App: ROAR COUTURE
- Status: Active
- Environment: Sandbox / Test
- API base URL: `https://sandbox.linkwa.co.zw/api/v1/third-party`
- Sandbox test phone: `263711111111` (SmileCash simulation)
- Auto-payouts: Disabled
- Webhooks: Not yet configured
- Payment attempts: 0

The sandbox secret key and Owner External User ID are intentionally not stored in this repository or this document. Store the secret key only in the backend's secret environment configuration.

### Webhook setup sequence

Do not register a placeholder or frontend URL as the webhook. First deploy a backend endpoint that can receive and verify Linkwa events using the exact signature rules in the official documentation. Then register that HTTPS endpoint in the ROAR COUTURE app's Webhook Management screen and test delivery in Sandbox.

The dashboard states that statement/balance polling is restricted, so webhook delivery should be the primary real-time synchronization mechanism. Auto-payouts remain disabled for the initial storefront checkout integration; incoming customer payments do not require us to build outbound payouts.

### Remaining integration inputs

Obtain the official API documentation or Postman collection from the Developer Hub, especially:
- Payment/checkout creation endpoint and request schema.
- Authentication header format.
- Payment status lookup endpoint and response schema.
- Webhook event names, signature header and verification algorithm.
- Sandbox checkout outcome/test values.

No undocumented endpoint, header, payload, or signature algorithm should be assumed.


## Payment ledger groundwork

A database-only payment ledger is being introduced before the provider adapter:
- Private payment-attempt records with idempotency and one pending attempt per order.
- Webhook event deduplication using provider event IDs and SHA-256 payload digests.
- A service-role-only transactional finalisation function that checks the confirmed amount/currency and consumes reserved stock once.
- No raw webhook payloads or buyer details are retained in the webhook ledger.

This groundwork does not enable checkout. The Linkwa API/Postman specification remains a prerequisite for the provider request format, authentication, signature verification and status reconciliation.
