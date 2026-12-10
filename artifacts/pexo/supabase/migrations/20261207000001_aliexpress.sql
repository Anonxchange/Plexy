-- AliExpress catalog: categories, products, SKUs, shipping cache, FX rates,
-- OAuth token, and a job queue so only the background worker talks to AliExpress.
-- New tables are prefixed ae_ so nothing collides with shop_listings / product_reviews.

-- ───────── Categories ─────────
create table if not exists ae_categories (
  id             text primary key,
  parent_id      text,
  name           text not null,
  full_path      text,                 -- "Women's Clothing > Dresses" (same " > " separator the frontend uses)
  level          int,
  image_url      text,                 -- filled automatically from the top product (AliExpress CDN URL)
  description    text,
  visible        boolean not null default true,   -- flip in Supabase table editor to hide junk categories
  import_enabled boolean not null default false,  -- flip to true for categories you want products imported for
  synced_at      timestamptz not null default now()
);
create index if not exists ae_categories_parent_idx on ae_categories (parent_id);
create index if not exists ae_categories_path_idx on ae_categories (full_path text_pattern_ops);

-- ───────── Products ─────────
create table if not exists ae_products (
  id               text primary key,           -- AliExpress product id
  handle           text unique,                -- URL slug: title-slug-<id>
  category_id      text,
  title            text not null,
  description_html text,
  main_image       text,
  images           text[] not null default '{}',
  videos           jsonb not null default '[]',  -- [{url, poster}]
  options          jsonb not null default '[]',  -- [{name, values:[{name, image}]}]
  min_price_usd    numeric(12,2),               -- selling price after markup
  max_price_usd    numeric(12,2),
  compare_at_usd   numeric(12,2),
  rating           numeric(3,2),
  review_count     int,
  orders_count     int,
  ships_from       text,
  status           text not null default 'stub' check (status in ('stub','active','unavailable')),
  raw              jsonb,                       -- last raw API response, for debugging the mapping
  last_synced_at   timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists ae_products_category_idx on ae_products (category_id) where status = 'active';
create index if not exists ae_products_orders_idx on ae_products (orders_count desc nulls last) where status = 'active';
create index if not exists ae_products_stale_idx on ae_products (last_synced_at nulls first);

create table if not exists ae_product_skus (
  product_id     text not null references ae_products(id) on delete cascade,
  sku_id         text not null,
  sku_attr       text,                 -- needed later when placing the AliExpress order
  options        jsonb not null default '{}',  -- {"Color":"Red","Size":"M"}
  image          text,
  cost_usd       numeric(12,2),        -- what AliExpress charges you
  price_usd      numeric(12,2),        -- what your customer pays (markup applied)
  compare_at_usd numeric(12,2),
  stock          int not null default 0,
  primary key (product_id, sku_id)
);

-- ───────── Shipping quote cache ─────────
create table if not exists ae_shipping_quotes (
  product_id text not null,
  sku_id     text not null default '',
  country    text not null,
  quantity   int  not null default 1,
  options    jsonb not null default '[]',  -- [{code, method, fee_usd, min_days, max_days, ships_from, free}]
  raw        jsonb,
  fetched_at timestamptz not null default now(),
  primary key (product_id, sku_id, country, quantity)
);

-- ───────── Exchange rates (USD base) ─────────
create table if not exists exchange_rates (
  currency      text primary key,      -- "NGN"
  rate_from_usd numeric(20,6) not null, -- 1 USD = rate_from_usd units
  updated_at    timestamptz not null default now()
);

-- ───────── OAuth token (single row, server only) ─────────
create table if not exists ae_tokens (
  id                 int primary key default 1 check (id = 1),
  access_token       text,
  refresh_token      text,
  expires_at         timestamptz,
  refresh_expires_at timestamptz,
  updated_at         timestamptz not null default now()
);

-- ───────── Job queue ─────────
create table if not exists ae_jobs (
  id         bigserial primary key,
  kind       text not null,
  payload    jsonb not null default '{}',
  dedupe_key text,
  status     text not null default 'pending' check (status in ('pending','running','done','failed')),
  priority   int not null default 5,          -- lower runs first
  attempts   int not null default 0,
  run_after  timestamptz not null default now(),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists ae_jobs_dedupe_idx on ae_jobs (dedupe_key) where status in ('pending','running');
create index if not exists ae_jobs_pick_idx on ae_jobs (priority, id) where status = 'pending';

create table if not exists ae_worker_lock (
  id           int primary key default 1 check (id = 1),
  locked_until timestamptz not null default 'epoch'
);
insert into ae_worker_lock (id) values (1) on conflict do nothing;

-- ───────── Queue functions ─────────
create or replace function ae_enqueue(p_kind text, p_payload jsonb default '{}', p_dedupe text default null, p_priority int default 5)
returns void language sql security definer set search_path = public as $$
  insert into ae_jobs (kind, payload, dedupe_key, priority)
  values (p_kind, p_payload, coalesce(p_dedupe, p_kind || ':' || p_payload::text), p_priority)
  on conflict do nothing;
$$;

create or replace function ae_enqueue_products(p_ids text[], p_category_id text default null, p_priority int default 5)
returns void language sql security definer set search_path = public as $$
  insert into ae_jobs (kind, payload, dedupe_key, priority)
  select 'sync_product',
         jsonb_build_object('product_id', i, 'category_id', p_category_id),
         'sync_product:' || i, p_priority
  from unnest(p_ids) as i
  on conflict do nothing;
$$;

create or replace function ae_acquire_lock(lease_seconds int)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update ae_worker_lock set locked_until = now() + make_interval(secs => lease_seconds)
  where id = 1 and locked_until < now();
  return found;
end $$;

create or replace function ae_release_lock()
returns void language sql security definer set search_path = public as $$
  update ae_worker_lock set locked_until = 'epoch' where id = 1;
$$;

create or replace function ae_claim_jobs(n int)
returns setof ae_jobs language plpgsql security definer set search_path = public as $$
begin
  -- jobs stuck in "running" (worker crashed) go back to the queue
  update ae_jobs set status = 'pending', updated_at = now()
  where status = 'running' and updated_at < now() - interval '10 minutes';

  return query
  update ae_jobs j set status = 'running', attempts = j.attempts + 1, updated_at = now()
  where j.id in (
    select id from ae_jobs
    where status = 'pending' and run_after <= now()
    order by priority, id
    limit n
    for update skip locked
  )
  returning j.*;
end $$;

-- ───────── Category helpers ─────────
create or replace function ae_rebuild_category_paths()
returns void language sql security definer set search_path = public as $$
  with recursive t as (
    select c.id, c.name::text as full_path, 1 as level
    from ae_categories c
    where c.parent_id is null or c.parent_id in ('', '0')
       or not exists (select 1 from ae_categories p where p.id = c.parent_id)
    union all
    select c.id, t.full_path || ' > ' || c.name, t.level + 1
    from ae_categories c join t on c.parent_id = t.id
    where t.level < 6
  )
  update ae_categories c set full_path = t.full_path, level = t.level
  from t where c.id = t.id;
$$;

create or replace function ae_fill_category_images()
returns void language plpgsql security definer set search_path = public as $$
begin
  -- leaf categories: image of their best-selling product
  update ae_categories c set image_url = p.main_image
  from (
    select distinct on (category_id) category_id, main_image
    from ae_products
    where status = 'active' and main_image is not null and category_id is not null
    order by category_id, orders_count desc nulls last
  ) p
  where c.id = p.category_id and c.image_url is null;

  -- parents borrow a child's image, a few levels up
  for i in 1..5 loop
    update ae_categories c set image_url = ch.image_url
    from (
      select distinct on (parent_id) parent_id, image_url
      from ae_categories
      where image_url is not null and parent_id is not null
      order by parent_id, id
    ) ch
    where c.id = ch.parent_id and c.image_url is null;
  end loop;
end $$;

create or replace function ae_enqueue_stale(p_limit int default 150)
returns void language sql security definer set search_path = public as $$
  insert into ae_jobs (kind, payload, dedupe_key, priority)
  select 'sync_product', jsonb_build_object('product_id', id), 'sync_product:' || id, 7
  from ae_products
  where status <> 'unavailable'
    and (last_synced_at is null or last_synced_at < now() - interval '12 hours')
  order by orders_count desc nulls last
  limit p_limit
  on conflict do nothing;
$$;

create or replace function ae_enqueue_imports()
returns void language sql security definer set search_path = public as $$
  insert into ae_jobs (kind, payload, dedupe_key, priority)
  select 'import_category', jsonb_build_object('category_id', id, 'page', 1),
         'import_category:' || id || ':1', 6
  from ae_categories
  where import_enabled and visible
  on conflict do nothing;
$$;

-- product counts per category, including everything underneath it
create or replace view ae_category_product_counts with (security_invoker = true) as
select c.id, c.full_path, count(p.id)::int as product_count
from ae_categories c
left join ae_categories d
  on d.full_path = c.full_path or d.full_path like c.full_path || ' > %'
left join ae_products p
  on p.category_id = d.id and p.status = 'active'
where c.visible
group by c.id, c.full_path;

-- ───────── Row level security ─────────
-- Storefront (anon) can only read public catalog data. Writes happen only through
-- the edge functions using the service role key.
alter table ae_categories      enable row level security;
alter table ae_products        enable row level security;
alter table ae_product_skus    enable row level security;
alter table ae_shipping_quotes enable row level security;
alter table exchange_rates     enable row level security;
alter table ae_tokens          enable row level security;
alter table ae_jobs            enable row level security;
alter table ae_worker_lock     enable row level security;

create policy "public read categories" on ae_categories for select using (visible);
create policy "public read products"   on ae_products   for select using (status = 'active');
create policy "public read skus"       on ae_product_skus for select using (
  exists (select 1 from ae_products p where p.id = product_id and p.status = 'active'));
create policy "public read shipping"   on ae_shipping_quotes for select using (true);
create policy "public read rates"      on exchange_rates for select using (true);
-- ae_tokens, ae_jobs, ae_worker_lock: no policies = no public access.

revoke execute on function ae_enqueue, ae_enqueue_products, ae_acquire_lock, ae_release_lock,
  ae_claim_jobs, ae_rebuild_category_paths, ae_fill_category_images, ae_enqueue_stale,
  ae_enqueue_imports from public, anon, authenticated;
