-- Repair existing database rows where prices were saved as NULL or <= 0
-- and enqueue any remaining unpriced active products for fresh sync.

-- 1. Drop poisoned regional price cache rows lacking a positive selling price.
delete from ae_product_regional_prices
where min_price_usd is null or min_price_usd <= 0;

-- 2. Drop unpriced SKU rows that would otherwise skew min/max queries.
delete from ae_product_skus
where price_usd is null or price_usd <= 0;

-- 3. Backfill ae_products min/max/compare_at from valid SKU prices when product-level prices are missing or <= 0.
with sku_agg as (
  select
    product_id,
    min(price_usd) as min_p,
    max(price_usd) as max_p,
    max(compare_at_usd) filter (where compare_at_usd is not null and compare_at_usd > 0) as max_cmp
  from ae_product_skus
  where price_usd is not null and price_usd > 0
  group by product_id
)
update ae_products p
set
  min_price_usd = s.min_p,
  max_price_usd = coalesce(s.max_p, s.min_p),
  compare_at_usd = case
    when coalesce(p.compare_at_usd, 0) > s.min_p then p.compare_at_usd
    when s.max_cmp is not null and s.max_cmp > s.min_p then s.max_cmp
    else p.compare_at_usd
  end,
  updated_at = now()
from sku_agg s
where p.id = s.product_id
  and (p.min_price_usd is null or p.min_price_usd <= 0);

-- 4. Mark any active products still missing a positive price as needing immediate re-sync
--    and enqueue high-priority sync_product jobs.
do $$
declare
  v_unpriced_ids text[];
begin
  select array_agg(id)
  into v_unpriced_ids
  from ae_products
  where status = 'active'
    and (min_price_usd is null or min_price_usd <= 0);

  if v_unpriced_ids is not null and array_length(v_unpriced_ids, 1) > 0 then
    update ae_products
    set last_synced_at = null,
        updated_at = now()
    where id = any(v_unpriced_ids);

    perform ae_enqueue_products(v_unpriced_ids, null, 1);
  end if;
end $$;
