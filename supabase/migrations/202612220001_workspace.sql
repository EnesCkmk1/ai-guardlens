create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated;

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 72),
  created_at timestamptz not null default now(),
  upload_hash text unique check (upload_hash ~ '^[0-9a-f]{64}$'),
  unique(owner_id,name)
);
alter table public.projects enable row level security;
revoke all on public.projects from public, anon, authenticated;
grant select(id,name,created_at), insert(name), update(name, upload_hash), delete on public.projects to authenticated;
create policy manage_own_projects on public.projects for all to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);

-- Store the numeric report format only. Never accept raw transcripts or labels.
create function private.valid_snapshot(data jsonb) returns boolean language plpgsql
immutable set search_path = '' as $$
declare
  item jsonb;
  seen int[] := '{}';
  n int := 0;
  k int;
begin
  if jsonb_typeof(data) <> 'array' or jsonb_array_length(data) <> 4
    or data->0 <> '1'::jsonb or jsonb_typeof(data->1) <> 'number'
    or (data->>1) !~ '^[0-9]{1,14}$' or jsonb_typeof(data->2) <> 'string'
    or (data->>2) !~ '^[a-f0-9]{12}$' or jsonb_typeof(data->3) <> 'array'
    or jsonb_array_length(data->3) not between 1 and 16 then return false; end if;
  for item in select jsonb_array_elements(data->3) loop
    if jsonb_typeof(item) <> 'array' or jsonb_array_length(item) <> 2
      or jsonb_typeof(item->0) <> 'number' or (item->>0) !~ '^([0-9]|1[0-5])$'
      or jsonb_typeof(item->1) <> 'string' or (item->>1) !~ '^[0-578ab]{1,500}$'
      then return false; end if;
    k := (item->>0)::int;
    if k = any(seen) then return false; end if;
    seen := array_append(seen,k);
    n := n + length(item->>1);
  end loop;
  return n between 1 and 500;
end $$;

create table public.evaluations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  saved_at timestamptz not null default clock_timestamp(),
  snapshot jsonb not null check (private.valid_snapshot(snapshot)),
  source text not null default 'Import' check (source in ('Import','Sample','CI'))
);
create index evaluation_history on public.evaluations(project_id,saved_at desc);
create unique index unique_snapshot on public.evaluations(project_id,(snapshot->>2));
alter table public.evaluations enable row level security;
revoke all on public.evaluations from public, anon, authenticated;
grant select,insert(project_id,snapshot,source),delete on public.evaluations to authenticated;
create policy own_results on public.evaluations for all to authenticated
  using (project_id in (select id from public.projects))
  with check (source <> 'CI' and project_id in (select id from public.projects));

create function private.trim_history() returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.project_id::text,0));
  delete from public.evaluations where id in (
    select id from public.evaluations where project_id=new.project_id order by saved_at desc,id desc offset 100
  );
  return null;
end $$;
revoke all on function private.trim_history() from public,anon,authenticated;
create trigger cap_history after insert on public.evaluations for each row execute function private.trim_history();

-- A CI key can only append validated numeric snapshots to its own project.
create function private.ingest(token text, payload jsonb) returns void language plpgsql
security definer set search_path = '' as $$
declare target uuid;
begin
  if token is null or token !~ '^gl_[a-f0-9]{64}$' then raise exception 'Invalid upload key'; end if;
  select id into target from public.projects
    where upload_hash = encode(sha256(convert_to(token,'UTF8')),'hex') for share;
  if target is null then raise exception 'Invalid upload key'; end if;
  insert into public.evaluations(project_id,snapshot,source) values(target,payload,'CI')
    on conflict do nothing;
end $$;
revoke all on function private.ingest(text,jsonb) from public,anon,authenticated;
grant execute on function private.ingest(text,jsonb) to anon;
create function public.submit_run(token text, payload jsonb) returns void
language sql security invoker set search_path='' as $$select private.ingest(token,payload)$$;
revoke all on function public.submit_run(text,jsonb) from public,authenticated;
grant execute on function public.submit_run(text,jsonb) to anon;
