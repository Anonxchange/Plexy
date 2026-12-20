# Supabase Checkout Backend (Matches Plexy)

## 1. Apply the database migration
Run `supabase/migrations/20261219000001_physical_checkout.sql` in your Supabase SQL editor (or via `supabase db push`).

## 2. Deploy Edge Functions
```bash
supabase functions deploy checkout-create
supabase functions deploy checkout-promo
supabase functions deploy checkout-status
supabase functions deploy checkout-webhook --no-verify-jwt
```

## 3. Configure secrets
Set these with `supabase secrets set`:

- **Payment webhooks**:
  - `FLUTTERWAVE_WEBHOOK_HASH`
  - `NOWPAYMENTS_IPN_SECRET`
- **AliExpress auto-order placement** (`aliexpress.ds.order.create`):
  - `ALIEXPRESS_APP_KEY`
  - `ALIEXPRESS_APP_SECRET`
  - `ALIEXPRESS_ACCESS_TOKEN`
- **Order confirmation emails** (Resend):
  - `RESEND_API_KEY`
  - `ORDER_FROM_EMAIL` (e.g. `orders@yourdomain.com`)

## 4. Client environment variables
Set in your frontend host (matching Plexy):
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

Until those two client vars are set, the checkout stays safely in demo mode.
