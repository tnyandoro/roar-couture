# Customer social sign-in

ROAR COUTURE customer sign-in uses Supabase Auth with Google and Facebook OAuth. The browser uses only the Supabase publishable/anon key; provider client secrets stay in the Supabase Auth provider configuration.

## Application behaviour

- Customers open the shopping bag and choose Google or Facebook.
- Supabase Auth handles the provider redirect and returns the customer to the storefront.
- The shopping bag is reopened after the redirect; its contents remain in browser storage.
- The browser session is persisted with the PKCE flow and can be signed out from the shopping bag.
- Payment checkout remains disabled until the server-side Linkwa flow and production schema reconciliation are completed. A successful social sign-in is not proof of payment.

## Supabase project setup

Project: `krifkhssrzgnyfnesxqw`

In Supabase Dashboard, open **Authentication → URL Configuration**:

- Site URL: `https://roar-couture.vercel.app`
- Redirect URLs:
  - `https://roar-couture.vercel.app/**`
  - `http://localhost:5173/**`

If a separate custom production domain is connected later, add its exact origin and callback path here as well. Avoid broad wildcard entries for arbitrary Vercel preview deployments.

Then open **Authentication → Sign In / Providers** and configure each provider.

### Google

1. In Google Cloud Console, create/select a project and configure the Google Auth Platform consent screen.
2. Create an OAuth client ID of type **Web application**.
3. Add the production origin `https://roar-couture.vercel.app` and local origin `http://localhost:5173` to **Authorized JavaScript origins**.
4. Add this exact URL to **Authorized redirect URIs**:

   `https://krifkhssrzgnyfnesxqw.supabase.co/auth/v1/callback`

5. In Supabase **Authentication → Sign In / Providers → Google**, enable Google and enter the Google Client ID and Client Secret.
6. Ensure the Google consent screen includes the `openid`, email and basic profile scopes.

### Facebook

1. Create/select the ROAR COUTURE app in Meta for Developers and add the Facebook Login product/use case.
2. In Facebook Login settings, add this exact URL to **Valid OAuth Redirect URIs**:

   `https://krifkhssrzgnyfnesxqw.supabase.co/auth/v1/callback`

3. Ensure the `public_profile` and `email` permissions are enabled and available for testing.
4. In Supabase **Authentication → Sign In / Providers → Facebook**, enable Facebook and enter the Facebook App ID and App Secret.

## Environment variables

The Vercel frontend needs only these public values in Production and Preview:

- `VITE_SUPABASE_URL=https://krifkhssrzgnyfnesxqw.supabase.co`
- `VITE_SUPABASE_PUBLISHABLE_KEY=<Supabase publishable key>`

The existing `VITE_SUPABASE_ANON_KEY` is also supported for compatibility. Do not add Google Client Secret, Facebook App Secret, Supabase service-role key, or Supabase secret key to any `VITE_*` variable.

Provider credentials belong only in the Supabase Dashboard's provider settings. They must not be committed to GitHub or stored in Vercel frontend variables.

## Verification checklist

- Google sign-in completes and returns to the storefront with the bag reopened.
- Facebook sign-in completes and returns to the storefront with the bag reopened.
- The customer email appears in the bag's account section.
- Refreshing the page restores the session.
- Sign out clears the session.
- A provider-not-enabled or redirect-not-allowed response is shown clearly.
- No payment or order is created by signing in.

The next payment implementation must validate the Supabase access token on the server and associate the authenticated customer with the order. It must never trust a user ID or order total supplied by the browser.
