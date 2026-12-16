-- Nightly retention: delete applicants older than 24 months (via edge function, so CV files are really removed)
create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.planet_hire_prune_pins() returns void
language sql security definer set search_path = '' as $$
  delete from public.planet_hire_pins p
  where p.created_at < now() - interval '1 day'
    and not exists (select 1 from public.planet_hire_applicants a where a.pin_id = p.id);
$$;
revoke execute on function public.planet_hire_prune_pins() from public, anon, authenticated;

select cron.schedule('planet-hire-retention', '30 2 * * *', $$
  select net.http_post(
    url := 'https://dzjszztjnqsaehpvvipn.supabase.co/functions/v1/planet-hire-retention',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
$$);
