-- Cache for live AliExpress keyword searches so repeated searches don't hit AliExpress.
-- Server-only (accessed by ae-search Edge Function via service role key).
create table if not exists ae_search_cache (
  query_key  text primary key,
  query      text not null,
  country    text not null default 'NG',
  page       int  not null default 1,
  items      jsonb not null default '[]',
  fetched_at timestamptz not null default now()
);

create index if not exists ae_search_cache_fetched_idx on ae_search_cache (fetched_at);

alter table ae_search_cache enable row level security;
-- No public policies: only Edge Functions using service role key read/write this cache.
