-- Admin overview for Planet Hire
alter table public.planet_hire_recruiters add column is_admin boolean not null default false;
update public.planet_hire_recruiters set is_admin = true where email = 'nikola@thecuresolutions.com';

create or replace function public.planet_hire_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.planet_hire_recruiters r
    where r.email = lower(coalesce(auth.jwt() ->> 'email', '')) and r.is_admin
  );
$$;
revoke execute on function public.planet_hire_is_admin() from public, anon;
grant execute on function public.planet_hire_is_admin() to authenticated;

-- Recruiters with last sign-in and CV activity
create or replace function public.planet_hire_admin_recruiters()
returns table (email text, name text, is_admin boolean, added_at timestamptz, has_account boolean,
               last_sign_in_at timestamptz, cv_views bigint, last_view_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.planet_hire_is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return query
    select r.email, r.name, r.is_admin, r.created_at, (u.id is not null), u.last_sign_in_at,
           count(v.id), max(v.viewed_at)
    from public.planet_hire_recruiters r
    left join auth.users u on lower(u.email) = r.email
    left join public.planet_hire_cv_views v on v.recruiter_email = r.email
    group by r.email, r.name, r.is_admin, r.created_at, u.id, u.last_sign_in_at
    order by r.created_at;
end $$;
revoke execute on function public.planet_hire_admin_recruiters() from public, anon;
grant execute on function public.planet_hire_admin_recruiters() to authenticated;

-- Recent CV opens, newest first
create or replace function public.planet_hire_admin_views(max_rows int default 100)
returns table (viewed_at timestamptz, recruiter_email text, first_name text, last_name text, city text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.planet_hire_is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return query
    select v.viewed_at, v.recruiter_email, a.first_name, a.last_name, coalesce(p.city, a.city)
    from public.planet_hire_cv_views v
    join public.planet_hire_applicants a on a.id = v.applicant_id
    left join public.planet_hire_pins p on p.id = a.pin_id
    order by v.viewed_at desc
    limit least(greatest(max_rows, 1), 500);
end $$;
revoke execute on function public.planet_hire_admin_views(int) from public, anon;
grant execute on function public.planet_hire_admin_views(int) to authenticated;
