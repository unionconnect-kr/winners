-- Run in one transaction, then roll it back. Includes only synthetic notices and identities.
set constraints manee_bizinfo_stage.support_favorites_user_id_fkey deferred;
insert into manee_bizinfo_stage.notices(id,title,agency,category,posted,visible)
select 'PBLN_'||(9877810000000+i), 'QA정부지원회귀 '||i,'QA테스트기관',case when i%2=0 then '지원사업' else '정책자금·대출' end,
       to_char(date '2098-01-01'+i,'YYYY-MM-DD'),true from generate_series(1,24) i;
insert into manee_bizinfo_stage.review_events(event_no,notice_id,content_version,state,action,reviewer,publication) overriding system value
select -i,n.id,n.content_version,'published','publish','017e0000-b73a-4d99-bd14-c4b45e000001',
       case when i=23 then jsonb_build_object('title','QA정부지원회귀 편집 반영') else '{}'::jsonb end
from generate_series(1,23) i join manee_bizinfo_stage.notice_versions n on n.id='PBLN_'||(9877810000000+i);
do $$
declare
  a constant text:='017e0000-b73a-4d99-bd14-c4b45e000001';
  b constant text:='017e0000-b73a-4d99-bd14-c4b45e000002';
  notice constant text:='PBLN_9877810000023';
  outp jsonb;
begin
  if has_function_privilege('anon','public.staging_support_board(text,jsonb)','EXECUTE') then raise exception 'anonymous access'; end if;
  perform set_config('request.jwt.claim.sub',a,true);
  outp:=public.staging_support_board('home');
  assert jsonb_array_length(outp->'items')=3 and outp#>>'{items,0,id}'=notice;
  outp:=public.staging_support_board('list','{"query":"QA정부지원회귀","page":2}');
  assert (outp->>'total')::int=23 and (outp->>'pages')::int=3 and jsonb_array_length(outp->'items')=10;
  assert not (outp#>'{items,0}' ? 'body') and outp#>>'{items,0,id}'='PBLN_9877810000013';
  outp:=public.staging_support_board('list','{"query":"QA테스트기관","page":99}');
  assert (outp->>'page')::int=3 and jsonb_array_length(outp->'items')=3;
  outp:=public.staging_support_board('list','{"query":"QA테스트기관","category":"지원사업"}');
  assert (outp->>'total')::int=11;
  assert public.staging_support_board('detail',jsonb_build_object('id',notice))#>>'{item,title}'='QA정부지원회귀 편집 반영';
  assert public.staging_support_board('detail','{"id":"PBLN_9877810000024"}')->'item'='null'::jsonb;
  perform public.staging_support_board('favorite',jsonb_build_object('id',notice,'saved',true));
  perform public.staging_support_board('favorite',jsonb_build_object('id',notice,'saved',true));
  assert public.staging_support_board('list','{"favorites":true}')->>'total'='1';
  perform set_config('request.jwt.claim.sub',b,true);
  assert public.staging_support_board('list','{"favorites":true}')->>'total'='0';
  assert public.staging_support_board('detail',jsonb_build_object('id',notice))#>>'{item,favorite}'='false';
  perform set_config('request.jwt.claim.sub',a,true);
  perform public.staging_support_board('favorite',jsonb_build_object('id',notice,'saved',false));
  assert public.staging_support_board('list','{"favorites":true}')->>'total'='0';
end $$;
