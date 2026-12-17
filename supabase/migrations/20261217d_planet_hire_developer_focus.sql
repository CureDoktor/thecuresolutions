-- Developer Planet: focus list covers all of development.
alter table public.planet_hire_applicants drop constraint if exists planet_hire_applicants_role_area_check;
alter table public.planet_hire_applicants add constraint planet_hire_applicants_role_area_check check (role_area is null or role_area in (
  'Frontend','Backend','Full-stack','Mobile','DevOps & Cloud','Data & AI / ML','QA & Testing','Security',
  'Game development','Embedded & IoT','Design engineer','Other'));
