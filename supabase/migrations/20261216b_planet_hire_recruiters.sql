-- Recruiter access for Planet Hire

-- Who may see applicants. Add a row here (and create the auth user) to give someone access.
create table public.planet_hire_recruiters (
  email text primary key check (email = lower(email)),
  name text,
  created_at timestamptz not null default now()
);
alter table public.planet_hire_recruiters enable row level security;
revoke all on public.planet_hire_recruiters from anon, authenticated;

create or replace function public.planet_hire_is_recruiter() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.planet_hire_recruiters r
    where r.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;
revoke execute on function public.planet_hire_is_recruiter() from public, anon;
grant execute on function public.planet_hire_is_recruiter() to authenticated;

-- Recruiters can read applicants (not the IP hash or exact coordinates)
grant select (id, first_name, last_name, email, cv_path, city, country, pin_id, created_at)
  on public.planet_hire_applicants to authenticated;
create policy "Recruiters read applicants" on public.planet_hire_applicants
  for select to authenticated using ((select public.planet_hire_is_recruiter()));

-- Recruiters can read (sign URLs for) CV files
create policy "Recruiters read CVs" on storage.objects
  for select to authenticated
  using (bucket_id = 'planet-hire-cvs' and (select public.planet_hire_is_recruiter()));

-- Audit log: who opened whose CV
create table public.planet_hire_cv_views (
  id bigint generated always as identity primary key,
  applicant_id uuid not null references public.planet_hire_applicants(id) on delete cascade,
  recruiter_email text not null default lower(coalesce(auth.jwt() ->> 'email', '')),
  viewed_at timestamptz not null default now()
);
alter table public.planet_hire_cv_views enable row level security;
revoke all on public.planet_hire_cv_views from anon, authenticated;
grant insert (applicant_id) on public.planet_hire_cv_views to authenticated;
create policy "Recruiters log their own views" on public.planet_hire_cv_views
  for insert to authenticated
  with check ((select public.planet_hire_is_recruiter()) and recruiter_email = lower(coalesce(auth.jwt() ->> 'email', '')));
create index planet_hire_cv_views_applicant_idx on public.planet_hire_cv_views (applicant_id);

insert into public.planet_hire_recruiters (email, name) values ('nikola@thecuresolutions.com', 'Nikola');
