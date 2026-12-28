-- Partner Radar: what the team records about the practices it is working.
--
-- The ranked list itself is not in the database. It is derived from the public register
-- and lives in the repository as audited JSON. Only what people on the team write is
-- stored here: where a practice has got to, who has taken it, and notes after a call.
--
-- Access is by membership. Signing in is not enough: an account sees and writes nothing
-- until someone adds it to radar_members, and nobody can add themselves.

create schema if not exists private;

create table public.radar_members (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 60),
  added_at     timestamptz not null default now()
);
comment on table public.radar_members is 'Partner Radar: the accounts allowed to see and record team tracking.';

create table public.radar_tracking (
  city_slug    text not null check (city_slug ~ '^[a-z0-9-]+$'),
  -- The practice's company number, or its slug when it has no company record.
  practice_key text not null check (char_length(practice_key) between 1 and 120),
  stage        text not null default 'new' check (stage in ('new', 'contacted', 'talking', 'partner', 'parked')),
  owner_id     uuid references public.radar_members (user_id) on delete set null,
  updated_by   uuid references public.radar_members (user_id) on delete set null,
  updated_at   timestamptz not null default now(),
  primary key (city_slug, practice_key)
);
comment on table public.radar_tracking is 'Partner Radar: where the team has got to with each practice.';

create table public.radar_notes (
  id           bigint generated always as identity primary key,
  city_slug    text not null check (city_slug ~ '^[a-z0-9-]+$'),
  practice_key text not null check (char_length(practice_key) between 1 and 120),
  body         text not null check (char_length(btrim(body)) between 1 and 2000),
  -- Kept when a teammate leaves, so the history of a practice survives them.
  author_id    uuid default auth.uid() references public.radar_members (user_id) on delete set null,
  created_at   timestamptz not null default now()
);
comment on table public.radar_notes is 'Partner Radar: notes the team keeps on a practice.';

create index radar_notes_practice_idx on public.radar_notes (city_slug, practice_key, created_at desc);
create index radar_notes_author_idx on public.radar_notes (author_id);
create index radar_tracking_owner_idx on public.radar_tracking (owner_id);
create index radar_tracking_updated_by_idx on public.radar_tracking (updated_by);

-- Membership test used by every policy. It lives outside the API-exposed schema and
-- runs as its owner, so the policies on radar_members do not have to query themselves.
create function private.is_radar_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.radar_members where user_id = (select auth.uid()));
$$;

revoke all on function private.is_radar_member() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_radar_member() to authenticated;

-- Who changed a row, and when, is stamped by the database, not trusted from the client.
create function private.stamp_radar_tracking()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_by := (select auth.uid());
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.stamp_radar_tracking() from public, anon, authenticated;

create trigger radar_tracking_stamp
  before insert or update on public.radar_tracking
  for each row execute function private.stamp_radar_tracking();

alter table public.radar_members enable row level security;
alter table public.radar_tracking enable row level security;
alter table public.radar_notes enable row level security;

revoke all on public.radar_members, public.radar_tracking, public.radar_notes from anon, authenticated;
grant select on public.radar_members to authenticated;
grant select, insert, update on public.radar_tracking to authenticated;
grant select, insert, delete on public.radar_notes to authenticated;

create policy "Members see the team list"
  on public.radar_members for select to authenticated
  using ((select private.is_radar_member()));

create policy "Members see tracking"
  on public.radar_tracking for select to authenticated
  using ((select private.is_radar_member()));

create policy "Members start tracking a practice"
  on public.radar_tracking for insert to authenticated
  with check ((select private.is_radar_member()));

create policy "Members update tracking"
  on public.radar_tracking for update to authenticated
  using ((select private.is_radar_member()))
  with check ((select private.is_radar_member()));

create policy "Members see notes"
  on public.radar_notes for select to authenticated
  using ((select private.is_radar_member()));

create policy "Members write notes under their own name"
  on public.radar_notes for insert to authenticated
  with check ((select private.is_radar_member()) and author_id = (select auth.uid()));

create policy "Members delete their own notes"
  on public.radar_notes for delete to authenticated
  using (author_id = (select auth.uid()));

-- Teammates see each other's changes as they happen.
alter publication supabase_realtime add table public.radar_tracking, public.radar_notes;
