-- Phone (required by the form) and optional street address for applicants; readable by recruiters
alter table public.planet_hire_applicants
  add column phone text check (phone is null or char_length(phone) between 6 and 32),
  add column address text check (address is null or char_length(address) <= 200);
grant select (phone, address) on public.planet_hire_applicants to authenticated;
