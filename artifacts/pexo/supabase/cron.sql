-- Run this in the Supabase SQL editor AFTER deploying the edge functions.
-- First store two secrets (replace the values):
--   select vault.create_secret('https://YOUR-PROJECT-REF.supabase.co', 'ae_project_url');
--   select vault.create_secret('THE-SAME-VALUE-AS-CRON_SECRET', 'ae_cron_secret');

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- The worker: every minute, processes queued jobs slowly (one AliExpress call at a time).
select cron.schedule('ae-worker', '* * * * *', $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'ae_project_url') || '/functions/v1/ae-sync',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'ae_cron_secret')),
    body    := '{}'::jsonb,
    timeout_milliseconds := 5000
  );
$$);

-- Exchange rates every 3 hours (Naira moves a lot)
select cron.schedule('ae-rates', '0 */3 * * *', $$ select ae_enqueue('sync_rates', '{}', 'sync_rates', 1) $$);

-- Category tree weekly (Monday 02:00)
select cron.schedule('ae-categories', '0 2 * * 1', $$ select ae_enqueue('sync_categories', '{}', 'sync_categories', 2) $$);

-- New products for import_enabled categories, daily 03:00
select cron.schedule('ae-imports', '0 3 * * *', $$ select ae_enqueue_imports() $$);

-- Refresh price/stock for the oldest products, hourly
select cron.schedule('ae-stale', '15 * * * *', $$ select ae_enqueue_stale(150) $$);

-- Category images + clean old finished jobs, daily 05:00
select cron.schedule('ae-housekeeping', '0 5 * * *', $$
  select ae_fill_category_images();
  delete from ae_jobs where status = 'done' and updated_at < now() - interval '3 days';
$$);

-- Kick things off right now (first run):
select ae_enqueue('sync_rates', '{}', 'sync_rates', 1);
select ae_enqueue('sync_categories', '{}', 'sync_categories', 2);
