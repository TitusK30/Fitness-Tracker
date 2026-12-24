-- Push notifications, part 2: the every-minute check. Run after push.sql and after the send-push function is deployed.
-- Already run by Claude on 2026-12-24. Safe to run again.
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- A random password only the schedule and the send-push function know. It is made here and never leaves the server.
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'push_cron_password') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'push_cron_password');
  end if;
end $$;

-- Calls send-push. It is its own function so the password never shows in the cron logs.
create or replace function public.push_call_sender()
returns void language sql security definer set search_path = public as $$
  select net.http_post(
    url := 'https://dkccnqzrheiwdsgnyywo.supabase.co/functions/v1/send-push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-password', push_read_keys()->>'push_cron_password'),
    body := '{}'::jsonb, timeout_milliseconds := 30000);
$$;
revoke all on function public.push_call_sender() from public, anon, authenticated;

select cron.schedule('send-push', '* * * * *', 'select public.push_call_sender() where exists (select 1 from public.push_due())');

-- Once a day: clear old cron logs, and phones that have not opened the app for 60 days.
select cron.schedule('push-cleanup', '17 9 * * *', $$
  delete from cron.job_run_details where end_time < now() - interval '3 days';
  delete from public.push_phones where updated_at < now() - interval '60 days';
$$);
