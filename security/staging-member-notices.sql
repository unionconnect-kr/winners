-- Apply only to the MANEE government-notice test project.
do $$ begin
  if to_regclass('manee_bizinfo_stage.notices') is null then raise exception 'Expected the MANEE notices staging database'; end if;
end $$;
create schema manee_broadcast;
revoke all on schema manee_broadcast from public, anon, authenticated, service_role;
alter default privileges in schema manee_broadcast revoke execute on functions from public;
create table manee_broadcast.notices (
 id uuid primary key, created_by uuid, signature jsonb not null,
 title text not null check(length(title) between 1 and 120), body text not null check(length(body) between 1 and 4000),
 audience text not null check(audience in ('all','selected')), popup boolean not null, inbox boolean not null, push boolean not null,
 related_id text, created_at timestamptz not null default now(), check (popup or inbox or push)
);
create table manee_broadcast.recipients (
 notice_id uuid not null references manee_broadcast.notices on delete cascade,
 user_id uuid not null references public.profiles(user_id) on delete cascade,
 read_at timestamptz, dismissed_at timestamptz, primary key(notice_id,user_id)
);
create index on manee_broadcast.recipients(user_id,notice_id);
create table manee_broadcast.devices (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade,
 session_id uuid not null references auth.sessions(id) on delete cascade, platform text not null check(platform in ('android','ios')),
 token text not null, unique(platform,token), unique(session_id,platform)
);
create index on manee_broadcast.devices(user_id);
create table manee_broadcast.deliveries (
 id uuid primary key default gen_random_uuid(), notice_id uuid not null, user_id uuid not null,
 device_id uuid references manee_broadcast.devices on delete set null, platform text not null check(platform in ('android','ios')),
 state text not null default 'pending' check(state in ('pending','sent','failed','skipped')), attempts integer not null default 0,
 lease uuid, available_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '24 hours',
 foreign key(notice_id,user_id) references manee_broadcast.recipients on delete cascade, unique(notice_id,device_id)
);
create index on manee_broadcast.deliveries(available_at) where state='pending';
alter table manee_broadcast.notices enable row level security;
alter table manee_broadcast.recipients enable row level security;
alter table manee_broadcast.devices enable row level security;
alter table manee_broadcast.deliveries enable row level security;
create view manee_broadcast.members as
 select a.user_id from private.hq_accounts a join public.profiles p using(user_id) join auth.users u on u.id=p.user_id
 where a.status='active' and p.status='active' and (u.banned_until is null or u.banned_until<=now())
 and not exists(select 1 from private.hq_deletion_queue q where q.entity_type='account' and q.entity_id=a.user_id and q.status in ('pending','blocked'));
create view manee_broadcast.enabled_devices as
 select d.* from manee_broadcast.devices d join manee_broadcast.members m using(user_id)
 join auth.sessions s on s.id=d.session_id and s.user_id=d.user_id where s.not_after is null or s.not_after>now();

create function manee_broadcast.hq(p_action text,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); nid uuid; picked uuid[]; mode text:=p_data->>'audience';
 ttl text:=btrim(p_data->>'title'); msg text:=btrim(p_data->>'body'); linked text:=nullif(p_data->>'related_id','');
 pop boolean:=coalesce((p_data->>'popup')::boolean,false); box boolean:=coalesce((p_data->>'inbox')::boolean,false);
 mobile boolean:=coalesce((p_data->>'push')::boolean,false); fingerprint jsonb; cnt integer; n integer; rec record; result jsonb;
begin
 if actor is null or not private.has_platform_role(array['super_admin','admin','support','read_only']) then raise insufficient_privilege; end if;
 if p_action='recent' then
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]') into result from (
   select c.id,c.title,c.audience,c.created_at,c.popup,c.inbox,c.push,
    (select count(*) from manee_broadcast.recipients r where r.notice_id=c.id) as members,
    (select count(*) from manee_broadcast.recipients r where r.notice_id=c.id and read_at is not null) as opened,
    (select count(*) from manee_broadcast.deliveries d where d.notice_id=c.id) as devices,
    (select count(*) from manee_broadcast.deliveries d where d.notice_id=c.id and state='sent') as sent,
    (select count(*) from manee_broadcast.deliveries d where d.notice_id=c.id and state='pending') as pending,
    (select count(*) from manee_broadcast.deliveries d where d.notice_id=c.id and state in ('failed','skipped')) as undelivered
   from manee_broadcast.notices c order by c.created_at desc,c.id limit 30) x;
  return result;
 end if;
 if not private.has_platform_role(array['super_admin','admin']) then raise insufficient_privilege; end if;
 if p_action not in ('preview','publish') or p_action is null then raise exception '지원하지 않는 작업입니다.'; end if;
 if mode is null or mode not in ('all','selected') or not(pop or box or mobile) then raise exception '수신 대상과 전달 방식을 선택해 주세요.'; end if;
 if jsonb_typeof(coalesce(p_data->'ids','[]'))<>'array' then raise exception '회원 선택을 확인해 주세요.'; end if;
 select coalesce(array_agg(distinct v::uuid order by v::uuid),'{}') into picked from jsonb_array_elements_text(coalesce(p_data->'ids','[]')) as t(v);
 if (mode='selected')<>(cardinality(picked)>0) then raise exception '대상 회원을 다시 선택해 주세요.'; end if;
 if p_action='publish' then
  if ttl is null or msg is null or length(ttl) not between 1 and 120 or length(msg) not between 1 and 4000 then raise exception '제목과 내용을 확인해 주세요.'; end if;
  nid:=(p_data->>'id')::uuid;
  if nid is null then raise exception '발송 식별자가 필요합니다.'; end if;
  fingerprint:=jsonb_build_array(mode,to_jsonb(picked),pop,box,mobile,ttl,msg,linked);
  perform pg_advisory_xact_lock(hashtextextended(nid::text,0));
  select c.created_by,c.signature into rec from manee_broadcast.notices c where c.id=nid;
  if found then
   if rec.created_by is distinct from actor or rec.signature is distinct from fingerprint then raise exception '이미 사용한 발송 식별자입니다.'; end if;
   return jsonb_build_object('id',nid,'members',(select count(*) from manee_broadcast.recipients where notice_id=nid),'devices',(select count(*) from manee_broadcast.deliveries where notice_id=nid));
  end if;
 end if;
 if linked is not null and not exists(select 1 from manee_bizinfo_stage.notices b where b.id=linked and b.visible) then raise exception '연결할 공고를 확인해 주세요.'; end if;
 select count(*) into cnt from manee_broadcast.members where mode='all' or user_id=any(picked);
 if cnt=0 or (mode='selected' and cnt<>cardinality(picked)) then raise exception '발송 가능한 회원을 다시 선택해 주세요.'; end if;
 if p_action='preview' then
  return jsonb_build_object('members',cnt,'devices',(select count(*) from manee_broadcast.enabled_devices where mobile and (mode='all' or user_id=any(picked))));
 end if;
 insert into manee_broadcast.notices(id,created_by,signature,title,body,audience,popup,inbox,push,related_id) values(nid,actor,fingerprint,ttl,msg,mode,pop,box,mobile,linked);
 insert into manee_broadcast.recipients(notice_id,user_id) select nid,user_id from manee_broadcast.members where mode='all' or user_id=any(picked);
 get diagnostics cnt=row_count;
 if cnt=0 or (mode='selected' and cnt<>cardinality(picked)) then raise exception '대상 회원 상태가 변경됐습니다.'; end if;
 if mobile then
  insert into manee_broadcast.deliveries(notice_id,user_id,device_id,platform)
   select nid,r.user_id,d.id,d.platform from manee_broadcast.recipients r join manee_broadcast.enabled_devices d using(user_id) where r.notice_id=nid;
  get diagnostics n=row_count;
 end if;
 return jsonb_build_object('id',nid,'members',cnt,'devices',coalesce(n,0));
end $$;

create function manee_broadcast.member(p_action text,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); sid uuid:=(auth.jwt()->>'session_id')::uuid; nid uuid:=(p_data->>'id')::uuid;
 plat text:=p_data->>'platform'; value text:=p_data->>'token'; ans jsonb; pop jsonb; cursor_time timestamptz; cursor_id uuid; 
begin
 if uid is null or not private.is_live_manee_session() or not exists(select 1 from manee_broadcast.members where user_id=uid) then raise insufficient_privilege; end if;
 if p_action in ('register','unregister','device') then
  if plat is null or plat not in ('android','ios') then raise exception '기기 종류를 확인해 주세요.'; end if;
  if p_action='device' then return to_jsonb(exists(select 1 from manee_broadcast.devices where session_id=sid and platform=plat and user_id=uid)); end if;
  if p_action='unregister' then delete from manee_broadcast.devices where session_id=sid and platform=plat and user_id=uid; return 'true'; end if;
  if value is null or (plat='android' and (length(value) not between 20 and 4096 or value !~ '^[A-Za-z0-9_:-]+$')) or (plat='ios' and (length(value) not between 32 and 512 or value !~ '^[0-9a-f]+$' or length(value)%2<>0)) then raise exception '기기 등록 정보를 확인해 주세요.'; end if;
  delete from manee_broadcast.devices where platform=plat and token=value and (user_id=uid or not exists(select 1 from manee_broadcast.enabled_devices e where e.id=devices.id)) and session_id<>sid;
  insert into manee_broadcast.devices(user_id,session_id,platform,token) values(uid,sid,plat,value)
   on conflict(session_id,platform) do update set token=excluded.token where devices.user_id=uid;
  return 'true';
 elsif p_action='feed' then
  cursor_time:=(p_data->>'before_time')::timestamptz; cursor_id:=(p_data->>'before_id')::uuid;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id desc),'[]') into ans from (
   select c.id,c.title,c.created_at,r.read_at from manee_broadcast.recipients r join manee_broadcast.notices c on c.id=r.notice_id
   where r.user_id=uid and c.inbox and (cursor_time is null or (c.created_at,c.id)<(cursor_time,cursor_id))
   order by c.created_at desc,c.id desc limit 25) x;
  select to_jsonb(x) into pop from (select c.id,c.title,c.body,c.related_id from manee_broadcast.recipients r join manee_broadcast.notices c on c.id=r.notice_id
   where r.user_id=uid and c.popup and r.dismissed_at is null order by c.created_at desc,c.id desc limit 1)x;
  return jsonb_build_object('items',ans,'popup',pop,'unread',(select count(*) from manee_broadcast.recipients r join manee_broadcast.notices c on c.id=r.notice_id where r.user_id=uid and c.inbox and r.read_at is null));
 elsif p_action in ('open','dismiss') then
  update manee_broadcast.recipients r set read_at=case when p_action='open' then coalesce(r.read_at,now()) else r.read_at end,
   dismissed_at=case when c.popup then coalesce(r.dismissed_at,now()) else r.dismissed_at end from manee_broadcast.notices c
   where r.notice_id=c.id and c.id=nid and r.user_id=uid and (p_action='open' or c.popup)
   returning jsonb_build_object('id',c.id,'title',c.title,'body',c.body,'related_id',c.related_id,'created_at',c.created_at) into ans;
  if not found then raise insufficient_privilege; end if;
  return ans;
 end if;
 raise exception '지원하지 않는 작업입니다.';
end $$;

create function public.staging_hq_member_notices(p_action text,p_data jsonb default '{}') returns jsonb
language sql security invoker set search_path='' as $$ select manee_broadcast.hq(p_action,p_data) $$;
create function public.staging_member_notices(p_action text,p_data jsonb default '{}') returns jsonb
language sql security invoker set search_path='' as $$ select manee_broadcast.member(p_action,p_data) $$;
revoke all on function public.staging_hq_member_notices(text,jsonb), public.staging_member_notices(text,jsonb) from public, anon, authenticated, service_role;
revoke all on all functions in schema manee_broadcast from public, anon, authenticated, service_role;
revoke all on all tables in schema manee_broadcast from public, anon, authenticated, service_role;
grant usage on schema manee_broadcast to authenticated, service_role;
grant execute on function public.staging_hq_member_notices(text,jsonb),public.staging_member_notices(text,jsonb),manee_broadcast.hq(text,jsonb),manee_broadcast.member(text,jsonb) to authenticated;

create function manee_broadcast.dispatch(p_secret text,p_action text,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare jobs jsonb; job_id uuid; cleared uuid;
begin
 if auth.jwt()->>'role' is distinct from 'service_role' or not exists(select 1 from vault.decrypted_secrets where name='manee_stage_notice_dispatch' and decrypted_secret=p_secret) then raise insufficient_privilege; end if;
 if p_action='claim' then
  update manee_broadcast.deliveries d set state='skipped',lease=null where d.state='pending' and
   (d.expires_at<=now() or not exists(select 1 from manee_broadcast.enabled_devices e where e.id=d.device_id and e.user_id=d.user_id));
  update manee_broadcast.deliveries set state='failed',lease=null where state='pending' and attempts>=4 and available_at<=now();
  with next_jobs as (
   select d.id from manee_broadcast.deliveries d where d.state='pending' and d.available_at<=now() and d.attempts<4
   order by d.available_at,d.id for update skip locked limit 20
  ), claimed as (
   update manee_broadcast.deliveries d set lease=gen_random_uuid(),attempts=attempts+1,available_at=now()+interval '2 minutes'
   from next_jobs j where j.id=d.id returning d.*
  ) select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'lease',d.lease,'platform',d.platform,'token',e.token,
    'notice_id',c.id,'title',c.title,'body',left(c.body,260))),'[]') into jobs
   from claimed d join manee_broadcast.enabled_devices e on e.id=d.device_id and e.user_id=d.user_id join manee_broadcast.notices c on c.id=d.notice_id;
  return jobs;
 elsif p_action='finish' and p_data->>'result' in ('sent','invalid','retry','failed') then
  update manee_broadcast.deliveries d set state=case p_data->>'result' when 'sent' then 'sent' when 'invalid' then 'skipped' when 'failed' then 'failed' else case when attempts>=4 then 'failed' else 'pending' end end,
    lease=null,available_at=now()+interval '1 minute'*attempts
   where d.id=(p_data->>'id')::uuid and d.lease=(p_data->>'lease')::uuid and d.state='pending' returning d.id,d.device_id into job_id,cleared;
  if job_id is not null and p_data->>'result'='invalid' then delete from manee_broadcast.devices where id=cleared and token=p_data->>'token'; end if;
  return to_jsonb(job_id is not null);
 end if;
 raise exception 'Invalid dispatch operation';
end $$;
create function public.staging_dispatch_member_notices(p_secret text,p_action text,p_data jsonb default '{}') returns jsonb
language sql security invoker set search_path='' as $$select manee_broadcast.dispatch(p_secret,p_action,p_data)$$;
revoke all on function public.staging_dispatch_member_notices(text,text,jsonb), manee_broadcast.dispatch(text,text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.staging_dispatch_member_notices(text,text,jsonb), manee_broadcast.dispatch(text,text,jsonb) to service_role;
do $$begin
 if not exists(select 1 from vault.secrets where name='manee_stage_notice_dispatch') then
  perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'manee_stage_notice_dispatch');
 end if;
end$$;
create function manee_broadcast.wake() returns void language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from manee_broadcast.deliveries where state='pending' and available_at<=now()) then
  perform net.http_post(url:='https://obpkzecgswnfuyhwvncd.supabase.co/functions/v1/manee-member-notice-delivery',
   headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='manee_stage_notice_dispatch')),
   body:='{}'::jsonb,timeout_milliseconds:=55000);
 end if;
end$$;
revoke all on function manee_broadcast.wake() from public, anon, authenticated, service_role;
select cron.schedule('manee-stage-member-notices','* * * * *','select manee_broadcast.wake()');
