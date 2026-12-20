-- Physical Product Checkout schema for Supabase (Postgres)
-- Matches Anonxchange/Plexy migration conventions (RLS enabled, server-side writes).

create table if not exists public.checkout_promo_codes (
  code text primary key,
  discount_percent numeric(5, 2) not null check (discount_percent > 0 and discount_percent <= 100),
  active boolean not null default true,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.checkout_orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  invoice_id text not null unique,
  status text not null default 'pending'
    check (status in ('pending', 'confirming', 'partially_paid', 'paid', 'expired', 'failed')),
  payment_method text not null
    check (payment_method in ('card', 'crypto', 'gpay', 'depay')),
  pay_currency text,
  pay_address text,
  pay_amount numeric(24, 8),
  confirmations integer not null default 0,
  email text not null,
  phone text not null,
  region text not null default 'NG'
    check (region ~ '^[A-Z]{2}$'),
  currency text not null default 'NGN'
    check (currency ~ '^[A-Z]{3}$'),
  subtotal_ngn numeric(14, 2) not null check (subtotal_ngn >= 0),
  discount_code text references public.checkout_promo_codes(code),
  discount_ngn numeric(14, 2) not null default 0 check (discount_ngn >= 0),
  tax_ngn numeric(14, 2) not null default 0 check (tax_ngn >= 0),
  shipping_ngn numeric(14, 2) not null default 0 check (shipping_ngn >= 0),
  total_ngn numeric(14, 2) not null check (total_ngn >= 0),
  total_local numeric(14, 2) not null check (total_local >= 0),
  shipping_address jsonb not null,
  billing_address jsonb not null,
  gift_details jsonb,
  provider_reference text,
  paid_at timestamptz,
  fulfillment_status text not null default 'unfulfilled'
    check (fulfillment_status in ('unfulfilled', 'submitted', 'failed', 'shipped', 'pending_manual')),
  aliexpress_order_id text,
  aliexpress_error text,
  email_sent_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.checkout_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.checkout_orders(id) on delete cascade,
  product_id text not null,
  aliexpress_product_id text,
  aliexpress_sku_attr text,
  quantity integer not null check (quantity > 0 and quantity <= 99),
  unit_price_ngn numeric(14, 2) not null check (unit_price_ngn >= 0),
  line_total_ngn numeric(14, 2) not null check (line_total_ngn >= 0)
);

create index if not exists idx_checkout_orders_invoice_id
  on public.checkout_orders(invoice_id);
create index if not exists idx_checkout_orders_status
  on public.checkout_orders(status);
create index if not exists idx_checkout_orders_fulfillment
  on public.checkout_orders(fulfillment_status);
create index if not exists idx_checkout_order_items_order_id
  on public.checkout_order_items(order_id);

-- Strict RLS: Edge Functions use SUPABASE_SERVICE_ROLE_KEY and bypass RLS.
-- Anonymous clients cannot read customer PII or mutate order amounts directly.
alter table public.checkout_promo_codes enable row level security;
alter table public.checkout_orders enable row level security;
alter table public.checkout_order_items enable row level security;

-- Seed one sample promo code matching checkout preview
insert into public.checkout_promo_codes (code, discount_percent, active)
values ('SAVE10', 10.00, true)
on conflict (code) do nothing;
