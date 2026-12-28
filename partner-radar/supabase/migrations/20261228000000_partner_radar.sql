-- Partner Radar: published runs.
--
-- One row per city in radar_runs (the latest run replaces the one before), and one row
-- per ranked practice in radar_practices. The documents are stored whole as jsonb: the
-- app reads them as documents and validates them against its schema on the way in, so
-- there is nothing to gain from splitting them into columns.
--
-- Row-level security is on and there are no policies, which denies everything to the
-- anon and authenticated roles. Only the service role reads or writes: the pipeline to
-- publish, the Next.js server to render. Nothing in the browser talks to the database.

create table public.radar_runs (
  city_slug     text primary key check (city_slug ~ '^[a-z0-9-]+$'),
  city_name     text not null,
  snapshot_date date not null,
  generated_at  timestamptz not null,
  summary       jsonb not null
);

create table public.radar_practices (
  city_slug text not null references public.radar_runs (city_slug) on delete cascade,
  slug      text not null check (slug ~ '^[a-z0-9-]+$'),
  rank      integer not null check (rank > 0),
  detail    jsonb not null,
  primary key (city_slug, slug)
);

comment on table public.radar_runs is 'Partner Radar: the latest published run for each city (RunSummary).';
comment on table public.radar_practices is 'Partner Radar: one dossier per ranked practice in a city''s latest run (PracticeDetail).';

alter table public.radar_runs enable row level security;
alter table public.radar_practices enable row level security;
