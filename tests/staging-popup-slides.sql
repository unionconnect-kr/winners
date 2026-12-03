-- Only generated test members receive these messages. All rows and configuration changes roll back.
begin;
create temporary table checks(label text) on commit drop;
do $verify$
declare
 a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();editor uuid:=gen_random_uuid();reader uuid:=gen_random_uuid();
 sa uuid:=gen_random_uuid();sb uuid:=gen_random_uuid();se uuid:=gen_random_uuid();sr uuid:=gen_random_uuid();
 uid uuid; nid uuid:=gen_random_uuid();legacy uuid:=gen_random_uuid();loc text;one text;gov text; key1 text;
 ja text;jb text;je text;jr text;slides jsonb:='[]';p jsonb;r jsonb;draft jsonb;msg jsonb;rev bigint;bad jsonb;
begin
 insert into auth.users(id) select unnest(array[a,b,editor,reader]);
 insert into public.profiles(user_id,username) select v,'qa'||left(replace(v::text,'-',''),20) from unnest(array[a,b,editor,reader]) q(v);
 insert into public.platform_admins(user_id,role,status) values(editor,'admin','active'),(reader,'read_only','active');
 insert into auth.sessions(id,user_id) values(sa,a),(sb,b),(se,editor),(sr,reader);
 ja:=jsonb_build_object('sub',a,'session_id',sa,'role','authenticated','aal','aal1')::text;
 jb:=jsonb_build_object('sub',b,'session_id',sb,'role','authenticated','aal','aal1')::text;
 je:=jsonb_build_object('sub',editor,'session_id',se,'role','authenticated','aal','aal2')::text;
 jr:=jsonb_build_object('sub',reader,'session_id',sr,'role','authenticated','aal','aal2')::text;
 select id into gov from manee_bizinfo_stage.review_queue where review_state='published' order by id limit 1;
 if gov is null then raise exception 'Published government notice fixture required';end if;
 perform set_config('request.jwt.claims',je,true);
 r:=public.staging_hq_image_popups('read');rev:=(r->>'revision')::bigint;
 for idx in 1..4 loop
  loc:=editor::text||'/'||gen_random_uuid()::text||'.png';if idx=1 then one:=loc;end if;
  if not manee_broadcast.popup_asset(loc,'upload') or manee_broadcast.popup_asset(replace(loc,editor::text,a::text),'upload') then raise exception 'upload scope';end if;
  insert into storage.objects(bucket_id,name,metadata) values('manee-hq-popups',loc,'{"size":432,"mimetype":"image/png"}');
  slides:=slides||jsonb_build_array(jsonb_build_object('path',loc,'alt','테스트 이미지 '||idx,'destination',case idx
    when 1 then jsonb_build_object('type','government_notice','id',gov) when 2 then '{"type":"home"}'::jsonb
    when 3 then '{"type":"sales"}'::jsonb else '{"type":"none"}'::jsonb end));
 end loop;
 p:=jsonb_build_object('enabled',true,'revision',rev,'slides',slides,'audience','selected','ids',jsonb_build_array(a));
 foreach bad in array array[ p||'{"slides":[]}',p||jsonb_build_object('slides',slides||slides),p||jsonb_build_object('slides',jsonb_build_array(slides->0,slides->0)),
  jsonb_set(p,'{slides,0,path}',to_jsonb(editor::text||'/'||gen_random_uuid()::text||'.png')),
  jsonb_set(p,'{slides,0,destination}','{"type":"external_url"}'),
  jsonb_set(p,'{slides,0,destination}','{"type":"government_notice","id":"qa-missing"}')] loop
  begin perform public.staging_hq_image_popups('save',bad);raise exception 'accepted invalid slides';exception when invalid_parameter_value then null;end;
 end loop;
 draft:=p||jsonb_build_object('slides',jsonb_build_array(slides->0),'enabled',false);
 r:=public.staging_hq_image_popups('save',draft);
 if jsonb_array_length(r->'slides')<>1 then raise exception 'one slide';end if;
 perform set_config('request.jwt.claims',ja,true);
 if manee_broadcast.popup_asset(one,'read') or manee_broadcast.popup_asset(one,'upload') then raise exception 'unpublished asset';end if;
 perform set_config('request.jwt.claims',je,true);
 p:=p||jsonb_build_object('revision',(r->>'revision')::bigint);
 r:=public.staging_hq_image_popups('save',p);
 if r->'slides'<>slides or r->'members'->0->>'user_id'<>a::text or manee_broadcast.popup_asset(one,'remove') then raise exception 'order, target or deletion';end if;
 if public.staging_hq_image_popups('save',p)->>'revision'<>r->>'revision' then raise exception 'not idempotent';end if;
 begin perform public.staging_hq_image_popups('save',jsonb_set(p,'{slides,0,alt}','"stale"'));raise exception 'lost update';exception when serialization_failure then null;end;
 insert into checks values('private files, one and four slides, file and destination validation, repeat save and conflict');
 perform set_config('request.jwt.claims',jr,true);
 if jsonb_array_length(public.staging_hq_image_popups('read')->'slides')<>4 then raise exception 'reader';end if;
 begin perform public.staging_hq_image_popups('save',p);raise exception 'reader wrote';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',jb,true);
 if manee_broadcast.popup_asset(one,'read') or public.staging_member_notice_content('feed')->'carousel'<>'null'::jsonb then raise exception 'wrong audience';end if;
 begin perform public.staging_hq_image_popups('read');raise exception 'member accessed admin';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',ja,true);
 r:=public.staging_member_notice_content('feed')->'carousel';key1:=r->>'key';
 if key1 is null or r->'slides'<>slides or not manee_broadcast.popup_asset(one,'read') or r ? 'ids' then raise exception 'selected audience';end if;
 perform public.staging_member_notice_content('dismiss_carousel',jsonb_build_object('key',key1));
 if public.staging_member_notice_content('feed')->'carousel'<>'null'::jsonb then raise exception 'dismissal';end if;
 perform set_config('request.jwt.claims',je,true);
 rev:=(public.staging_hq_image_popups('read')->>'revision')::bigint;
 r:=public.staging_hq_image_popups('save',p||jsonb_build_object('revision',rev,'enabled',false));
 perform set_config('request.jwt.claims',ja,true);
 if manee_broadcast.popup_asset(one,'read') then raise exception 'stopped access';end if;
 perform set_config('request.jwt.claims',je,true);
 r:=public.staging_hq_image_popups('save',p||jsonb_build_object('revision',(r->>'revision')::bigint));
 perform set_config('request.jwt.claims',ja,true);
 if public.staging_member_notice_content('feed')->'carousel'<>'null'::jsonb then raise exception 'dismissed set reappeared';end if;
 perform set_config('request.jwt.claims',je,true);
 r:=public.staging_hq_image_popups('save',jsonb_set(p,'{slides,0,alt}','"새 이미지 설명"')||jsonb_build_object('revision',(r->>'revision')::bigint));
 perform set_config('request.jwt.claims',ja,true);
 if nullif(public.staging_member_notice_content('feed')->'carousel'->>'key',key1) is null then raise exception 'new version hidden';end if;
 insert into checks values('per-member access and dismissal, pause/resume, changed set reappears, read-only HQ');
 perform set_config('request.jwt.claims',je,true);
 msg:=jsonb_build_object('id',nid,'title','검증 알림','body','모의 수신자 전용','audience','selected','ids',jsonb_build_array(a),'push',true,'inbox',true,'destination',jsonb_build_object('type','government_notice','id',gov));
 if public.staging_hq_text_notice('preview',msg)->>'members'<>'1' then raise exception 'text preview';end if;
 r:=public.staging_hq_text_notice('publish',msg);
 if r->>'devices'<>'0' or r->>'members'<>'1' then raise exception 'isolated publish';end if;
 if public.staging_hq_text_notice('publish',msg)->>'id'<>nid::text then raise exception 'retry';end if;
 begin perform public.staging_hq_text_notice('publish',msg||'{"destination":{"type":"home"}}');raise exception 'changed reused notification';exception when raise_exception then if sqlerrm='changed reused notification' then raise;end if;end;
 foreach loc in array array['home','schedule','sales','operations','announcements','government','message'] loop
  perform public.staging_hq_text_notice('preview',msg||jsonb_build_object('destination',jsonb_build_object('type',loc)));
 end loop;
 begin perform public.staging_hq_text_notice('preview',msg||'{"popup":true}');raise exception 'text popup';exception when invalid_parameter_value then null;end;
 perform public.staging_hq_member_notices('publish', (msg-'destination')||jsonb_build_object('id',legacy,'push',false,'related_id',gov));
 perform set_config('request.jwt.claims',jb,true);
 begin perform public.staging_member_notice_content('open',jsonb_build_object('id',nid));raise exception 'cross-recipient open';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',ja,true);
 if public.staging_member_notice_content('open',jsonb_build_object('id',nid))->'destination'<>msg->'destination' then raise exception 'text route';end if;
 r:=public.staging_member_notice_content('open',jsonb_build_object('id',legacy));
 if r->'destination'<>'null'::jsonb or r->>'related_id'<>gov then raise exception 'legacy link';end if;
 insert into checks values('text preview and retry, seven general routes, published government detail, recipient-only open and legacy read');
end $verify$;
select array_agg(label order by label) as passed from checks;
rollback;
