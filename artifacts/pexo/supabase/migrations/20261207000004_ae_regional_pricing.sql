-- Per-country AliExpress selling prices & SKU availability cache.
-- Public reads return marked-up customer prices for active products; writes happen only via service-role Edge Functions.

create table if not exists ae_product_regional_prices (
  product_id     text not null references ae_products(id) on delete cascade,
  country        text not null,
  min_price_usd  numeric(12,2),
  max_price_usd  numeric(12,2),
  compare_at_usd numeric(12,2),
  skus           jsonb not null default '[]',
  fetched_at     timestamptz not null default now(),
  primary key (product_id, country)
);

create index if not exists ae_product_regional_prices_country_idx
  on ae_product_regional_prices (country, fetched_at desc);

alter table ae_product_regional_prices enable row level security;

drop policy if exists "public read regional prices" on ae_product_regional_prices;
create policy "public read regional prices"
  on ae_product_regional_prices for select using (
    exists (select 1 from ae_products p where p.id = product_id and p.status = 'active')
  );
