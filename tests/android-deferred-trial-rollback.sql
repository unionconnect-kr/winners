-- Staging only. All identities, memberships and sample receipts are rolled back.
begin;
set local plpgsql.check_asserts=on;
do $test$
declare
 u uuid:=gen_random_uuid(); again uuid:=gen_random_uuid(); legacy uuid:=gen_random_uuid();
 sid uuid:=gen_random_uuid(); legacy_sid uuid:=gen_random_uuid();
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
 phone text:='+821000'||lpad((random()*999999)::int::text,6,'0'); product text; receipt text;
 start_time timestamptz; observed jsonb; res jsonb;
begin
 if exists(select 1 from private.manee_sms_bindings where phone_e164=phone)
 or exists(select 1 from private.owner_trial_used_phones where fingerprint=private.manee_trial_phone_key(phone)) then
  raise exception 'Synthetic test number already used'; end if;
 insert into auth.users(id,raw_app_meta_data) values(u,'{"manee_signup_billing":"android_deferred_60"}'),(legacy,'{}'),(again,'{"manee_signup_billing":"android_deferred_60"}');
 insert into auth.sessions(id,user_id) values(sid,u),(legacy_sid,legacy);
 insert into public.profiles(user_id,username,status) select id,'qa'||left(replace(id::text,'-',''),20),'active' from unnest(array[u,again,legacy]) id;
 insert into public.stores(id,name,staff_join_code) select id,'체험 QA '||left(id::text,8),upper(left(replace(id::text,'-',''),8)) from unnest(array[a,b,c]) id;
 insert into public.store_memberships(user_id,store_id,role,status) values(u,a,'owner','active'),(legacy,c,'owner','active');
 assert not exists(select 1 from private.android_owner_trials where user_id in (u,legacy,again));
 insert into private.manee_sms_bindings(user_id,phone_e164) values(u,phone);
 select starts_at into strict start_time from private.android_owner_trials where user_id=u and ends_at-starts_at=interval '1440 hours';
 perform private.manee_enroll_android_owner_trial(u);
 assert (select starts_at=start_time from private.android_owner_trials where user_id=u);
 insert into public.store_memberships(user_id,store_id,role,status) values(u,b,'owner','active');
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',u,'session_id',sid)::text,true);
 observed:=public.manee_android_trial_access(a);
 assert observed->>'canWrite'='true' and observed->>'enforced'='true' and observed#>>'{androidTrial,active}'='true';
 assert public.manee_android_trial_access(b)#>>'{androidTrial,startsAt}'=observed#>>'{androidTrial,startsAt}';
 assert public.manee_android_regular_checkout(a,'manee.store1.monthly',gen_random_uuid())->>'status'='active';
 assert public.manee_android_billing_checkout_claim(a,'manee.store1.monthly',gen_random_uuid())->>'status'='active';
 update private.android_owner_trials set starts_at=now()-interval '1440 hours',ends_at=now() where user_id=u;
 assert public.manee_android_trial_access(a)->>'canWrite'='false' and public.manee_android_trial_access(b)->>'canWrite'='false';
 begin perform public.manee_android_billing_checkout_claim(a,'manee.store1.monthly',gen_random_uuid());raise exception 'Expected deferred checkout';exception when sqlstate 'P4402' then null; end;
 product:=private.manee_android_billing_product(a);
 res:=public.manee_android_regular_checkout(a,product,gen_random_uuid());
 assert res->>'status'='claimed';
 assert public.manee_android_regular_checkout(b,product,gen_random_uuid())->>'status'='in_progress';
 receipt:='test-deferred-'||gen_random_uuid()::text;
 insert into private.android_billing_purchases(purchase_token,user_id,store_id,environment,state,expires_at,checked_at,product_id)
 values(receipt,u,a,'Production','SUBSCRIPTION_STATE_ACTIVE',now()+interval '1 month',now(),product);
 assert public.manee_android_trial_access(a)->>'canWrite'='true' and public.manee_android_trial_access(b)->>'canWrite'='true';
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',legacy,'session_id',legacy_sid)::text,true);
 observed:=public.manee_android_trial_access(c);
 assert jsonb_typeof(observed->'androidTrial')='null' and observed->>'canWrite'=public.manee_store_billing_access(c)->>'canWrite';
 product:=private.manee_android_billing_product(c);
 assert public.manee_android_billing_checkout_claim(c,product,gen_random_uuid())->>'status'='claimed';
 begin perform public.manee_android_trial_access(a);raise exception 'Wrong store';exception when insufficient_privilege then null;end;
 delete from auth.users where id=u;
 insert into public.store_memberships(user_id,store_id,role,status) values(again,a,'owner','active');
 insert into private.manee_sms_bindings(user_id,phone_e164) values(again,phone);
 assert exists(select 1 from private.android_owner_trials where user_id=again and starts_at=ends_at);
 assert not private.manee_android_trial_active(again);
 assert not has_function_privilege('authenticated','private.manee_enroll_android_owner_trial(uuid)','execute');
end $test$;
rollback;
select 'passed' as android_deferred_trial_rollback;
