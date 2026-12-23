-- Private state is only reachable through the fixed, scoped operations below.
create table private.members (
  project_id uuid references public.projects on delete cascade,
  member_id uuid references auth.users on delete cascade,
  access text not null check(access in ('admin','member','viewer')),
  primary key(project_id,member_id)
);
create index members_by_user on private.members(member_id);
create table private.invites (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects on delete cascade,
  issuer uuid not null references auth.users on delete cascade,
  access text not null check(access in ('admin','member','viewer')),
  digest text unique not null check(digest ~ '^[0-9a-f]{64}$'),
  expires timestamptz not null default now()+interval '24 hours'
);
create index invites_by_project on private.invites(project_id);
create table private.read_keys (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects on delete cascade,
  label text not null check(length(btrim(label)) between 1 and 48),
  digest text unique not null check(digest ~ '^[0-9a-f]{64}$'),
  calls bigint not null default 0,
  last_used timestamptz
);
create index keys_by_project on private.read_keys(project_id);
create table private.automation (
  project_id uuid primary key references public.projects on delete cascade,
  repo text not null check(repo ~ '^[a-zA-Z0-9-]{1,39}/[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,99}$'),
  cadence text not null check(cadence in ('manual','daily','weekdays','weekly')),
  utc_hour integer not null check(utc_hour between 0 and 23),
  weekday integer not null check(weekday between 0 and 6)
);
create table private.meter (
  project_id uuid references public.projects on delete cascade,
  channel text check(channel in ('read','upload')),
  window_start timestamptz not null,
  minute_calls integer not null,
  day_calls integer not null,
  primary key(project_id,channel)
);
alter table private.members enable row level security;
alter table private.invites enable row level security;
alter table private.read_keys enable row level security;
alter table private.automation enable row level security;
alter table private.meter enable row level security;
revoke all on private.members,private.invites,private.read_keys,private.automation,private.meter from public,anon,authenticated;

create function private.access_level(pid uuid) returns text
stable language sql security definer set search_path='' as $$
 select case when p.owner_id=auth.uid() then 'owner' else m.access end
 from public.projects p left join private.members m on m.project_id=p.id and m.member_id=auth.uid()
 where p.id=pid
$$;
revoke all on function private.access_level(uuid) from public,anon;
grant execute on function private.access_level(uuid) to authenticated;
create policy team_read on public.projects for select to authenticated
 using (private.access_level(id) is not null);
-- The old evaluation policy relied on only owners being able to see projects.
alter policy own_results on public.evaluations
 using (private.access_level(project_id) in ('owner','admin'))
 with check (source <> 'CI' and private.access_level(project_id) in ('owner','admin','member'));
create policy team_history on public.evaluations for select to authenticated
 using (private.access_level(project_id) is not null);

create function private.team(pid uuid, op text, args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 actor uuid := auth.uid();
 tier text;
 target uuid;
 desired text := args->>'role';
 invitation private.invites;
begin
 if actor is null then raise exception 'Sign in required'; end if;
 if op='join' then
   select project_id into pid from private.invites
   where digest=encode(sha256(convert_to(args->>'token','UTF8')),'hex') and expires>now();
 end if;
 perform 1 from public.projects where id=pid for update;
 if not found then raise exception 'Project or invitation unavailable'; end if;
 tier := private.access_level(pid);
 if op='join' then
   delete from private.invites where project_id=pid and expires>now() and
     digest=encode(sha256(convert_to(args->>'token','UTF8')),'hex') returning * into invitation;
   if not found or tier is not null then raise exception 'Invitation unavailable or already a member'; end if;
   if (select count(*) from private.members where project_id=pid)>=25 then raise exception 'Team limit reached'; end if;
   insert into private.members values(pid,actor,invitation.access);
   return to_jsonb(pid);
 end if;
 if tier is null then raise exception 'Access denied'; end if;
 if op='info' then
   return jsonb_build_object('role',tier,'self',actor,
     'members',(select jsonb_agg(jsonb_build_object('id',u.uid,'role',u.level,
        'name',coalesce((select i.identity_data->>'user_name' from auth.identities i
        where i.user_id=u.uid and i.provider='github' limit 1),'User '||left(u.uid::text,8))))
        from (select owner_id uid,'owner' as level from public.projects where id=pid
          union all select member_id,access from private.members where project_id=pid) u),
     'automation',(select to_jsonb(a)-'project_id' from private.automation a where project_id=pid),
     'invites',case when tier in ('admin','owner') then
        (select jsonb_agg(jsonb_build_object('id',id,'role',access,'expires',expires))
         from private.invites where project_id=pid and expires>now() and (tier='owner' or access<>'admin')) end,
     'keys',case when tier='owner' then (select jsonb_agg(to_jsonb(k)-'digest'-'project_id') from private.read_keys k where project_id=pid) end,
     'usage',case when tier='owner' then (select jsonb_object_agg(channel,day_calls) from private.meter where project_id=pid and window_start>=date_trunc('day',now(),'UTC')) end);
 end if;
 if op='leave' and tier<>'owner' then
   delete from private.invites where project_id=pid and issuer=actor;
   delete from private.members where project_id=pid and member_id=actor;
   return 'true';
 end if;
 if tier not in ('owner','admin') then raise exception 'Manager required'; end if;
 if op='invite' and (tier='owner' or desired in ('member','viewer')) then
   delete from private.invites where project_id=pid and expires<=now();
   if (select count(*) from private.invites where project_id=pid)>=10 then raise exception 'Invite limit reached'; end if;
   insert into private.invites(project_id,issuer,access,digest) values(pid,actor,desired,args->>'digest');
 elsif op='cancel' then
   delete from private.invites where project_id=pid and id=(args->>'id')::uuid and (tier='owner' or access<>'admin');
 elsif op in ('remove','role') then
   target := (args->>'id')::uuid;
   if actor=target or (tier='admin' and (desired='admin' or exists(select from private.members
      where project_id=pid and member_id=target and access='admin'))) then raise exception 'Role not allowed'; end if;
   delete from private.invites where project_id=pid and issuer=target;
   if op='remove' then delete from private.members where project_id=pid and member_id=target;
   else update private.members set access=desired where project_id=pid and member_id=target; end if;
   if not found then raise exception 'Member unavailable'; end if;
 elsif tier='owner' and op='key' then
   if (select count(*) from private.read_keys where project_id=pid)>=5 then raise exception 'Key limit reached'; end if;
   insert into private.read_keys(project_id,label,digest) values(pid,args->>'label',args->>'digest');
 elsif tier='owner' and op='revoke' then
   delete from private.read_keys where project_id=pid and id=(args->>'id')::uuid;
 elsif tier='owner' and op='link' then
   insert into private.automation values(pid,args->>'repo',args->>'cadence',(args->>'hour')::int,(args->>'day')::int)
    on conflict(project_id) do update set repo=excluded.repo,cadence=excluded.cadence,utc_hour=excluded.utc_hour,weekday=excluded.weekday;
 elsif tier='owner' and op='unlink' then
   delete from private.automation where project_id=pid;
   update public.projects set upload_hash=null where id=pid;
 else raise exception 'Operation not allowed'; end if;
 return 'true';
end $$;
revoke all on function private.team(uuid,text,jsonb) from public,anon;
grant execute on function private.team(uuid,text,jsonb) to authenticated;
create function public.workspace_action(pid uuid, op text, args jsonb default '{}') returns jsonb
language sql security invoker set search_path='' as $$select private.team(pid,op,args)$$;
revoke all on function public.workspace_action(uuid,text,jsonb) from public,anon;
grant execute on function public.workspace_action(uuid,text,jsonb) to authenticated;

create function private.consume(pid uuid, kind text) returns void language plpgsql
security definer set search_path='' as $$
declare n private.meter;
begin
 insert into private.meter as m values(pid,kind,date_trunc('minute',now()),1,1)
 on conflict(project_id,channel) do update set
 minute_calls=case when m.window_start=excluded.window_start then m.minute_calls+1 else 1 end,
 day_calls=case when m.window_start>=date_trunc('day',now(),'UTC') then m.day_calls+1 else 1 end,
 window_start=excluded.window_start returning * into n;
 if n.minute_calls>30 or n.day_calls>500 then raise sqlstate 'PT429' using message='Project quota exceeded'; end if;
end $$;
revoke all on function private.consume(uuid,text) from public,anon,authenticated;
create or replace function private.ingest(token text, payload jsonb) returns void language plpgsql
security definer set search_path='' as $$
declare target uuid;
begin
 if token is null or token !~ '^gl_[a-f0-9]{64}$' then raise exception 'Invalid upload key'; end if;
 select id into target from public.projects where upload_hash = encode(sha256(convert_to(token,'UTF8')),'hex') for share;
 if target is null then raise exception 'Invalid upload key'; end if;
 perform private.consume(target,'upload');
 insert into public.evaluations(project_id,snapshot,source) values(target,payload,'CI') on conflict do nothing;
end $$;
create function private.history_v1(token text, amount int) returns jsonb language plpgsql
security definer set search_path='' as $$
declare target uuid;
begin
 if amount is null or amount not between 1 and 20 then raise sqlstate 'PT400' using message='Choose 1 to 20 results'; end if;
 update private.read_keys set calls=calls+1,last_used=now()
 where digest=encode(sha256(convert_to(token,'UTF8')),'hex') and token ~ '^glr_[a-f0-9]{64}$' returning project_id into target;
 if target is null then raise sqlstate 'PT401' using message='Invalid read key'; end if;
 perform private.consume(target,'read');
 return coalesce((select jsonb_agg(to_jsonb(r) order by r.saved_at desc,r.id desc) from
  (select id,saved_at,source,snapshot from public.evaluations where project_id=target order by saved_at desc,id desc limit amount) r),'[]'::jsonb);
end $$;
revoke all on function private.history_v1(text,int) from public,authenticated;
grant execute on function private.history_v1(text,int) to anon;
create function public.history_v1(token text, amount int default 10) returns jsonb
language sql security invoker set search_path='' as $$select private.history_v1(token,amount)$$;
revoke all on function public.history_v1(text,int) from public,authenticated;
grant execute on function public.history_v1(text,int) to anon;
