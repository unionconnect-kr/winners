-- Every row below belongs to a synthetic member inside this rolled-back transaction.
begin;
create temporary table results(label text primary key) on commit drop;
do $test$
declare
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); admin_id uuid:=gen_random_uuid(); reader uuid:=gen_random_uuid();
  sa uuid:=gen_random_uuid(); sb uuid:=gen_random_uuid(); sa2 uuid:=gen_random_uuid(); sh uuid:=gen_random_uuid(); sr uuid:=gen_random_uuid();
  shop uuid:=gen_random_uuid(); nid uuid:=gen_random_uuid(); r jsonb; devices jsonb; sample jsonb; retired uuid:=gen_random_uuid();
begin
  insert into auth.users(id) select unnest(array[a,b,admin_id,reader]);
  insert into public.profiles(user_id,username) select v,'qa'||left(replace(v::text,'-',''),15) from unnest(array[a,b,admin_id,reader]) x(v);
  insert into public.stores(id,name,staff_join_code) values(shop,'테스트 매장',left(shop::text,8));
  insert into public.store_memberships(user_id,store_id,role,status) values(a,shop,'owner','active'),(b,shop,'owner','active');
  insert into public.platform_admins(user_id,role,status) values(admin_id,'admin','active'),(reader,'read_only','active');
  insert into auth.sessions(id,user_id) values(sa,a),(sa2,a),(sb,b),(sh,admin_id),(sr,reader),(retired,a);
  update auth.sessions set not_after=now()-interval '1 minute' where id=retired;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'session_id',sa,'role','authenticated','aal','aal1')::text,true);
  sample:=jsonb_build_object('expected_user',a,'platform','android','permission','granted');
  perform public.staging_notice_device_status(sample||'{"business_choice":true,"hq_choice":true}');
  perform public.staging_notice_device_status(sample||'{"permission":"denied"}');
  begin perform public.staging_notice_device_status(sample||jsonb_build_object('expected_user',b));raise exception 'accepted different account';exception when insufficient_privilege then null;end;
  begin perform public.staging_owner_notice_settings('',0,a);raise exception 'member saw HQ';exception when insufficient_privilege then null;end;
  begin perform public.staging_notice_device_status(sample||'{"hq_choice":"false"}');raise exception 'invalid input';exception when invalid_parameter_value then null;end;
  insert into results values('live session, matching account, typed input and HQ read restriction');
  perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'session_id',sa2,'role','authenticated','aal','aal1')::text,true);
  perform public.staging_notice_device_status(jsonb_build_object('platform','ios','permission','prompt','hq_choice',false));
  perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'session_id',retired,'role','authenticated','aal','aal1')::text,true);
  begin perform public.staging_notice_device_status(sample);raise exception 'expired session was accepted';exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',reader,'session_id',sr,'role','authenticated','aal','aal2')::text,true);
  r:=public.staging_owner_notice_settings('',0,a);
  if (r->>'total')::integer<>1 or jsonb_array_length(r->'items')<>1 then raise exception 'owner result count';end if;
  devices:=r->'items'->0->'devices';
  if jsonb_array_length(devices)<>2 or not(devices @> '[{"platform":"android","permission":"denied","business_choice":true,"hq_choice":true,"business_registered":false,"hq_registered":false}]')
    or not(devices @> '[{"platform":"ios","permission":"prompt","hq_choice":false,"business_choice":null}]')
    or devices::text ~ 'session_id|token|user_id' then raise exception 'device state or data minimisation';end if;
  if public.staging_owner_notice_settings('',0,b)->'items'->0->'devices'<>'[]'::jsonb then raise exception 'old app should be unknown';end if;
  if public.staging_owner_notice_settings('no-such-'||a,0,null)->>'total'<>'0' then raise exception 'owner search';end if;
  begin perform public.staging_hq_notice_controls('set_popup',jsonb_build_object('id',nid,'paused',true));raise exception 'reader write';exception when insufficient_privilege then null;end;
  insert into results values('multiple devices, OS status, preserved independent preferences, unknown legacy, no private identifiers, read-only HQ');
  perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'session_id',sh,'role','authenticated','aal','aal2')::text,true);
  r:=public.staging_hq_member_notices('publish',jsonb_build_object('id',nid,'title','검증용','body','검증용','audience','selected','ids',jsonb_build_array(a),'popup',true,'inbox',true,'push',false));
  if (r->>'members')::integer<>1 or (r->>'devices')::integer<>0 then raise exception 'isolated recipient';end if;
  perform public.staging_hq_notice_controls('set_popup',jsonb_build_object('id',nid,'paused',true));
  if not(public.staging_hq_notice_controls('recent') @> jsonb_build_array(jsonb_build_object('id',nid,'popup_paused',true))) then raise exception 'status';end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'session_id',sa,'role','authenticated','aal','aal1')::text,true);
  r:=public.staging_member_notices('feed');if r->'popup'<>'null' or not(r->'items' @> jsonb_build_array(jsonb_build_object('id',nid))) then raise exception 'suppressed popup or missing inbox';end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'session_id',sh,'role','authenticated','aal','aal2')::text,true);
  perform public.staging_hq_notice_controls('set_popup',jsonb_build_object('id',nid,'paused',false));
  perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'session_id',sa,'role','authenticated','aal','aal1')::text,true);
  if public.staging_member_notices('feed')->'popup'->>'id' is distinct from nid::text then raise exception 'resume';end if;
  perform public.staging_member_notices('dismiss',jsonb_build_object('id',nid));
  if public.staging_member_notices('feed')->'popup'<>'null' then raise exception 'dismiss';end if;
  insert into results values('selected audience popup pause and resume, inbox preserved, dismissal persists');
end $test$;
select array_agg(label order by label) as passed from results;
rollback;
