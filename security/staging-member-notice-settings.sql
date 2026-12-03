-- Apply only to the MANEE staging project, alongside staging-member-notices.sql.
create table manee_broadcast.device_status (
  session_id uuid not null references auth.sessions(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  platform text not null check(platform in ('android','ios')),
  permission text not null check(permission in ('granted','denied','prompt','unknown')),
  business_choice boolean, hq_choice boolean, checked_at timestamptz not null,
  primary key(session_id,platform)
);
create index device_status_owner on manee_broadcast.device_status(user_id);
alter table manee_broadcast.device_status enable row level security;
revoke all on manee_broadcast.device_status from public, anon, authenticated, service_role;

create function manee_broadcast.report_settings(p_data jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare
  uid uuid:=auth.uid(); sid uuid:=(auth.jwt()->>'session_id')::uuid;
  plat text:=p_data->>'platform'; perm text:=p_data->>'permission';
begin
  if uid is null or sid is null or (p_data?'expected_user' and p_data->>'expected_user' is distinct from uid::text)
    or not private.is_live_manee_session()
    or not exists(select 1 from auth.sessions s where s.id=sid and s.user_id=uid and (s.not_after is null or s.not_after>now()))
    or not exists(select 1 from manee_broadcast.members m where m.user_id=uid) then raise insufficient_privilege; end if;
  if plat is null or plat not in ('android','ios') or perm is null or perm not in ('granted','denied','prompt','unknown')
    or (p_data?'business_choice' and jsonb_typeof(p_data->'business_choice')<>'boolean')
    or (p_data?'hq_choice' and jsonb_typeof(p_data->'hq_choice')<>'boolean') then
    raise exception '알림 상태 값을 확인해 주세요.' using errcode='22023'; end if;
  insert into manee_broadcast.device_status as d(session_id,user_id,platform,permission,business_choice,hq_choice,checked_at)
  values(sid,uid,plat,perm,(p_data->>'business_choice')::boolean,(p_data->>'hq_choice')::boolean,clock_timestamp())
  on conflict(session_id,platform) do update set
    permission=excluded.permission, checked_at=excluded.checked_at,
    business_choice=coalesce(excluded.business_choice,d.business_choice),
    hq_choice=coalesce(excluded.hq_choice,d.hq_choice)
  where d.user_id=excluded.user_id;
end $$;
create function public.staging_notice_device_status(p_data jsonb) returns void
language sql security invoker set search_path='' as $$select manee_broadcast.report_settings(p_data)$$;

create function manee_broadcast.owner_settings(p_search text,p_page integer,p_owner uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb; term text:=left(lower(btrim(coalesce(p_search,''))),100);
begin
  if not private.has_platform_role(array['super_admin','admin','support','read_only']) then raise insufficient_privilege; end if;
  with owners as materialized (
    select a.user_id,a.username,a.display_name,a.created_at from private.hq_accounts a
    where (a.member_role='owner' or (a.member_role='unlinked' and exists(
      select 1 from public.owner_requests r where r.auth_user_id=a.user_id and r.status='approved' and nullif(btrim(r.store_name),'') is not null)))
    and (p_owner is null or a.user_id=p_owner)
    and (term='' or strpos(lower(concat_ws(' ',a.display_name,a.username)),term)>0)
  ), page as (
    select * from owners order by created_at desc nulls last,user_id limit 25 offset greatest(coalesce(p_page,0),0)::bigint*25
  ), observed as (
    select d.user_id,d.session_id,d.platform,d.permission,d.checked_at,d.business_choice,d.hq_choice,false as business,false as hq
      from manee_broadcast.device_status d join page p using(user_id)
    union all select d.user_id,d.session_id,'android',null,null,null,null,true,false from private.android_push_devices d join page p using(user_id)
    union all select d.user_id,d.session_id,'ios',null,null,null,null,true,false from private.ios_push_devices d join page p using(user_id)
    union all select d.user_id,d.session_id,d.platform,null,null,null,null,false,true from manee_broadcast.enabled_devices d join page p using(user_id)
  ), devices as (
    select o.user_id,o.session_id,o.platform,max(o.permission) as permission,max(o.checked_at) as checked_at,
      bool_or(o.business_choice) as business_choice,bool_or(o.hq_choice) as hq_choice,
      bool_or(o.business) as business_registered,bool_or(o.hq) as hq_registered
    from observed o join auth.sessions s on s.id=o.session_id and s.user_id=o.user_id
    where s.not_after is null or s.not_after>now()
    group by o.user_id,o.session_id,o.platform
  ) select jsonb_build_object('total',(select count(*) from owners),'items',
    coalesce(jsonb_agg(jsonb_build_object('name',p.display_name,'username',p.username,'user_id',p.user_id,'devices',
      coalesce((select jsonb_agg(to_jsonb(d)-'session_id'-'user_id' order by d.checked_at desc nulls last,d.platform,d.session_id)
                from devices d where d.user_id=p.user_id),'[]'::jsonb))
      order by p.created_at desc nulls last,p.user_id),'[]'::jsonb)) into result from page p;
  return result;
end $$;
create function public.staging_owner_notice_settings(p_search text default '',p_page integer default 0,p_owner uuid default null)
returns jsonb language sql stable security invoker set search_path='' as $$ select manee_broadcast.owner_settings(p_search,p_page,p_owner) $$;

alter table manee_broadcast.notices add column popup_paused boolean not null default false;
do $patch$
declare original text:=pg_get_functiondef('manee_broadcast.member(text,jsonb)'::regprocedure);
anchor constant text:='c.popup and r.dismissed_at is null';
begin
  if array_length(string_to_array(original,anchor),1)<>2 then raise exception 'Unexpected member popup feed definition'; end if;
  execute replace(original,anchor,'c.popup and not c.popup_paused and r.dismissed_at is null');
end $patch$;
create function manee_broadcast.notice_controls(p_action text,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; pause boolean;
begin
  if not private.has_platform_role(array['super_admin','admin','support','read_only']) then raise insufficient_privilege; end if;
  if p_action='recent' then
    select coalesce(jsonb_agg(r.val||jsonb_build_object('popup_paused',n.popup_paused) order by r.pos),'[]'::jsonb)
    into result from jsonb_array_elements(manee_broadcast.hq('recent','{}')) with ordinality as r(val,pos)
    join manee_broadcast.notices n on n.id=(r.val->>'id')::uuid;
    return result;
  end if;
  if not private.has_platform_role(array['super_admin','admin']) then raise insufficient_privilege; end if;
  if p_action is distinct from 'set_popup' or jsonb_typeof(p_data->'paused') is distinct from 'boolean' then
    raise exception '팝업 설정을 확인해 주세요.' using errcode='22023'; end if;
  pause:=(p_data->>'paused')::boolean;
  update manee_broadcast.notices set popup_paused=pause where id=(p_data->>'id')::uuid and popup;
  if not found then raise exception '하단 팝업을 찾지 못했습니다.'; end if;
  return jsonb_build_object('popup_paused',pause);
end $$;
create function public.staging_hq_notice_controls(p_action text,p_data jsonb default '{}') returns jsonb
language sql security invoker set search_path='' as $$ select manee_broadcast.notice_controls(p_action,p_data) $$;
revoke all on function manee_broadcast.report_settings(jsonb),public.staging_notice_device_status(jsonb),
  manee_broadcast.owner_settings(text,integer,uuid),public.staging_owner_notice_settings(text,integer,uuid),
  manee_broadcast.notice_controls(text,jsonb),public.staging_hq_notice_controls(text,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function manee_broadcast.report_settings(jsonb),public.staging_notice_device_status(jsonb),
  manee_broadcast.owner_settings(text,integer,uuid),public.staging_owner_notice_settings(text,integer,uuid),
  manee_broadcast.notice_controls(text,jsonb),public.staging_hq_notice_controls(text,jsonb) to authenticated;
