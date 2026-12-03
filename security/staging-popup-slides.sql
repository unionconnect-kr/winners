-- Staging only. All access uses the existing live-member and HQ MFA checks.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('manee-hq-popups','manee-hq-popups',false,3145728,array['image/jpeg','image/png','image/webp']);

alter table manee_broadcast.notices add column destination jsonb;
create table manee_broadcast.popup_config (
  singleton boolean primary key default true check(singleton),
  revision bigint not null default 0, enabled boolean not null default false,
  slides jsonb not null default '[]' check(jsonb_typeof(slides)='array' and jsonb_array_length(slides)<=4),
  audience text not null default 'all' check(audience in ('all','selected')),
  recipients uuid[] not null default '{}', changed_at timestamptz not null default now()
);
insert into manee_broadcast.popup_config(singleton) values(true);
create table manee_broadcast.popup_receipts (
  user_id uuid primary key references public.profiles(user_id) on delete cascade,
  content_key text not null, dismissed_at timestamptz not null
);
alter table manee_broadcast.popup_config enable row level security;
alter table manee_broadcast.popup_receipts enable row level security;
revoke all on manee_broadcast.popup_config,manee_broadcast.popup_receipts from public,anon,authenticated,service_role;

create function manee_broadcast.destination(value jsonb,for_popup boolean) returns jsonb
language plpgsql set search_path='' as $$
declare route text:=value->>'type'; wanted_notice_id text:=nullif(btrim(value->>'id'),''); canonical text;
begin
  if jsonb_typeof(value) is distinct from 'object' or route is null or
    (route not in ('home','schedule','sales','operations','announcements','government','government_notice')
     and route<>case when for_popup then 'none' else 'message' end) or
    value - array['type','id'] <> '{}'::jsonb or ((route='government_notice') is distinct from (wanted_notice_id is not null)) then
    raise exception '연결할 앱 화면을 다시 선택해 주세요.' using errcode='22023';
  end if;
  if route='government_notice' then
    perform pg_advisory_xact_lock_shared(6912031221);
    select q.id into canonical from manee_bizinfo_stage.review_queue q
    where q.review_state='published' and (q.id=wanted_notice_id or wanted_notice_id=any(q.aliases)) order by (q.id=wanted_notice_id) desc limit 1;
    if canonical is null then raise exception '현재 게시 중인 정부지원 공고를 선택해 주세요.' using errcode='22023';end if;
    return jsonb_build_object('type',route,'id',canonical);
  end if;
  return jsonb_build_object('type',route);
end $$;

create function manee_broadcast.text_notice(action text, payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare dest jsonb; nid uuid; prior jsonb; args jsonb; result jsonb;
begin
  if not private.has_platform_role(array['admin','super_admin']) then raise insufficient_privilege;end if;
  if action is null or action not in ('publish','preview') or coalesce((payload->>'popup')::boolean,false)
    then raise exception '알림함 또는 휴대폰 푸시를 선택해 주세요.' using errcode='22023'; end if;
  dest:=manee_broadcast.destination(coalesce(payload->'destination','{"type":"message"}'),false);
  args:=(payload-'destination')||jsonb_build_object('related_id',dest->>'id','popup',false);
  if action='publish' then
    nid:=(payload->>'id')::uuid;
    if nid is null then raise exception '발송 번호가 필요합니다.';end if;
    perform pg_advisory_xact_lock(hashtextextended(nid::text,0));
    select coalesce(n.destination,case when n.related_id is not null then jsonb_build_object('type','government_notice','id',n.related_id) else '{"type":"message"}'::jsonb end)
      into prior from manee_broadcast.notices n where n.id=nid;
    if found and prior<>dest then raise exception '발송을 다시 확인해 주세요.';end if;
  end if;
  result:=manee_broadcast.hq(action,args);
  if action='publish' then update manee_broadcast.notices set destination=dest where id=nid and destination is null;end if;
  return result;
end $$;

create function manee_broadcast.popup_asset(file_path text,operation text) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare cfg manee_broadcast.popup_config%rowtype; uid uuid:=auth.uid(); used boolean;
begin
  if uid is null or file_path is null or file_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$' then return false; end if;
  if operation='upload' then
    return split_part(file_path,'/',1)=uid::text and private.has_platform_role(array['admin','super_admin']);
  end if;
  if operation='read' and private.has_platform_role(array['super_admin','admin','support','read_only']) then return true;end if;
  select * into strict cfg from manee_broadcast.popup_config;
  used:=cfg.slides @> jsonb_build_array(jsonb_build_object('path',file_path));
  if operation='remove' then return not used and private.has_platform_role(array['admin','super_admin']);end if;
  return operation='read' and cfg.enabled and used and (cfg.audience='all' or uid=any(cfg.recipients))
     and private.is_live_manee_session() and exists(select 1 from manee_broadcast.members where user_id=uid);
end $$;
create policy manee_popup_asset_read on storage.objects for select to authenticated
using(bucket_id='manee-hq-popups' and manee_broadcast.popup_asset(name,'read'));
create policy manee_popup_asset_upload on storage.objects for insert to authenticated
with check(bucket_id='manee-hq-popups' and manee_broadcast.popup_asset(name,'upload'));
create policy manee_popup_asset_remove on storage.objects for delete to authenticated
using(bucket_id='manee-hq-popups' and manee_broadcast.popup_asset(name,'remove'));

create function manee_broadcast.popup_admin(action text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  cfg manee_broadcast.popup_config%rowtype; items jsonb:='[]'; f jsonb; file_path text; descr text; dest jsonb;
  ids uuid[]; mode text:=p->>'audience'; live boolean; chosen jsonb;
begin
  if not private.has_platform_role(array['super_admin','admin','support','read_only']) then raise insufficient_privilege;end if;
  if action='save' then
    if not private.has_platform_role(array['admin','super_admin']) then raise insufficient_privilege;end if;
    if jsonb_typeof(p->'slides') is distinct from 'array' or jsonb_typeof(p->'enabled') is distinct from 'boolean' or
       jsonb_typeof(p->'ids') is distinct from 'array' or jsonb_typeof(p->'revision') is distinct from 'number' or
       mode is null or mode not in ('all','selected') then raise exception '팝업 설정을 확인해 주세요.' using errcode='22023';end if;
    live:=(p->>'enabled')::boolean;
    if jsonb_array_length(p->'slides')>4 or (live and jsonb_array_length(p->'slides')=0) then
      raise exception '게시할 이미지는 1장부터 4장까지 등록할 수 있습니다.' using errcode='22023';end if;
    select * into strict cfg from manee_broadcast.popup_config for update;
    select coalesce(array_agg(distinct x::uuid order by x::uuid),'{}'::uuid[]) into ids from jsonb_array_elements_text(p->'ids') t(x);
    -- A previously valid target or recipient can expire. Always allow stopping an unchanged live set.
    if cfg.enabled and not live and (mode,ids,p->'slides') is not distinct from (cfg.audience,cfg.recipients,cfg.slides) then
      if cfg.revision<>(p->>'revision')::bigint then raise exception '최신 설정을 다시 불러와 주세요.' using errcode='40001';end if;
      update manee_broadcast.popup_config set enabled=false,revision=revision+1,changed_at=now();
      return manee_broadcast.popup_admin('read','{}');
    end if;
    if (mode='selected')<>(cardinality(ids)>0) or exists(
      select 1 from unnest(ids) u(id) where not exists(select 1 from manee_broadcast.members m where m.user_id=u.id)
    ) then raise exception '팝업을 볼 수 있는 회원을 다시 선택해 주세요.' using errcode='22023';end if;
    for f in select value from jsonb_array_elements(p->'slides') loop
      file_path:=f->>'path';descr:=btrim(f->>'alt');dest:=manee_broadcast.destination(f->'destination',true);
      if file_path is null or file_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$' or descr is null or length(descr) not between 1 and 120
       or items @> jsonb_build_array(jsonb_build_object('path',file_path)) or
       (split_part(file_path,'/',1)<>auth.uid()::text and not cfg.slides @> jsonb_build_array(jsonb_build_object('path',file_path))) then
        raise exception '이미지 또는 이미지 설명을 확인해 주세요.' using errcode='22023';end if;
      perform 1 from storage.objects o where o.bucket_id='manee-hq-popups' and o.name=file_path
        and (o.metadata->>'size')::bigint between 1 and 3145728 and o.metadata->>'mimetype'=case split_part(file_path,'.',2)
        when 'jpg' then 'image/jpeg' when 'png' then 'image/png' else 'image/webp' end for share;
      if not found then raise exception '이미지 업로드를 완료한 뒤 다시 저장해 주세요.' using errcode='22023';end if;
      items:=items||jsonb_build_array(jsonb_build_object('path',file_path,'alt',descr,'destination',dest));
    end loop;
    if (cfg.enabled,cfg.audience,cfg.recipients,cfg.slides) is distinct from (live,mode,ids,items) then
      if cfg.revision<>(p->>'revision')::bigint then raise exception '다른 관리자가 팝업을 변경했습니다. 최신 설정을 다시 불러와 주세요.' using errcode='40001';end if;
      update manee_broadcast.popup_config set revision=revision+1,enabled=live,audience=mode,recipients=ids,slides=items,changed_at=now() returning * into cfg;
    end if;
  elsif action='read' then select * into strict cfg from manee_broadcast.popup_config;
  else raise exception '지원하지 않는 팝업 작업입니다.' using errcode='22023';end if;
  select coalesce(jsonb_agg(jsonb_build_object('user_id',a.user_id,'name',coalesce(nullif(a.display_name,''),a.username),'username',a.username)
    order by a.username,a.user_id),'[]') into chosen from private.hq_accounts a where a.user_id=any(cfg.recipients);
  return jsonb_build_object('revision',cfg.revision,'enabled',cfg.enabled,'slides',cfg.slides,'audience',cfg.audience,'members',chosen,'changed_at',cfg.changed_at);
end $$;

create function manee_broadcast.app_content(action text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; cfg manee_broadcast.popup_config%rowtype; uid uuid:=auth.uid(); k text; carousel jsonb; dest jsonb;
begin
  if uid is null or not private.is_live_manee_session() or not exists(select 1 from manee_broadcast.members where user_id=uid) then raise insufficient_privilege;end if;
  if action='open' then
    result:=manee_broadcast.member('open',p);
    select n.destination into dest from manee_broadcast.notices n where n.id=(result->>'id')::uuid;
    -- Older posts keep their explicit "view linked notice" button and text detail.
    return result||jsonb_build_object('destination',dest);
  end if;
  if action is null or action not in ('feed','dismiss_carousel') then raise exception '지원하지 않는 공지 작업입니다.';end if;
  select * into cfg from manee_broadcast.popup_config where enabled and (audience='all' or uid=any(recipients));
  if found and jsonb_array_length(cfg.slides)>0 then
    k:=md5(cfg.slides::text);
    if action='dismiss_carousel' then
      if p->>'key'=k then
        insert into manee_broadcast.popup_receipts(user_id,content_key,dismissed_at) values(uid,k,now())
        on conflict(user_id) do update set content_key=excluded.content_key,dismissed_at=excluded.dismissed_at;
      end if;
    elsif not exists(select 1 from manee_broadcast.popup_receipts r where r.user_id=uid and r.content_key=k) then
      carousel:=jsonb_build_object('key',k,'slides',cfg.slides);
    end if;
  end if;
  if action='dismiss_carousel' then return 'true'::jsonb;end if;
  result:=manee_broadcast.member('feed',p);
  return result||jsonb_build_object('carousel',carousel);
end $$;

create function public.staging_hq_text_notice(p_action text,p_data jsonb default '{}') returns jsonb
language sql security invoker set search_path='' as $$select manee_broadcast.text_notice(p_action,p_data)$$;
create function public.staging_hq_image_popups(p_action text,p_data jsonb default '{}') returns jsonb
language sql security invoker set search_path='' as $$select manee_broadcast.popup_admin(p_action,p_data)$$;
create function public.staging_member_notice_content(p_action text,p_data jsonb default '{}') returns jsonb
language sql security invoker set search_path='' as $$select manee_broadcast.app_content(p_action,p_data)$$;
revoke all on function manee_broadcast.destination(jsonb,boolean),manee_broadcast.text_notice(text,jsonb),manee_broadcast.popup_admin(text,jsonb),
  manee_broadcast.popup_asset(text,text),manee_broadcast.app_content(text,jsonb),public.staging_hq_text_notice(text,jsonb),
  public.staging_hq_image_popups(text,jsonb),public.staging_member_notice_content(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function manee_broadcast.text_notice(text,jsonb),manee_broadcast.popup_admin(text,jsonb),manee_broadcast.popup_asset(text,text),
  manee_broadcast.app_content(text,jsonb),public.staging_hq_text_notice(text,jsonb),public.staging_hq_image_popups(text,jsonb),
  public.staging_member_notice_content(text,jsonb) to authenticated;
