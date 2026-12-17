-- Planet Hire: placeholder pins so the globe isn't empty at launch.
-- Pins only: no names, emails, phones or CVs, so recruiters never see fake candidates.
-- Remove them all with:  delete from public.planet_hire_pins where is_demo;
alter table public.planet_hire_pins add column if not exists is_demo boolean not null default false;

-- demo pins have no applicant on purpose; keep the nightly cleanup from removing them
create or replace function public.planet_hire_prune_pins()
returns void language sql security definer set search_path to '' as $$
  delete from public.planet_hire_pins p
  where p.created_at < now() - interval '1 day'
    and not p.is_demo
    and not exists (select 1 from public.planet_hire_applicants a where a.pin_id = p.id);
$$;
revoke execute on function public.planet_hire_prune_pins() from public, anon, authenticated;

insert into public.planet_hire_pins (city, country, lat, lng, is_demo, created_at) values
 ('Belgrade','Serbia',44.8,20.5,true, now() - interval '9 days'),
 ('Berlin','Germany',52.5,13.4,true, now() - interval '8 days'),
 ('Lisbon','Portugal',38.7,-9.1,true, now() - interval '8 days'),
 ('London','United Kingdom',51.5,-0.1,true, now() - interval '7 days'),
 ('Warsaw','Poland',52.2,21.0,true, now() - interval '7 days'),
 ('Barcelona','Spain',41.4,2.2,true, now() - interval '6 days'),
 ('Istanbul','Turkey',41.0,29.0,true, now() - interval '6 days'),
 ('Cairo','Egypt',30.0,31.2,true, now() - interval '5 days'),
 ('Lagos','Nigeria',6.5,3.4,true, now() - interval '5 days'),
 ('Nairobi','Kenya',-1.3,36.8,true, now() - interval '4 days'),
 ('Cape Town','South Africa',-33.9,18.4,true, now() - interval '4 days'),
 ('Dubai','United Arab Emirates',25.2,55.3,true, now() - interval '3 days'),
 ('Bengaluru','India',13.0,77.6,true, now() - interval '3 days'),
 ('Singapore','Singapore',1.3,103.8,true, now() - interval '3 days'),
 ('Tokyo','Japan',35.7,139.7,true, now() - interval '2 days'),
 ('Sydney','Australia',-33.9,151.2,true, now() - interval '2 days'),
 ('Toronto','Canada',43.7,-79.4,true, now() - interval '2 days'),
 ('New York','United States',40.7,-74.0,true, now() - interval '1 day'),
 ('Austin','United States',30.3,-97.7,true, now() - interval '1 day'),
 ('Mexico City','Mexico',19.4,-99.1,true, now() - interval '1 day'),
 ('Bogotá','Colombia',4.7,-74.1,true, now() - interval '20 hours'),
 ('São Paulo','Brazil',-23.6,-46.6,true, now() - interval '12 hours');
