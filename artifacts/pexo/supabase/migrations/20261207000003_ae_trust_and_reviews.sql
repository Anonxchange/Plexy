-- Supplier trust metadata, seller/product blocklists, store/imported reviews, and moderation reports.

-- ───────── Supplier trust columns on ae_products ─────────
alter table ae_products add column if not exists store_id text;
alter table ae_products add column if not exists store_name text;
alter table ae_products add column if not exists store_score numeric(3,2);
alter table ae_products add column if not exists store_positive_rate numeric(5,2);
alter table ae_products add column if not exists quality_rejected_reason text;

create index if not exists ae_products_store_idx on ae_products (store_id);

-- ───────── Blocked sellers & products (admin / server-only) ─────────
create table if not exists ae_blocked_sellers (
  store_id   text primary key,
  store_name text,
  reason     text,
  blocked_at timestamptz not null default now()
);

create table if not exists ae_blocked_products (
  product_id text primary key,
  reason     text,
  blocked_at timestamptz not null default now()
);

alter table ae_blocked_sellers  enable row level security;
alter table ae_blocked_products enable row level security;
-- No public policies: managed via SQL editor / Edge Functions with service role key.

create or replace function ae_block_seller(
  p_store_id   text,
  p_store_name text default null,
  p_reason     text default 'untrusted_seller'
)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into ae_blocked_sellers (store_id, store_name, reason)
  values (p_store_id, p_store_name, p_reason)
  on conflict (store_id) do update
    set store_name = coalesce(excluded.store_name, ae_blocked_sellers.store_name),
        reason = coalesce(excluded.reason, ae_blocked_sellers.reason),
        blocked_at = now();

  update ae_products
  set status = 'unavailable',
      quality_rejected_reason = 'blocked_seller',
      updated_at = now()
  where store_id = p_store_id;
end $$;

create or replace function ae_block_product(
  p_product_id text,
  p_reason     text default 'untrusted_product'
)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into ae_blocked_products (product_id, reason)
  values (p_product_id, p_reason)
  on conflict (product_id) do update
    set reason = coalesce(excluded.reason, ae_blocked_products.reason),
        blocked_at = now();

  update ae_products
  set status = 'unavailable',
      quality_rejected_reason = 'blocked_product',
      updated_at = now()
  where id = p_product_id;
end $$;

revoke execute on function ae_block_seller(text, text, text), ae_block_product(text, text)
  from public, anon, authenticated;

-- ───────── Customer reviews written on Pexly ─────────
create table if not exists product_reviews (
  id           uuid primary key default gen_random_uuid(),
  product_id   text not null,
  user_id      uuid not null references auth.users(id) on delete cascade,
  rating       int not null check (rating between 1 and 5),
  comment      text check (comment is null or char_length(comment) <= 1000),
  display_name text check (display_name is null or char_length(display_name) <= 120),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create unique index if not exists product_reviews_product_user_idx
  on product_reviews (product_id, user_id);
create index if not exists product_reviews_product_created_idx
  on product_reviews (product_id, created_at desc);

alter table product_reviews enable row level security;

drop policy if exists "public read product reviews" on product_reviews;
create policy "public read product reviews"
  on product_reviews for select using (true);

drop policy if exists "users insert own product reviews" on product_reviews;
create policy "users insert own product reviews"
  on product_reviews for insert
  with check (auth.uid() = user_id);

drop policy if exists "users update own product reviews" on product_reviews;
create policy "users update own product reviews"
  on product_reviews for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "users delete own product reviews" on product_reviews;
create policy "users delete own product reviews"
  on product_reviews for delete
  using (auth.uid() = user_id);

-- ───────── Imported / curated supplier reviews ─────────
create table if not exists ae_product_reviews (
  id           text primary key default gen_random_uuid()::text,
  product_id   text not null references ae_products(id) on delete cascade,
  rating       int not null check (rating between 1 and 5),
  comment      text check (comment is null or char_length(comment) <= 2000),
  display_name text,
  country_code text,
  images       text[] not null default '{}',
  videos       text[] not null default '{}',
  verified     boolean not null default true,
  created_at   timestamptz not null default now()
);

create index if not exists ae_product_reviews_product_idx
  on ae_product_reviews (product_id, created_at desc);

alter table ae_product_reviews enable row level security;

drop policy if exists "public read ae product reviews" on ae_product_reviews;
create policy "public read ae product reviews"
  on ae_product_reviews for select using (
    exists (select 1 from ae_products p where p.id = product_id and p.status = 'active')
  );

-- ───────── Listing & review moderation reports ─────────
create table if not exists product_reports (
  id               uuid primary key default gen_random_uuid(),
  product_id       text not null,
  reporter_user_id uuid not null references auth.users(id) on delete cascade,
  reason           text not null check (reason in ('counterfeit','prohibited','misleading','scam','ip','other')),
  details          text check (details is null or char_length(details) <= 1000),
  created_at       timestamptz not null default now()
);

create unique index if not exists product_reports_unique_user_idx
  on product_reports (product_id, reporter_user_id);

alter table product_reports enable row level security;

drop policy if exists "users submit product reports" on product_reports;
create policy "users submit product reports"
  on product_reports for insert
  with check (auth.uid() = reporter_user_id);

-- Auto-quarantine a product if 3 or more distinct users report it.
create or replace function ae_quarantine_reported_product()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  report_total int;
begin
  select count(*) into report_total
  from product_reports
  where product_id = new.product_id;

  if report_total >= 3 then
    update ae_products
    set status = 'unavailable',
        quality_rejected_reason = 'user_reported',
        updated_at = now()
    where id = new.product_id
      and status = 'active';
  end if;
  return new;
end $$;

drop trigger if exists trg_quarantine_reported_product on product_reports;
create trigger trg_quarantine_reported_product
  after insert on product_reports
  for each row execute function ae_quarantine_reported_product();

create table if not exists review_reports (
  id               uuid primary key default gen_random_uuid(),
  review_id        text not null,
  review_source    text not null check (review_source in ('store','imported')),
  product_id       text not null,
  reporter_user_id uuid not null references auth.users(id) on delete cascade,
  reason           text not null check (reason in ('fake','offensive','off-topic','other')),
  details          text check (details is null or char_length(details) <= 1000),
  created_at       timestamptz not null default now()
);

create unique index if not exists review_reports_unique_user_idx
  on review_reports (review_id, review_source, reporter_user_id);

alter table review_reports enable row level security;

drop policy if exists "users submit review reports" on review_reports;
create policy "users submit review reports"
  on review_reports for insert
  with check (auth.uid() = reporter_user_id);
