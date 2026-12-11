-- Schedule the daily reminder emails (run ONCE in Supabase → SQL Editor, after
-- the migrations). Uses Supabase's free scheduler (pg_cron) and HTTP client
-- (pg_net) to call the site every 15 minutes.
--
-- Before running, replace the two placeholders:
--   YOUR_SITE_URL     e.g. https://glowtime-ecru.vercel.app   (no trailing slash)
--   YOUR_CRON_SECRET  the same value as CRON_SECRET in Vercel's environment variables
--
-- The secret is kept in Supabase Vault (encrypted), not in the job's text.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select vault.create_secret('YOUR_CRON_SECRET', 'glowlog_cron_secret');
select vault.create_secret('YOUR_SITE_URL', 'glowlog_site_url');

select cron.schedule(
  'glowlog-reminders',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'glowlog_site_url')
           || '/api/cron/reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'glowlog_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
  $$
);

-- Check it's running (after 15 minutes):
--   select status, return_message, start_time from cron.job_run_details order by start_time desc limit 5;
--   select status_code, content from net._http_response order by created desc limit 5;
--
-- Change the secret later:
--   select vault.update_secret((select id from vault.secrets where name = 'glowlog_cron_secret'), 'NEW_SECRET');
--
-- Stop the reminders:
--   select cron.unschedule('glowlog-reminders');
