-- What the candidate is looking for (Planet Hire is for design engineers):
-- a fixed focus (for filtering), a short job title and an optional portfolio link.
alter table public.planet_hire_applicants
  add column role_area text check (role_area is null or role_area in (
    'Design engineer','Frontend / UI engineer','Creative developer',
    'Motion & interaction','Product designer','Design systems','Other')),
  add column role_title text check (role_title is null or char_length(role_title) between 2 and 80),
  add column portfolio_url text check (portfolio_url is null or (char_length(portfolio_url) <= 300 and portfolio_url ~ '^https?://'));
grant select (role_area, role_title, portfolio_url) on public.planet_hire_applicants to authenticated;
