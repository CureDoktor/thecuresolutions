-- Planet Hire schema (Supabase project "planet-hire")

-- Public, coarse pins for the globe (no personal data, no link to applicants)
create table public.planet_hire_pins (
  id bigint generated always as identity primary key,
  city text,
  country text,
  lat numeric(5,1) not null,
  lng numeric(5,1) not null,
  created_at timestamptz not null default now()
);
alter table public.planet_hire_pins enable row level security;
revoke all on public.planet_hire_pins from anon, authenticated;
grant select on public.planet_hire_pins to anon, authenticated;
create policy "Pins are public" on public.planet_hire_pins for select to anon, authenticated using (true);
alter publication supabase_realtime add table public.planet_hire_pins;

-- Private applicant records (service role only)
create table public.planet_hire_applicants (
  id uuid primary key default gen_random_uuid(),
  first_name text not null check (char_length(first_name) between 1 and 80),
  last_name text not null check (char_length(last_name) between 1 and 80),
  email text not null check (char_length(email) between 3 and 254),
  cv_path text not null,
  city text,
  country text,
  lat double precision,
  lng double precision,
  geo_source text,
  ip_hash text,
  pin_id bigint references public.planet_hire_pins(id) on delete set null,
  consent_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.planet_hire_applicants enable row level security;
revoke all on public.planet_hire_applicants from anon, authenticated;
create index planet_hire_applicants_ip_hash_created_idx on public.planet_hire_applicants (ip_hash, created_at desc);
create index planet_hire_applicants_pin_idx on public.planet_hire_applicants (pin_id);

-- Deleting an applicant (GDPR request) also removes their pin
create or replace function public.planet_hire_delete_pin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.pin_id is not null then
    delete from public.planet_hire_pins where id = old.pin_id;
  end if;
  return old;
end $$;
revoke execute on function public.planet_hire_delete_pin() from public, anon, authenticated;
create trigger planet_hire_applicant_deleted after delete on public.planet_hire_applicants
for each row execute function public.planet_hire_delete_pin();

-- Private bucket for CVs (5 MB, PDF / Word); no storage policies = no client access
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('planet-hire-cvs', 'planet-hire-cvs', false, 5242880,
  array['application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document']);
