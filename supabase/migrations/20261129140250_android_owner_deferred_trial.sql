begin;
set local lock_timeout = '5s';

-- One use per verified number, even after account deletion. No phone number or
-- reusable receipt is stored in the ledger. The random key stays in this DB.
create table private.owner_trial_key (
 singleton boolean primary key default true check (singleton),
 secret bytea not null default extensions.gen_random_bytes(32)
);
insert into private.owner_trial_key default values;
create table private.owner_trial_used_phones (fingerprint bytea primary key);
create table private.android_owner_trials (
 user_id uuid primary key references auth.users(id) on delete cascade,
 starts_at timestamptz not null, ends_at timestamptz not null,
 check (ends_at >= starts_at)
);
alter table private.owner_trial_key enable row level security;
alter table private.owner_trial_used_phones enable row level security;
alter table private.android_owner_trials enable row level security;
revoke all on private.owner_trial_key, private.owner_trial_used_phones, private.android_owner_trials
 from public, anon, authenticated, service_role;

create function private.manee_trial_phone_key(phone text) returns bytea
language sql stable security definer set search_path='' as $$
 select extensions.hmac(pg_catalog.convert_to(phone,'UTF8'), k.secret,'sha256') from private.owner_trial_key k
$$;

create function private.manee_android_trial_active(owner_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.android_owner_trials t
   join public.profiles p on p.user_id=t.user_id and p.status='active'
   join auth.users u on u.id=t.user_id and (u.banned_until is null or u.banned_until<=now())
   where t.user_id=owner_id and t.starts_at<=now() and t.ends_at>now())
$$;

-- Reserve verified numbers already used by a store subscriber. Subsequent
-- receipt imports during the mixed-version rollout use the same ledger.
create function private.manee_reserve_subscriber_phone(owner_id uuid) returns void
language sql security definer set search_path='' as $$
 insert into private.owner_trial_used_phones(fingerprint)
 select private.manee_trial_phone_key(b.phone_e164) from private.manee_sms_bindings b where b.user_id=owner_id
 on conflict do nothing
$$;
insert into private.owner_trial_used_phones(fingerprint)
select distinct private.manee_trial_phone_key(b.phone_e164)
from private.manee_sms_bindings b where exists(
 select 1 from private.android_billing_purchases a where a.user_id=b.user_id and a.environment='Production'
 and a.state not in ('SUBSCRIPTION_STATE_PENDING','SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED'))
or exists(select 1 from private.ios_billing_accounts a join private.ios_subscriptions s on s.token=a.token
 where a.user_id=b.user_id and s.environment='Production')
on conflict do nothing;
create function private.manee_trial_track_legacy_receipt() returns trigger
language plpgsql security definer set search_path='' as $$
declare owner_id uuid;
begin
 if new.environment<>'Production' then return new; end if;
 if tg_table_name='android_billing_purchases' then
  if new.state in ('SUBSCRIPTION_STATE_PENDING','SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED') then return new; end if;
  owner_id:=new.user_id;
 else
  select a.user_id into owner_id from private.ios_billing_accounts a where a.token=new.token;
 end if;
 perform private.manee_reserve_subscriber_phone(owner_id);
 return new;
end $$;
create trigger manee_trial_android_first_receipt after insert on private.android_billing_purchases
 for each row execute function private.manee_trial_track_legacy_receipt();
create trigger manee_trial_android_confirmed_receipt after update of state on private.android_billing_purchases
 for each row when (old.state is distinct from new.state) execute function private.manee_trial_track_legacy_receipt();
create trigger manee_trial_ios_first_receipt after insert on private.ios_subscriptions
 for each row execute function private.manee_trial_track_legacy_receipt();

-- Only the two verified new-owner signup paths below can enroll an account.
create function private.manee_enroll_android_owner_trial(owner_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare phone text; first_use boolean; started timestamptz:=now();
begin
 perform pg_advisory_xact_lock(hashtextextended('android-owner-trial:'||owner_id::text,0));
 if exists(select 1 from private.android_owner_trials t where t.user_id=owner_id) then return; end if;
 select b.phone_e164 into strict phone from private.manee_sms_bindings b
 join public.profiles p on p.user_id=b.user_id and p.status='active'
 where b.user_id=owner_id and exists(select 1 from public.store_memberships m
  where m.user_id=owner_id and m.role='owner' and m.status='active');
 insert into private.owner_trial_used_phones values(private.manee_trial_phone_key(phone)) on conflict do nothing;
 first_use:=found;
 insert into private.android_owner_trials values(owner_id,started,
  case when first_use then started+interval '1440 hours' else started end);
 insert into private.store_billing_enforcement(store_id,environment)
 select m.store_id,'Production' from public.store_memberships m
 where m.user_id=owner_id and m.role='owner' and m.status='active' on conflict do nothing;
end $$;

create function private.manee_trial_verified_binding() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from private.android_owner_trials t where t.user_id=new.user_id) then
  perform private.manee_reserve_subscriber_phone(new.user_id);
 elsif exists(select 1 from auth.users u where u.id=new.user_id and
  u.raw_app_meta_data->>'manee_signup_billing'='android_deferred_60') then
  perform private.manee_enroll_android_owner_trial(new.user_id);
 end if;
 return new;
end $$;
create trigger manee_trial_verified_binding after insert or update of phone_e164 on private.manee_sms_bindings
 for each row execute function private.manee_trial_verified_binding();

create function private.manee_android_trial_social_signup(p_user_id uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 result:=private.manee_social_signup(p_user_id,p_payload);
 if result->>'alreadyRegistered'='false' and result->>'ok'='true' and p_payload->>'role'='owner' then
  perform private.manee_enroll_android_owner_trial(p_user_id);
 end if;
 return result;
end $$;
create function public.manee_android_trial_social_signup(p_user_id uuid,p_payload jsonb) returns jsonb
language sql security invoker set search_path='' as $$select private.manee_android_trial_social_signup(p_user_id,p_payload)$$;

create function private.manee_android_trial_store_added() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.role='owner' and new.status='active' and exists(select 1 from private.android_owner_trials t where t.user_id=new.user_id) then
  insert into private.store_billing_enforcement(store_id,environment) values(new.store_id,'Production') on conflict do nothing;
 end if;
 return new;
end $$;
create trigger manee_android_trial_store_added after insert or update of role,status on public.store_memberships
 for each row execute function private.manee_android_trial_store_added();

-- Extend the deployed gate (including any HQ benefit), keeping its existing
-- membership and enforcement checks. An unknown definition aborts the migration.
do $migration$
declare def text; marker text:='private.manee_account_subscription_active(m.user_id,g.environment)';
begin
 def:=pg_get_functiondef('private.manee_store_write_entitled(uuid)'::regprocedure);
 if strpos(def,marker)=0 then raise exception 'Unexpected store entitlement definition'; end if;
 execute replace(def,marker,'('||marker||' or private.manee_android_trial_active(m.user_id))');
end $migration$;

create function private.manee_android_trial_access(p_store_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare access jsonb; trial jsonb;
begin
 access:=private.manee_store_billing_access(p_store_id);
 perform private.manee_android_push_context(p_store_id);
 select jsonb_build_object('startsAt',t.starts_at,'endsAt',t.ends_at,
  'active',private.manee_android_trial_active(t.user_id),'usedPhone',t.starts_at=t.ends_at)
 into trial from private.android_owner_trials t where t.user_id=auth.uid();
 return access||jsonb_build_object('androidTrial',trial);
end $$;
create function public.manee_android_trial_access(p_store_id uuid) returns jsonb
language sql security invoker set search_path='' as $$select private.manee_android_trial_access(p_store_id)$$;

-- Existing store subscriptions and restore/verification continue using their
-- original allocation. Only accounts enrolled in this trial need a base-plan
-- client after expiry, keeping older clients from stacking a second trial.
alter function private.manee_account_billing_checkout_claim(uuid,text,text,uuid) rename to manee_account_checkout_store_claim;
revoke all on function private.manee_account_checkout_store_claim(uuid,text,text,uuid) from public,anon,authenticated,service_role;
create function private.manee_account_billing_checkout_claim(p_store_id uuid,p_provider text,p_product_id text,p_checkout_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform private.manee_android_push_context(p_store_id);
 if exists(select 1 from private.android_owner_trials t where t.user_id=auth.uid()) then
  if private.manee_android_trial_active(auth.uid()) then return jsonb_build_object('status','active'); end if;
  raise exception 'Regular plan client required' using errcode='P4402';
 end if;
 return private.manee_account_checkout_store_claim(p_store_id,p_provider,p_product_id,p_checkout_id);
end $$;
create function private.manee_android_regular_checkout(p_store_id uuid,p_product_id text,p_checkout_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform private.manee_android_push_context(p_store_id);
 if private.manee_android_trial_active(auth.uid()) then return jsonb_build_object('status','active'); end if;
 return private.manee_account_checkout_store_claim(p_store_id,'android',p_product_id,p_checkout_id);
end $$;
create function public.manee_android_regular_checkout(p_store_id uuid,p_product_id text,p_checkout_id uuid) returns jsonb
language sql security invoker set search_path='' as $$select private.manee_android_regular_checkout(p_store_id,p_product_id,p_checkout_id)$$;

revoke all on function private.manee_trial_phone_key(text),private.manee_android_trial_active(uuid),
 private.manee_reserve_subscriber_phone(uuid),private.manee_trial_track_legacy_receipt(),
 private.manee_enroll_android_owner_trial(uuid),private.manee_trial_verified_binding(),private.manee_android_trial_store_added(),
 private.manee_android_trial_social_signup(uuid,jsonb),public.manee_android_trial_social_signup(uuid,jsonb),
 private.manee_android_trial_access(uuid),public.manee_android_trial_access(uuid),
 private.manee_account_billing_checkout_claim(uuid,text,text,uuid),
 private.manee_android_regular_checkout(uuid,text,uuid),public.manee_android_regular_checkout(uuid,text,uuid)
 from public,anon,authenticated,service_role;
grant execute on function private.manee_android_trial_social_signup(uuid,jsonb),public.manee_android_trial_social_signup(uuid,jsonb) to service_role;
grant execute on function private.manee_android_trial_access(uuid),public.manee_android_trial_access(uuid),
 private.manee_account_billing_checkout_claim(uuid,text,text,uuid),
 private.manee_android_regular_checkout(uuid,text,uuid),public.manee_android_regular_checkout(uuid,text,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
