# Customer authentication with ZITADEL

ROAR COUTURE customer sign-in uses ZITADEL as its OpenID Connect identity provider, connected to Supabase Auth through a custom OIDC provider. Supabase Auth continues to manage the application session and user record; the storefront does not handle ZITADEL client secrets.

## Application behaviour

- Customers open the shopping bag and choose **Continue with ZITADEL**.
- Supabase Auth starts the custom OIDC flow and returns the customer to the storefront.
- The shopping bag is reopened after the redirect; its contents remain in browser storage.
- The browser session is persisted with the PKCE flow and can be signed out from the shopping bag.
- Payment checkout remains disabled until the server-side Linkwa flow and production schema reconciliation are completed. A successful sign-in is not proof of payment.

## Supabase project setup

Project: `krifkhssrzgnyfnesxqw`

In Supabase Dashboard, open **Authentication → URL Configuration**:

- Site URL: `https://roar-couture.vercel.app`
- Redirect URLs:
  - `https://roar-couture.vercel.app/**`
  - `http://localhost:5173/**`

Then open **Authentication → Sign In / Providers** and find the **Custom OAuth Providers** section:

1. Choose **New Provider** and select **Auto-discovery (OIDC)**.
2. Set the identifier to `custom:zitadel` and the provider name to `ZITADEL`.
3. Enter the ZITADEL application Client ID and Client Secret.
4. Enter the issuer URL for the ZITADEL instance/organization that owns the application. Use the exact issuer shown by ZITADEL; Supabase discovers the OIDC endpoints and signing keys from its discovery document.
5. Use the scopes `openid`, `profile`, and `email`.
6. Create and enable the provider, then copy the callback URL displayed by Supabase.

The Supabase callback will be the redirect URI registered in ZITADEL. Do not guess or substitute the storefront URL for this callback.

## ZITADEL application setup

In the ZITADEL Console:

1. Select or create the ROAR COUTURE organization/project.
2. Create an OIDC application for a web application using the Authorization Code flow with PKCE.
3. Configure the Supabase callback URL copied from the custom provider setup as an allowed redirect URI.
4. Ensure the application can return the `openid`, `profile`, and `email` scopes.
5. Copy the Client ID and generate/copy the Client Secret if the selected application type requires one.
6. Enter those credentials only in the Supabase custom provider configuration.

The issuer is specific to the ZITADEL instance/organization. It must be copied from the actual ZITADEL setup; do not use a placeholder issuer or infer it from the brand name.

## Environment variables and secrets

The Vercel frontend needs only these public values in Production and Preview:

- `VITE_SUPABASE_URL=https://krifkhssrzgnyfnesxqw.supabase.co`
- `VITE_SUPABASE_PUBLISHABLE_KEY=<Supabase publishable key>`

The existing `VITE_SUPABASE_ANON_KEY` remains supported for compatibility. Do not add the ZITADEL Client Secret, Supabase service-role key, or Supabase secret key to any `VITE_*` variable or commit them to GitHub.

## Verification checklist

- ZITADEL sign-in completes and returns to the storefront with the bag reopened.
- The customer email appears in the bag's account section when ZITADEL returns an email claim.
- Refreshing the page restores the Supabase Auth session.
- Sign out clears the session.
- A provider-not-enabled or redirect-not-allowed response is shown clearly.
- No payment or order is created by signing in.

The next payment implementation must validate the Supabase access token on the server and associate the authenticated customer with the order. It must never trust a user ID or order total supplied by the browser.
