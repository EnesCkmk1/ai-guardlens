-- Only the chosen public title and aggregate metrics cross the trust boundary.
create table private.publications (
 project_id uuid primary key references public.projects on delete cascade,
 handle uuid unique not null default gen_random_uuid(),
 title text not null check(length(btrim(title)) between 1 and 64)
);
create table private.activity (
 project_id uuid references public.projects on delete cascade,
 seq bigint generated always as identity,
 happened timestamptz not null default clock_timestamp(),
 actor uuid not null, event text not null, subject uuid, new_role text,
 primary key(project_id,seq)
);
alter table private.publications enable row level security;
alter table private.activity enable row level security;
revoke all on private.publications,private.activity from public,anon,authenticated;

create function private.record_event(pid uuid, event text, subject uuid default null, new_role text default null)
returns void language plpgsql security definer set search_path='' as $$
begin
 insert into private.activity(project_id,actor,event,subject,new_role)
 values(pid,auth.uid(),event,subject,new_role);
 delete from private.activity a where project_id=pid and seq in
 (select seq from private.activity where project_id=pid order by seq desc offset 200);
end $$;
revoke all on function private.record_event(uuid,text,uuid,text) from public,anon,authenticated;

create function private.audit_changes() returns trigger language plpgsql security definer set search_path='' as $$
begin
 -- Ignore retention and FK cascades.
 if pg_trigger_depth()=1 and auth.uid() is not null then
   if tg_op='DELETE' then
     perform private.record_event(old.project_id,'Removed run',old.id);
   elsif old.upload_hash is distinct from new.upload_hash then
     perform private.record_event(new.id,case when new.upload_hash is null then 'Revoked upload key' else 'Issued upload key' end);
   end if;
 end if;
 return null;
end $$;
revoke all on function private.audit_changes() from public,anon,authenticated;
create trigger audit_removed after delete on public.evaluations for each row execute function private.audit_changes();
create trigger audit_upload after update of upload_hash on public.projects for each row execute function private.audit_changes();

alter function private.team(uuid,text,jsonb) rename to team_core;
revoke all on function private.team_core(uuid,text,jsonb) from public,anon,authenticated;
create function private.team(pid uuid, op text, args jsonb) returns jsonb language plpgsql
security definer set search_path='' as $$
declare result jsonb; tier text; label text;
begin
 if op in ('publish','unpublish','activity') then
   perform 1 from public.projects where id=pid for update;
   tier:=private.access_level(pid);
   if auth.uid() is null or tier is null or (tier<>'owner' and not (tier='admin' and op='activity'))
      then raise exception 'Access denied'; end if;
   if op='activity' then
     return coalesce((select jsonb_agg(jsonb_build_object('time',a.happened,'event',a.event,
       'actor',coalesce((select identity_data->>'user_name' from auth.identities
          where user_id=a.actor and provider='github' limit 1),left(a.actor::text,8)),
       'subject',left(a.subject::text,8),'role',a.new_role) order by a.seq desc)
       from private.activity a where project_id=pid),'[]');
   elsif op='publish' then
     insert into private.publications(project_id,title) values(pid,btrim(args->>'title'));
   else
     delete from private.publications where project_id=pid;
     if not found then raise exception 'Page unavailable'; end if;
   end if;
   result:='true';
 else
   result:=private.team_core(pid,op,args);
 end if;
 if op='info' then
   return result || jsonb_build_object('publication',(select to_jsonb(p)-'project_id' from private.publications p where project_id=pid));
 end if;
 if op='join' then pid:=(result#>>'{}')::uuid; end if;
 label:=case op when 'publish' then 'Published trust page' when 'unpublish' then 'Unpublished trust page'
 when 'invite' then 'Created invitation' when 'cancel' then 'Cancelled invitation'
 when 'role' then 'Changed role' when 'remove' then 'Removed teammate' when 'join' then 'Joined project'
 when 'leave' then 'Left project' when 'key' then 'Issued read key' when 'revoke' then 'Revoked read key'
 when 'link' then 'Saved GitHub plan' when 'unlink' then 'Disconnected repository' end;
 if label is not null then
   perform private.record_event(pid,label,
    case when op in ('role','remove','cancel','revoke') then (args->>'id')::uuid end,
    case when op in ('role','invite') then args->>'role' end);
 end if;
 return result;
end $$;
revoke all on function private.team(uuid,text,jsonb) from public,anon;
grant execute on function private.team(uuid,text,jsonb) to authenticated;
create or replace function public.workspace_action(pid uuid, op text, args jsonb default '{}') returns jsonb
language sql security invoker set search_path='' as $$select private.team(pid,op,args)$$;

create function private.trust_page(page uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('title',p.title,'runs',coalesce((
  select jsonb_agg(jsonb_build_object('saved',r.saved_at,'passed',m.passed,'cases',m.cases,
   'score',m.score,'blocked',m.blocked) order by r.saved_at desc,r.id desc)
  from (select id,saved_at,snapshot from public.evaluations
    where project_id=p.project_id and source<>'Sample' order by saved_at desc,id desc limit 20) r
  cross join lateral (
    select count(*) as cases,count(*) filter(where n%3=0) as passed,
     100*sum(case when n%3=0 then weight else 0 end)/sum(weight) as score,
     bool_or(n%3<>0 and (weight=3 or n>=6 or n%3=2)) as blocked
    from jsonb_array_elements(r.snapshot->3) g,
     lateral regexp_split_to_table(g->>1,'') d,
     lateral (select strpos('0123456789ab',d)-1 as n) v,
     lateral (select case when n%6>=3 then 3 else 1 end as weight) w
  ) m
 ),'[]')) from private.publications p where p.handle=page
$$;
create function public.trust_page(page uuid) returns jsonb language sql stable security invoker
 set search_path='' as $$select private.trust_page(page)$$;
revoke all on function private.trust_page(uuid),public.trust_page(uuid) from public;
grant execute on function private.trust_page(uuid),public.trust_page(uuid) to anon,authenticated;
