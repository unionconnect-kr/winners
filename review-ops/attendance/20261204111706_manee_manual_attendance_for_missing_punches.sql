set local lock_timeout='5s';
do $preflight$
begin
  if (select md5(prosrc) from pg_proc where oid='private.manee_report_manual_work(uuid,date,uuid,uuid,time,time,integer,timestamptz)'::regprocedure)
       is distinct from 'cb69338e1f7f9b5599f5c7c9e586d892' then
    raise exception 'Manual attendance changed since validation; review the deployed definition';
  end if;
end
$preflight$;
-- Attendance dates are store business dates. A 01:00 start can belong
-- to the preceding date. NULL clock-out denotes an open shift.
create or replace function private.manee_attendance_shift_span(
  work_date date, start_time time, end_time time, cutoff_hour integer
) returns tsrange
language sql immutable parallel safe set search_path = ''
as $span$
  select tsrange(starts_at,
                 starts_at + (end_time - start_time)
                   + case when end_time <= start_time then interval '1 day' else interval '0' end,
                 '[)')
  from (
    select work_date + start_time
           + case when extract(hour from start_time) < coalesce(cutoff_hour, 6)
                  then interval '1 day' else interval '0' end as starts_at
  ) s;
$span$;

revoke all on function private.manee_attendance_shift_span(date,time,time,integer) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.manee_report_manual_work(p_store uuid, p_date date, p_crew uuid, p_id uuid, p_start time without time zone, p_end time without time zone, p_break integer, p_previous timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare staff public.crew; prior public.attendance; duration_mins integer; result jsonb;
  cutoff_hour integer; requested_span tsrange;
begin
  if not private.is_live_manee_session() or not (private.has_store_membership(p_store,array['owner']) or private.manee_manager_cap(p_store,'salesWrite')) then
    raise exception '근무 확인 권한이 필요해요.' using errcode='42501';
  end if;
  if p_date is null or p_date>(now() at time zone 'Asia/Seoul')::date then raise exception '근무일을 확인해 주세요.' using errcode='22023'; end if;
  if p_crew is not null then
    if not private.manee_store_write_entitled(p_store) then raise exception '매장 구독을 확인해 주세요.' using errcode='P4402'; end if;
    if exists(select from public.monthly_report_closings where store_id=p_store and month_key=to_char(p_date,'YYYY-MM')) then raise exception '마감된 월의 근무는 변경할 수 없어요.' using errcode='42501'; end if;
    select * into staff from public.crew where id=p_crew and store_id=p_store for update;
    if not found or staff.hire_date>p_date or staff.resign_date<p_date then
      raise exception '해당 근무일에 재직한 매장 직원을 선택해 주세요.' using errcode='42501';
    end if;
    duration_mins:=mod((extract(epoch from (p_end-p_start))/60)::integer+1440,1440);
    if p_id is null or p_start is null or p_end is null or extract(second from p_start)<>0 or extract(second from p_end)<>0
      or extract(minute from p_start) not in (0,30) or extract(minute from p_end) not in (0,30)
      or p_break is null or p_break<0 or p_break%30<>0 or p_break>=duration_mins then
      raise exception '출퇴근과 휴게시간을 30분 단위로 확인해 주세요.' using errcode='22023'; end if;
    select * into prior from public.attendance where id=p_id for update;
    if found then
      if (prior.store_id,prior.crew_id,prior.date,prior.report_manual) is distinct from (p_store,p_crew,p_date,true) then
        raise exception '근무를 다시 확인해 주세요.' using errcode='42501'; end if;
      if prior.confirmed and (prior.check_in,prior.check_out,prior.break_minutes) is not distinct from (p_start,p_end,p_break)
        and (prior.pay_check_in,prior.pay_check_out) is not distinct from (p_start,p_end) then return to_jsonb(prior); end if;
      if p_previous is null or prior.pay_confirmed_at is distinct from p_previous then raise exception '근무가 변경됐어요. 다시 열어 주세요.' using errcode='40001'; end if;
    elsif p_previous is not null then raise exception '근무 기록을 다시 확인해 주세요.' using errcode='40001';
    end if;
    -- A new shift fills an unrecorded workday for either kind of employee.
    -- An existing manual shift can still be corrected if a real punch arrived later.
    if prior.id is null and exists (
      select 1 from public.attendance a
      where a.store_id=p_store and a.crew_id=p_crew and a.date=p_date and not a.report_manual
    ) then
      raise exception '이 직원은 해당 영업일에 출퇴근 기록이 있어요. 기존 근태를 확인해 주세요.' using errcode='22023';
    end if;

    select business_day_cutoff_hour into cutoff_hour from public.stores where id=p_store;
    requested_span := private.manee_attendance_shift_span(p_date,p_start,p_end,cutoff_hour);
    if exists (
      select 1 from public.attendance a
      where a.store_id=p_store and a.crew_id=p_crew and a.id<>p_id and a.date between p_date-1 and p_date+1
        and private.manee_attendance_shift_span(a.date,a.check_in,a.check_out,cutoff_hour) && requested_span
    ) then
      raise exception '이미 입력한 근무와 시간이 겹쳐요.' using errcode='22023'; end if;
    if prior.id is null then
      insert into public.attendance(id,store_id,crew_id,date,check_in,check_out,confirmed,pay_approval_required,pay_check_in,pay_check_out,report_manual,break_minutes)
        values(p_id,p_store,p_crew,p_date,p_start,p_end,true,true,p_start,p_end,true,p_break);
    else
      update public.attendance set check_in=p_start,check_out=p_end,break_minutes=p_break where id=p_id;
      update public.attendance set confirmed=true,pay_check_in=p_start,pay_check_out=p_end,pay_confirmed_at=clock_timestamp(),pay_confirmed_by=auth.uid() where id=p_id;
    end if;
    update public.monthly_net_payroll set needs_reconfirmation=true where store_id=p_store and crew_id=p_crew and month_key=to_char(p_date,'YYYY-MM') and not needs_reconfirmation;
    select to_jsonb(a) into result from public.attendance a where a.id=p_id;
    return result;
  end if;
  return (
    with day_work as (
      select a.crew_id, bool_or(not a.report_manual) as has_punch,
             jsonb_agg(jsonb_build_object(
               'id',a.id,'start',a.check_in,'end',a.check_out,'rest',a.break_minutes,
               'previous',a.pay_confirmed_at,'confirmed',a.confirmed
             ) order by a.check_in,a.id) filter (where a.report_manual) as manual_shifts
      from public.attendance a
      where a.store_id=p_store and a.date=p_date
      group by a.crew_id
    ), roster as (
      select c.id,c.name,c.created_at,work.has_punch,work.manual_shifts,
             (work.crew_id is not null) as has_work,
             count(*) over (partition by c.name) as cards_with_name,
             count(work.crew_id) over (partition by c.name) as worked_cards_with_name
      from public.crew c left join day_work work on work.crew_id=c.id
      where c.store_id=p_store
        and (c.hire_date is null or c.hire_date<=p_date)
        and (c.resign_date is null or c.resign_date>=p_date)
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',r.id,
      -- The shipped mobile form uses name as its display label and id for saving.
      -- Matching names never establish employee identity.
      'name',case when r.cards_with_name=1 then r.name else
        r.name || ' (' || concat_ws(' · ',
          coalesce(to_char(r.created_at at time zone 'Asia/Seoul','YYYY.MM.DD')||' 등록','같은 이름의 직원 카드'),
          case when r.worked_cards_with_name>(case when r.has_work then 1 else 0 end)
               then '같은 이름에 근무 기록 있음' end
        ) || ')' end,
      'shifts',coalesce(r.manual_shifts,'[]'::jsonb)
    ) order by r.name,r.created_at,r.id),'[]'::jsonb)
    from roster r
    where not coalesce(r.has_punch,false) or r.manual_shifts is not null
  );
end
$function$;

-- Keep real punches available even if a missing shift was entered first.
-- The two confirmation paths serialize on the employee before payroll can
-- count both a real punch and a report-entered shift for the same interval.
create or replace function private.manee_validate_manual_pay_overlap()
returns trigger
language plpgsql security definer set search_path = ''
as $guard$
declare
  cutoff_hour integer;
  pay_span tsrange;
begin
  if tg_op='UPDATE' and old.confirmed and
     (old.store_id,old.crew_id,old.date,old.report_manual,old.check_in,old.check_out,old.pay_check_in,old.pay_check_out)
       is not distinct from
     (new.store_id,new.crew_id,new.date,new.report_manual,new.check_in,new.check_out,new.pay_check_in,new.pay_check_out) then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('manee-pay-overlap:' || new.store_id::text || ':' || new.crew_id::text, 0));
  select business_day_cutoff_hour into cutoff_hour from public.stores where id=new.store_id;
  pay_span := private.manee_attendance_shift_span(
    new.date,coalesce(new.pay_check_in,new.check_in),coalesce(new.pay_check_out,new.check_out),cutoff_hour
  );

  if exists (
    select 1 from public.attendance a
    where a.store_id=new.store_id and a.crew_id=new.crew_id and a.id<>new.id
      and a.date between new.date-1 and new.date+1
      and a.confirmed and a.check_out is not null and a.report_manual<>new.report_manual
      and private.manee_attendance_shift_span(
            a.date,coalesce(a.pay_check_in,a.check_in),coalesce(a.pay_check_out,a.check_out),cutoff_hour
          ) && pay_span
  ) then
    raise exception '수기 근무와 출퇴근 기록의 급여 적용 시간이 겹쳐요. 등록한 시간을 확인해 주세요.' using errcode='22023';
  end if;
  return new;
end
$guard$;

revoke all on function private.manee_validate_manual_pay_overlap() from public, anon, authenticated;

-- Runs after the pay-attendance guard has normalized confirmation fields.
create trigger manee_validate_manual_pay_overlap
before insert or update of confirmed,pay_check_in,pay_check_out,check_in,check_out,date,crew_id,store_id,report_manual
on public.attendance
for each row when (
  new.confirmed and new.check_out is not null and new.crew_id is not null and new.store_id is not null
)
execute function private.manee_validate_manual_pay_overlap();
