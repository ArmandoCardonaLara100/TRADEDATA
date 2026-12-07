-- Friend profiles: read-only modules, access requests and grants.
-- Additive only. Existing friendships and permissions are kept; the three new
-- modules start off (nothing becomes visible until the owner turns it on).
-- Cross-user reads happen only through the security-definer functions below,
-- each of which checks friendship and the owner's permission for that module.

-- 1. New modules a friend can be allowed to see.
alter table public.friend_permissions
  add column overview boolean not null default false,
  add column monte_carlo boolean not null default false,
  add column sessions boolean not null default false;

create or replace function public.friend_can(p_owner uuid,p_viewer uuid,p_permission text) returns boolean language sql stable security definer set search_path = '' as $$
  select p_owner=p_viewer or (public.are_friends(p_owner,p_viewer) and coalesce((
    select case p_permission when 'journal' then journal when 'statistics' then statistics when 'accounts' then accounts
      when 'calendar' then calendar when 'premarkets' then premarkets when 'show_amounts' then show_amounts
      when 'overview' then overview when 'monte_carlo' then monte_carlo when 'sessions' then sessions else false end
    from public.friend_permissions where owner=p_owner and friend=p_viewer),false))
$$;

-- Keys not sent keep their current value (older clients do not know the new modules).
create or replace function public.set_friend_permissions(p_friend uuid,p_data jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.friend_permissions;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  if not public.are_friends(auth.uid(),p_friend) then raise sqlstate 'P0002' using message='Friend not found'; end if;
  select * into v_row from public.friend_permissions where owner=auth.uid() and friend=p_friend;
  insert into public.friend_permissions(owner,friend,journal,statistics,accounts,calendar,premarkets,show_amounts,overview,monte_carlo,sessions,updated_at)
  values(auth.uid(),p_friend,
    case when p_data ? 'journal' then coalesce((p_data->>'journal')::boolean,false) else coalesce(v_row.journal,false) end,
    case when p_data ? 'statistics' then coalesce((p_data->>'statistics')::boolean,false) else coalesce(v_row.statistics,false) end,
    case when p_data ? 'accounts' then coalesce((p_data->>'accounts')::boolean,false) else coalesce(v_row.accounts,false) end,
    case when p_data ? 'calendar' then coalesce((p_data->>'calendar')::boolean,false) else coalesce(v_row.calendar,false) end,
    case when p_data ? 'premarkets' then coalesce((p_data->>'premarkets')::boolean,false) else coalesce(v_row.premarkets,false) end,
    case when p_data ? 'showAmounts' then coalesce((p_data->>'showAmounts')::boolean,false) else coalesce(v_row.show_amounts,false) end,
    case when p_data ? 'overview' then coalesce((p_data->>'overview')::boolean,false) else coalesce(v_row.overview,false) end,
    case when p_data ? 'monteCarlo' then coalesce((p_data->>'monteCarlo')::boolean,false) else coalesce(v_row.monte_carlo,false) end,
    case when p_data ? 'sessions' then coalesce((p_data->>'sessions')::boolean,false) else coalesce(v_row.sessions,false) end,
    now())
  on conflict (owner,friend) do update set journal=excluded.journal,statistics=excluded.statistics,accounts=excluded.accounts,
    calendar=excluded.calendar,premarkets=excluded.premarkets,show_amounts=excluded.show_amounts,
    overview=excluded.overview,monte_carlo=excluded.monte_carlo,sessions=excluded.sessions,updated_at=now();
end $$;

-- 2. Access requests: a friend asks for modules; the owner approves (choosing
-- which ones) or declines. Readable by both people; written only by the RPCs.
create table public.friend_access_requests (
  id uuid primary key default gen_random_uuid(),
  requester uuid not null references auth.users(id) on delete cascade,
  owner uuid not null references auth.users(id) on delete cascade,
  modules text[] not null check (cardinality(modules) between 1 and 6
    and modules <@ array['overview','journal','statistics','calendar','monte_carlo','sessions']::text[]),
  message text not null default '' check (length(message) <= 300),
  status text not null default 'pending' check (status in ('pending','approved','declined','cancelled')),
  granted text[] not null default array[]::text[],
  created_at timestamptz not null default now(),
  last_sent_at timestamptz not null default now(),
  sent_count integer not null default 1 check (sent_count between 1 and 1000),
  responded_at timestamptz,
  check (requester<>owner)
);
create unique index friend_access_requests_one_pending on public.friend_access_requests(requester,owner) where status='pending';
create index friend_access_requests_owner on public.friend_access_requests(owner,status,created_at desc);
alter table public.friend_access_requests enable row level security;
create policy own_access_requests on public.friend_access_requests for select to authenticated
  using ((select auth.uid()) in (requester,owner));
revoke all on public.friend_access_requests from public,anon,authenticated;
grant select on public.friend_access_requests to authenticated;

create function public.request_friend_access(p_owner uuid,p_modules text[],p_message text default '') returns uuid language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_id uuid; v_modules text[];
begin
  if v_me is null then raise sqlstate '42501' using message='Authentication required'; end if;
  if not public.are_friends(v_me,p_owner) then raise sqlstate 'P0002' using message='Friend not found'; end if;
  select array_agg(distinct m order by m) into v_modules from unnest(coalesce(p_modules,array[]::text[])) m
    where m in ('overview','journal','statistics','calendar','monte_carlo','sessions') and not public.friend_can(p_owner,v_me,m);
  if v_modules is null then raise sqlstate '22023' using message='Choose at least one module you cannot see yet'; end if;
  -- At most 5 sends a day to the same person (re-sending a pending request counts).
  if (select coalesce(sum(sent_count),0) from public.friend_access_requests where requester=v_me and owner=p_owner and last_sent_at>now()-interval '1 day')>=5 then
    raise sqlstate '22023' using message='Too many requests today. Try again tomorrow.';
  end if;
  update public.friend_access_requests set modules=v_modules,message=left(coalesce(p_message,''),300),last_sent_at=now(),sent_count=sent_count+1
    where requester=v_me and owner=p_owner and status='pending' returning id into v_id;
  if v_id is null then
    insert into public.friend_access_requests(requester,owner,modules,message) values(v_me,p_owner,v_modules,left(coalesce(p_message,''),300)) returning id into v_id;
  end if;
  perform public.notify_user(p_owner,'friend_request','friend_request',
    jsonb_build_object('kind','access_request','requestId',v_id,'modules',to_jsonb(v_modules))||public.public_name(v_me),'/friends?tab=access','access-request:'||v_id||':'||extract(epoch from now())::bigint);
  return v_id;
end $$;

create function public.respond_access_request(p_id uuid,p_action text,p_modules text[] default null) returns text language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_row public.friend_access_requests; v_grant text[]; m text; v_patch jsonb := '{}';
begin
  if v_me is null then raise sqlstate '42501' using message='Authentication required'; end if;
  select * into v_row from public.friend_access_requests where id=p_id for update;
  if v_row.id is null or (p_action in ('approve','decline') and v_row.owner<>v_me) or (p_action='cancel' and v_row.requester<>v_me) then
    raise sqlstate 'P0002' using message='Request not found';
  end if;
  if v_row.status<>'pending' then raise sqlstate '22023' using message='This request was already answered'; end if;
  if p_action='cancel' then
    update public.friend_access_requests set status='cancelled',responded_at=now() where id=p_id;
  elsif p_action='decline' then
    update public.friend_access_requests set status='declined',responded_at=now() where id=p_id;
    perform public.notify_user(v_row.requester,'friend_request','friend_request',jsonb_build_object('kind','access_declined')||public.public_name(v_me),'/friends?friend='||v_me,'access-declined:'||p_id);
  elsif p_action='approve' then
    if not public.are_friends(v_me,v_row.requester) then raise sqlstate 'P0002' using message='Friend not found'; end if;
    -- The owner may grant fewer modules than asked, never other ones.
    select array_agg(distinct x order by x) into v_grant from unnest(coalesce(p_modules,v_row.modules)) x where x=any(v_row.modules);
    if v_grant is null then raise sqlstate '22023' using message='Choose at least one module to share'; end if;
    foreach m in array v_grant loop
      v_patch := v_patch||jsonb_build_object(case m when 'monte_carlo' then 'monteCarlo' else m end,true);
    end loop;
    perform public.set_friend_permissions(v_row.requester,v_patch);
    update public.friend_access_requests set status='approved',granted=v_grant,responded_at=now() where id=p_id;
    perform public.notify_user(v_row.requester,'friend_request','friend_request',jsonb_build_object('kind','access_granted','modules',to_jsonb(v_grant))||public.public_name(v_me),'/friends?friend='||v_me,'access-granted:'||p_id);
  else raise sqlstate '22023' using message='Unknown action';
  end if;
  update public.notifications set read_at=coalesce(read_at,now()) where user_id=v_me and type='friend_request' and payload->>'requestId'=p_id::text;
  return p_action;
end $$;

-- 3. Overview of friends now includes the new modules and access requests.
create or replace function public.friends_overview() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'me',public.public_name(auth.uid())||jsonb_build_object('inviteCode',(select invite_code from public.profiles where id=auth.uid())),
    'incoming',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'user',public.public_name(f.requester),'createdAt',f.created_at) order by f.created_at desc)
      from public.friendships f where f.addressee=auth.uid() and f.status='pending'),'[]'),
    'outgoing',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'user',public.public_name(f.addressee),'createdAt',f.created_at) order by f.created_at desc)
      from public.friendships f where f.requester=auth.uid() and f.status='pending'),'[]'),
    'friends',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'user',public.public_name(o.other),'since',f.updated_at,
      'mine',coalesce((select to_jsonb(p)-'owner'-'friend'-'updated_at' from public.friend_permissions p where p.owner=auth.uid() and p.friend=o.other),
        '{"journal":false,"statistics":false,"accounts":false,"calendar":false,"premarkets":false,"show_amounts":false,"overview":false,"monte_carlo":false,"sessions":false}'::jsonb),
      'theirs',coalesce((select to_jsonb(p)-'owner'-'friend'-'updated_at' from public.friend_permissions p where p.owner=o.other and p.friend=auth.uid()),
        '{"journal":false,"statistics":false,"accounts":false,"calendar":false,"premarkets":false,"show_amounts":false,"overview":false,"monte_carlo":false,"sessions":false}'::jsonb),
      'pendingRequest',(select jsonb_build_object('id',r.id,'modules',r.modules,'createdAt',r.created_at) from public.friend_access_requests r
        where r.requester=auth.uid() and r.owner=o.other and r.status='pending'))
      order by f.updated_at desc)
      from public.friendships f cross join lateral (select case when f.requester=auth.uid() then f.addressee else f.requester end as other) o
      where auth.uid() in (f.requester,f.addressee) and f.status='accepted'),'[]'),
    'blocked',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'user',public.public_name(case when f.requester=auth.uid() then f.addressee else f.requester end)))
      from public.friendships f where f.status='blocked' and f.blocked_by=auth.uid()),'[]'),
    'accessRequests',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'user',public.public_name(r.requester),'modules',r.modules,'message',r.message,'createdAt',r.created_at) order by r.created_at desc)
      from public.friend_access_requests r where r.owner=auth.uid() and r.status='pending' and public.are_friends(r.owner,r.requester)),'[]'))
  where auth.uid() is not null
$$;

-- 4. Read-only data of one module of a friend. Money is converted to % of
-- each account's starting balance unless the owner shares amounts. Notes,
-- mindset and evidence are included only for the journal; storage paths are
-- never returned (images are served through friend_evidence_path).
create function public.friend_dataset(p_friend uuid,p_module text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_amounts boolean; v_detail boolean := p_module='journal'; v_out jsonb;
begin
  if v_me is null then raise sqlstate '42501' using message='Authentication required'; end if;
  if p_module not in ('overview','journal','statistics','calendar','monte_carlo','sessions') then raise sqlstate '22023' using message='Unknown module'; end if;
  if not public.are_friends(v_me,p_friend) then raise sqlstate 'P0002' using message='Friend not found'; end if;
  if not public.friend_can(p_friend,v_me,p_module) then raise sqlstate '42501' using message='This module is not shared with you'; end if;
  v_amounts := public.friend_can(p_friend,v_me,'show_amounts');
  v_out := jsonb_build_object('user',public.public_name(p_friend),'module',p_module,'amounts',v_amounts,
    'accounts',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,
      'currency',case when v_amounts then a.currency else 'PCT' end,
      'initialBalance',case when v_amounts then a."initialBalance"::text else '100' end,
      'breakEvenBand',case when v_amounts then a."breakEvenBand"::text else round(a."breakEvenBand"*100/a."initialBalance",8)::text end,
      'baselineBreakEven',a."baselineBreakEven",'riskMetric',a."riskMetric",'accountType',a."accountType",'currentPhase',a."currentPhase",
      'color',a.color,'defaultRiskPercent',a."defaultRiskPercent"::text,'createdAt',a."createdAt",'sourceSheet',null,'rules','[]'::jsonb) order by a."createdAt")
      from public.trading_accounts a where a.user_id=p_friend),'[]'));
  v_out := v_out||jsonb_build_object('trades',coalesce((select jsonb_agg(jsonb_build_object(
      'id',t.id,'accountId',t."accountId",'ideaId',t."ideaId",'sequence',t.sequence,'date',t.date,'tradeTime',t."tradeTime",
      'symbol',t.symbol,'instrumentId',t."instrumentId",'direction',t.direction,'strategy',t.strategy,'session',t.session,
      'setupGrade',t."setupGrade",'rewardRisk',t."rewardRisk"::text,'riskPercent',t."riskPercent"::text,'duration',t.duration,
      'pnl',case when t.pnl is null then null when v_amounts then t.pnl::text else round(t.pnl*100/a."initialBalance",8)::text end,
      'grossPnl',case when t."grossPnl" is null then null when v_amounts then t."grossPnl"::text else round(t."grossPnl"*100/a."initialBalance",8)::text end,
      'commission',case when v_amounts then t.commission::text else round(t.commission*100/a."initialBalance",8)::text end,
      'entryPrice',t."entryPrice"::text,'exitPrice',t."exitPrice"::text,'stopPrice',t."stopPrice"::text,'targetPrice',t."targetPrice"::text,
      'mindset',case when v_detail then t.mindset else '' end,'notes',case when v_detail then t.notes else '' end,
      'feelings',case when v_detail then t.feelings else '' end,'tags','',
      'evidenceUrl',case when v_detail then t."evidenceUrl" else '' end,
      'additionalEvidenceUrls',case when v_detail then to_jsonb(t."additionalEvidenceUrls") else '[]'::jsonb end,
      'evidencePath',case when v_detail and t."evidencePath"<>'' then 'shared' else '' end,
      'additionalEvidencePaths',case when v_detail then (select coalesce(jsonb_agg(case when p<>'' then 'shared' else '' end),'[]') from unnest(t."additionalEvidencePaths") p) else '[]'::jsonb end,
      'sessionId',case when p_module='sessions' then t."sessionId" end,'lots',null,'sourceRow',null,'version',1)
      order by t.date nulls last,t."tradeTime" nulls last,t.sequence)
    from public.trades t join public.trading_accounts a on a.id=t."accountId"
    where t.user_id=p_friend and (p_module<>'sessions' or t."sessionId" is not null)),'[]'));
  if p_module='sessions' then
    v_out := v_out||jsonb_build_object('sessions',coalesce((select jsonb_agg(jsonb_build_object(
      'id',s.id,'startedAt',s.started_at,'endedAt',s.ended_at,'localDate',s.local_date,'markets',to_jsonb(s.markets),
      'rest',s.rest,'focus',s.focus,'emotional',s.emotional,'intention',s.intention,'notes',s.notes,'scenarios',s.scenarios,
      'hasScreenshot',s.screenshot_path<>'','shared',s.shared,'followedPlan',s.followed_plan,'wentWell',s.went_well,'toImprove',s.to_improve,'rules','{}'::jsonb,'accounts','[]'::jsonb,
      'instruments',coalesce((select jsonb_agg(jsonb_build_object('symbol',i.symbol,'instrumentId',i.instrument_id,'bias',i.bias,'levels',i.levels) order by i.sort_order)
        from public.session_instruments i where i.session_id=s.id),'[]'))
      order by s.local_date desc,s.started_at desc)
      from public.trading_sessions s where s.user_id=p_friend),'[]'));
  end if;
  return v_out;
end $$;

-- Storage path of one image of a friend's trade, only with journal access.
create function public.friend_evidence_path(p_friend uuid,p_trade uuid,p_slot integer) returns text language plpgsql stable security definer set search_path = '' as $$
declare v_path text;
begin
  if auth.uid() is null or p_slot not between 1 and 4 then return null; end if;
  if not public.friend_can(p_friend,auth.uid(),'journal') or p_friend=auth.uid() then return null; end if;
  select case when p_slot=1 then "evidencePath" else "additionalEvidencePaths"[p_slot-1] end into v_path
  from public.trades where id=p_trade and user_id=p_friend;
  return nullif(v_path,'');
end $$;

-- Premarket chart of a friend's session, only with sessions access.
create function public.friend_session_screenshot_path(p_friend uuid,p_session uuid) returns text language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_friend=auth.uid() or not public.friend_can(p_friend,auth.uid(),'sessions') then return null; end if;
  return (select nullif(screenshot_path,'') from public.trading_sessions where id=p_session and user_id=p_friend);
end $$;

do $$
declare f text;
begin
  foreach f in array array['request_friend_access(uuid,text[],text)','respond_access_request(uuid,text,text[])','friend_dataset(uuid,text)',
    'friend_evidence_path(uuid,uuid,integer)','friend_session_screenshot_path(uuid,uuid)'] loop
    execute format('revoke all on function public.%s from public,anon',f);
    execute format('grant execute on function public.%s to authenticated',f);
  end loop;
end $$;
