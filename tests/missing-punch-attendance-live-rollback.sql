-- Run as a single transaction in staging. All accounts and shifts are fixtures.
begin;
set local statement_timeout='30s';

do $test$
declare
  work_day date := (date_trunc('month',now() at time zone 'Asia/Seoul') - interval '1 month' + interval '4 days')::date;
  shop uuid := gen_random_uuid(); other_shop uuid := gen_random_uuid();
  manager_user uuid := gen_random_uuid(); manager_session uuid := gen_random_uuid();
  staff_user uuid := gen_random_uuid(); staff_session uuid := gen_random_uuid();
  open_user uuid := gen_random_uuid(); done_user uuid := gen_random_uuid();
  manager uuid := gen_random_uuid(); missing uuid := gen_random_uuid(); unlinked uuid := gen_random_uuid();
  punched_in uuid := gen_random_uuid(); punched_out uuid := gen_random_uuid();
  retired uuid := gen_random_uuid(); future_hire uuid := gen_random_uuid(); foreign_crew uuid := gen_random_uuid();
  direct_with_punch uuid := gen_random_uuid();
  entry uuid := gen_random_uuid(); actual uuid := gen_random_uuid();
  manager_claims text;
  roster jsonb; saved jsonb; previous jsonb; seen integer;
begin
  insert into auth.users(id) values (manager_user),(staff_user),(open_user),(done_user);
  insert into public.profiles(user_id, username)
    select id,'q'||replace(id::text,'-','') from unnest(array[manager_user,staff_user,open_user,done_user]) ids(id);
  insert into auth.sessions(id,user_id) values (manager_session,manager_user),(staff_session,staff_user);
  insert into public.stores(id,name,staff_join_code,business_day_cutoff_hour)
    values (shop,'QA missing punches',substr(replace(shop::text,'-',''),1,8),6),
           (other_shop,'QA other store',substr(replace(other_shop::text,'-',''),1,8),6);
  -- Model an entitled legacy store; only these newly inserted fixture IDs are touched.
  delete from private.store_billing_enforcement where store_id in (shop,other_shop);

  insert into public.crew(id,store_id,name,is_manager,hire_date,resign_date) values
    (manager,shop,'manager',true,null,null), (missing,shop,'linked-no-punch',false,null,null),
    (unlinked,shop,'direct',false,null,null), (punched_in,shop,'open',false,null,null),
    (punched_out,shop,'completed',false,null,null), (retired,shop,'retired',false,null,work_day-1),
    (future_hire,shop,'future',false,work_day+1,null), (foreign_crew,other_shop,'direct',false,null,null),
    (direct_with_punch,shop,'linked-no-punch',false,null,null);
  insert into public.store_memberships(user_id,store_id,role,crew_id) values
    (manager_user,shop,'manager',manager),(staff_user,shop,'staff',missing),
    (open_user,shop,'staff',punched_in),(done_user,shop,'staff',punched_out);
  insert into private.manee_manager_permissions(crew_id,store_id,enabled,permissions)
    values (manager,shop,true,'{"salesWrite":true}');
  insert into public.attendance(store_id,crew_id,date,check_in,check_out) values
    (shop,punched_in,work_day,'16:00',null),(shop,punched_out,work_day,'09:00','13:00'),
    (shop,direct_with_punch,work_day,'09:06','15:05');
  insert into public.monthly_report_closings(store_id,month_key,request_id,revision,snapshot)
    values(shop,to_char(work_day-40,'YYYY-MM'),gen_random_uuid(),1,'{}');

  manager_claims:=jsonb_build_object('sub',manager_user,'role','authenticated','session_id',manager_session)::text;
  perform set_config('request.jwt.claims',manager_claims,true);
  execute 'set local role authenticated';
  roster:=public.manee_report_manual_work(shop,work_day);
  if jsonb_array_length(roster)<>3 or not roster @> jsonb_build_array(jsonb_build_object('id',missing,'shifts','[]'::jsonb))
    or not roster @> jsonb_build_array(jsonb_build_object('id',unlinked))
    or not roster @> jsonb_build_array(jsonb_build_object('id',manager)) then
    raise exception 'roster should show exactly linked missing, direct and manager';
  end if;

  if not exists (
    select 1 from jsonb_array_elements(roster) p where p->>'id'=missing::text
      and p->>'name' like 'linked-no-punch (% 등록 · 같은 이름에 근무 기록 있음)'
  ) or not roster @> jsonb_build_array(jsonb_build_object('id',unlinked,'name','direct')) then
    raise exception 'same-store names need distinct, scoped display labels';
  end if;
  begin
    perform public.manee_report_manual_work(shop,work_day,direct_with_punch,gen_random_uuid(),'18:00','21:00',0,null);
    raise exception 'an unlinked employee with an existing punch accepted a new manual shift';
  exception when invalid_parameter_value then null; end;
  saved:=public.manee_report_manual_work(shop,work_day,missing,entry,'17:00','22:00',30,null);
  if (saved->>'report_manual')::boolean is distinct from true
     or (saved->>'confirmed')::boolean is distinct from true or (saved->>'break_minutes')::int is distinct from 30
     or (saved->>'pay_confirmed_by')::uuid is distinct from manager_user
     or (saved->>'pay_check_in')::time is distinct from time '17:00'
     or (saved->>'pay_check_out')::time is distinct from time '22:00' then
    raise exception 'manual attendance/pay audit mismatch';
  end if;
  perform public.manee_report_manual_work(shop,work_day,missing,entry,'17:00','22:00',30,null);
  roster:=public.manee_report_manual_work(shop,work_day);
  select jsonb_array_length(p->'shifts') into seen from jsonb_array_elements(roster) p where p->>'id'=missing::text;
  if seen is distinct from 1 then raise exception 'retry should leave a single editable shift'; end if;
  saved:=public.manee_report_manual_work(shop,work_day,missing,entry,'18:00','22:00',30,(saved->>'pay_confirmed_at')::timestamptz);
  if (saved->>'pay_check_in')::time is distinct from time '18:00' then raise exception 'edit failed'; end if;
  begin
    perform public.manee_report_manual_work(shop,work_day,missing,entry,'19:00','22:00',0,'2001-01-01'::timestamptz);
    raise exception 'stale edit accepted';
  exception when serialization_failure then null; end;
  begin
    perform public.manee_report_manual_work(shop,work_day,missing,gen_random_uuid(),'21:30','23:00',0,null);
    raise exception 'overlapping manual shift accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.manee_report_manual_work(shop,work_day,punched_in,gen_random_uuid(),'09:00','10:00',0,null);
    raise exception 'existing open punch accepted a new manual shift';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.manee_report_manual_work(shop,work_day,punched_out,gen_random_uuid(),'16:00','18:00',0,null);
    raise exception 'existing completed punch accepted a new manual shift';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.manee_report_manual_work(shop,work_day,foreign_crew,gen_random_uuid(),'17:00','20:00',0,null);
    raise exception 'foreign employee accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.manee_report_manual_work(shop,work_day,retired,gen_random_uuid(),'17:00','20:00',0,null);
    raise exception 'retired employee accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.manee_report_manual_work(shop,work_day-40,missing,gen_random_uuid(),'17:00','20:00',0,null);
    raise exception 'closed month accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.manee_report_manual_work(shop,work_day,missing,gen_random_uuid(),'12:15','14:00',0,null);
    raise exception 'quarter-hour input accepted';
  exception when invalid_parameter_value then null; end;

  perform public.manee_report_manual_work(shop,work_day,unlinked,gen_random_uuid(),'23:30','02:00',0,null);
  begin
    perform public.manee_report_manual_work(shop,work_day,unlinked,gen_random_uuid(),'01:30','03:00',0,null);
    raise exception 'overlap after midnight on the same business day';
  exception when invalid_parameter_value then null; end;
  perform public.manee_report_manual_work(shop,work_day,unlinked,gen_random_uuid(),'02:00','03:00',0,null);

  -- A later actual punch stays available. Only overlapping pay confirmation is refused.
  execute 'reset role';
  insert into public.attendance(id,store_id,crew_id,date,check_in,check_out)
    values(actual,shop,missing,work_day,'20:00','23:00');
  execute 'set local role authenticated';
  select p - array['id','name','date','crew_id'] into previous
    from jsonb_array_elements(public.manee_manager_work(shop,work_day)) p where p->>'id'=actual::text;
  if previous is null then raise exception 'actual record missing'; end if;
  roster:=public.manee_report_manual_work(shop,work_day);
  if not roster @> jsonb_build_array(jsonb_build_object('id',missing,'shifts',jsonb_build_array(jsonb_build_object('id',entry)))) then
    raise exception 'existing saved manual record disappeared after a real punch';
  end if;
  begin
    perform public.manee_report_manual_work(shop,work_day,missing,gen_random_uuid(),'06:00','08:00',0,null);
    raise exception 'new attendance accepted after the real punch';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.manee_manager_work(shop,work_day,'confirm',actual,'20:00','23:00',previous);
    raise exception 'manual and actual hours double-counted';
  exception when invalid_parameter_value then null; end;
  perform public.manee_manager_work(shop,work_day,'confirm',actual,'22:00','23:00',previous);

  perform set_config('request.jwt.claims',jsonb_build_object('sub',staff_user,'role','authenticated','session_id',staff_session)::text,true);
  begin
    perform public.manee_report_manual_work(shop,work_day);
    raise exception 'regular staff listed co-workers';
  exception when insufficient_privilege then null; end;
  begin
    perform public.manee_report_manual_work(shop,work_day,missing,gen_random_uuid(),'12:00','14:00',0,null);
    raise exception 'regular staff wrote a shift';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',manager_claims,true);
  begin
    perform public.manee_report_manual_work(other_shop,work_day);
    raise exception 'manager read another store';
  exception when insufficient_privilege then null; end;
  execute 'reset role';
  if (select count(*) from public.attendance where store_id=shop and crew_id=missing and report_manual)<>1 then
    raise exception 'persisted manual shift count mismatch';
  end if;
end
$test$;

select 'PASS' as result;
rollback;