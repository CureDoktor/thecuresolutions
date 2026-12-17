-- Planet Hire: each spam-guard puzzle can be used once.
create table if not exists public.planet_hire_pow_used (
  challenge text primary key,
  used_at timestamptz not null default now()
);
alter table public.planet_hire_pow_used enable row level security;
revoke all on public.planet_hire_pow_used from anon, authenticated;
-- no policies: only the service role (edge functions) touches it
