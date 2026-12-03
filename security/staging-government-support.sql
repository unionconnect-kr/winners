-- Additive API for the staging app. Existing published notices and the legacy board remain readable.
create table manee_bizinfo_stage.support_favorites (
  user_id uuid not null references auth.users(id) on delete cascade deferrable initially immediate,
  notice_id text not null,
  primary key (user_id, notice_id)
);
alter table manee_bizinfo_stage.support_favorites enable row level security;
revoke all on manee_bizinfo_stage.support_favorites from public, anon, authenticated;

create view manee_bizinfo_stage.published_support with (security_invoker=true) as
select n.id, n.aliases, n.posted, n.category, n.agency, n.authority, n.operating_agency,
       coalesce(e.publication->>'title', n.title) as title,
       coalesce(e.publication->>'period', n.period) as period,
       coalesce(e.publication->>'target', n.target) as target,
       coalesce(e.publication->>'body', n.body) as body,
       coalesce(e.publication->>'method', n.method) as method, n.source_category
from manee_bizinfo_stage.review_queue n
join manee_bizinfo_stage.review_events e on e.event_no=n.decision_version
where n.review_state='published';
revoke all on manee_bizinfo_stage.published_support from public, anon, authenticated;

create function public.staging_support_board(p_action text, p_data jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  member_id uuid := auth.uid();
  notice manee_bizinfo_stage.published_support;
  result jsonb;
  requested_page integer;
  page_size integer;
  term text;
  category_filter text;
  favorites_only boolean;
  saved boolean;
begin
  if member_id is null then raise exception 'Sign in required' using errcode='28000'; end if;
  if p_action in ('detail','favorite') then
    select n.* into notice from manee_bizinfo_stage.published_support n
    where n.id=p_data->>'id' or p_data->>'id'=any(n.aliases) order by n.id limit 1;
    if not found then return jsonb_build_object('item',null); end if;
    if p_action='favorite' then
      if jsonb_typeof(p_data->'saved') is distinct from 'boolean' then raise exception 'Invalid favorite state' using errcode='22023'; end if;
      saved := (p_data->>'saved')::boolean;
      if saved then
        insert into manee_bizinfo_stage.support_favorites(user_id,notice_id) values(member_id,notice.id) on conflict do nothing;
      else
        delete from manee_bizinfo_stage.support_favorites f where f.user_id=member_id and (f.notice_id=notice.id or f.notice_id=any(notice.aliases));
      end if;
      return jsonb_build_object('id',notice.id,'favorite',saved);
    end if;
    select exists(select 1 from manee_bizinfo_stage.support_favorites f where f.user_id=member_id
                  and (f.notice_id=notice.id or f.notice_id=any(notice.aliases))) into saved;
    return jsonb_build_object('item',to_jsonb(notice)||jsonb_build_object('favorite',saved));
  end if;
  if p_action is null or p_action not in ('home','list') then raise exception 'Unknown action' using errcode='22023'; end if;
  page_size := case when p_action='home' then 3 else 10 end;
  requested_page := case when p_action='list' and p_data->>'page' ~ '^[1-9][0-9]{0,7}$' then (p_data->>'page')::integer else 1 end;
  term := case when p_action='list' then lower(trim(left(coalesce(p_data->>'query',''),120))) else '' end;
  category_filter := case when p_action='list' then coalesce(p_data->>'category','') else '' end;
  favorites_only := p_action='list' and p_data->'favorites'='true'::jsonb;
  with matches as materialized (
    select n.id,n.title,n.period,n.posted,n.agency,n.category,b.favorite
    from manee_bizinfo_stage.published_support n
    cross join lateral (select exists(select 1 from manee_bizinfo_stage.support_favorites f
      where f.user_id=member_id and (f.notice_id=n.id or f.notice_id=any(n.aliases))) as favorite) b
    where (category_filter='' or n.category=category_filter)
      and (term='' or strpos(lower(concat_ws(' ',n.title,n.agency,n.authority,n.operating_agency)),term)>0)
      and (not coalesce(favorites_only,false) or b.favorite)
  ), totals as (
    select count(*)::integer as total, greatest(1,ceil(count(*)::numeric/page_size)::integer) as pages from matches
  ), bounds as (
    select total,pages,least(requested_page,pages) as page from totals
  ), slice as (
    select * from matches order by posted desc nulls last,id limit page_size offset (select (page-1)*page_size from bounds)
  )
  select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(s) order by s.posted desc nulls last,s.id) from slice s),'[]'::jsonb),
           'total',total,'pages',pages,'page',page) into result from bounds;
  return result;
end $$;
revoke all on function public.staging_support_board(text,jsonb) from public, anon;
grant execute on function public.staging_support_board(text,jsonb) to authenticated;
