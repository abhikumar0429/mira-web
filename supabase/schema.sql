-- Mira on Supabase: run this once in Supabase > SQL Editor > New query > Run.
-- One table holds every record. "coll" is the collection:
--   posts, replies      shared with every signed-in woman
--   reports, feedback   write-only (nobody can read them from the app)
--   data/users/<uid>    private to that woman: profile, saved questions, AI history

create table if not exists public.docs (
  coll       text        not null,
  id         text        not null,
  owner      uuid        default auth.uid(),
  data       jsonb       not null,
  ts         bigint      not null default (extract(epoch from now()) * 1000)::bigint,
  created_at timestamptz not null default now(),
  primary key (coll, id)
);

create index if not exists docs_coll_ts on public.docs (coll, ts);

-- Newer Supabase projects don't give signed-in users table access automatically.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table public.docs to authenticated;

alter table public.docs enable row level security;

drop policy if exists "read shared and own" on public.docs;
create policy "read shared and own" on public.docs
  for select to authenticated
  using (coll in ('posts', 'replies') or coll = 'data/users/' || auth.uid()::text);

drop policy if exists "write own rows" on public.docs;
create policy "write own rows" on public.docs
  for insert to authenticated
  with check (
    owner = auth.uid()
    and (coll in ('posts', 'replies', 'reports', 'feedback') or coll = 'data/users/' || auth.uid()::text)
  );

drop policy if exists "update own private rows" on public.docs;
create policy "update own private rows" on public.docs
  for update to authenticated
  using (owner = auth.uid() and coll = 'data/users/' || auth.uid()::text)
  with check (owner = auth.uid() and coll = 'data/users/' || auth.uid()::text);

drop policy if exists "delete own private rows" on public.docs;
create policy "delete own private rows" on public.docs
  for delete to authenticated
  using (owner = auth.uid() and coll = 'data/users/' || auth.uid()::text);

-- Live updates for the circle.
do $$ begin
  alter publication supabase_realtime add table public.docs;
exception when duplicate_object then null; end $$;
