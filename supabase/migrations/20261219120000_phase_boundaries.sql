-- Funded-account phases: exact UTC boundaries, the trade that set them, and the phase stored on each trade.
--
-- Additive only. started_at / ended_at (wall clock) stay as they were and keep being written, so the
-- previous version of the app still works against this schema. No trade changes phase here: "phaseId"
-- starts as the phase the app already showed, and trades the new rule would place elsewhere (or can't
-- place with certainty) are only marked 'review'.
--
-- The rule, everywhere:
--   * a trade is placed by its closing time; without one, by its recorded time;
--   * the trade that ended a phase belongs to that phase, whatever its time;
--   * a trade at or before a boundary belongs to the phase that ended, strictly after it to the next.

-- 1. Wall clock <-> UTC in the user's time zone.
create function public.user_zone(p_user uuid) returns text language sql stable set search_path = '' as $$
  select coalesce((select timezone from public.preferences where user_id=p_user),'UTC')
$$;
-- An unknown zone name must never block saving a trade: it falls back to UTC.
create function public.local_to_utc(p_local timestamp,p_zone text) returns timestamptz language plpgsql stable set search_path = '' as $$
begin
  return p_local at time zone p_zone;
exception when invalid_parameter_value then return p_local at time zone 'UTC';
end $$;
create function public.utc_to_local(p_at timestamptz,p_zone text) returns timestamp language plpgsql stable set search_path = '' as $$
begin
  return p_at at time zone p_zone;
exception when invalid_parameter_value then return p_at at time zone 'UTC';
end $$;
revoke all on function public.user_zone(uuid),public.local_to_utc(timestamp,text),public.utc_to_local(timestamptz,text) from public,anon;
grant execute on function public.user_zone(uuid),public.local_to_utc(timestamp,text),public.utc_to_local(timestamptz,text) to authenticated;

-- 2. New columns.
alter table public.trades
  add column "openedAt" timestamptz,
  add column "closedAt" timestamptz,
  add column "phaseId" uuid,
  add column "phaseStatus" text not null default 'auto' check ("phaseStatus" in ('auto','manual','review'));
comment on column public.trades."closedAt" is 'Closing instant when known (import, or opening time + duration). Null: unknown.';
comment on column public.trades."phaseStatus" is 'auto: placed by the rule; manual: placed by the user; review: needs the user to confirm.';

alter table public.account_stages
  add column starts_at timestamptz,
  add column ends_at timestamptz,
  add column boundary_zone text check (boundary_zone is null or length(boundary_zone) <= 64),
  add column started_after_trade_id uuid,
  add column ended_by_trade_id uuid;

-- A trade's phase is always a phase of its own account, and a boundary trade belongs to the phase's account.
alter table public.account_stages add constraint account_stages_id_account unique(id,account_id);
alter table public.trades add constraint trades_id_account unique(id,"accountId");
alter table public.trades add constraint trades_phase_fk foreign key ("phaseId","accountId")
  references public.account_stages(id,account_id) on delete set null ("phaseId");
alter table public.account_stages
  add constraint account_stages_after_trade_fk foreign key (started_after_trade_id,account_id)
    references public.trades(id,"accountId") on delete set null (started_after_trade_id),
  add constraint account_stages_by_trade_fk foreign key (ended_by_trade_id,account_id)
    references public.trades(id,"accountId") on delete set null (ended_by_trade_id);
create index trades_phase on public.trades("phaseId") where "phaseId" is not null;
create index trades_phase_review on public.trades(user_id,"accountId") where "phaseStatus"='review';
create index account_stages_after_trade on public.account_stages(started_after_trade_id) where started_after_trade_id is not null;
create index account_stages_by_trade on public.account_stages(ended_by_trade_id) where ended_by_trade_id is not null;

-- 3. History of every phase change and every trade moved by hand.
create table public.phase_changes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  account_id uuid not null,
  action text not null check (action in ('start','transition','edit','undo','move')),
  before jsonb not null default '[]'::jsonb,
  after jsonb not null default '[]'::jsonb,
  moved jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (account_id,user_id) references public.trading_accounts(id,user_id) on delete cascade
);
create index phase_changes_owner on public.phase_changes(user_id,account_id,created_at desc);
alter table public.phase_changes enable row level security;
create policy own_records_read on public.phase_changes for select to authenticated using ((select auth.uid()) = user_id);
create policy own_records_add on public.phase_changes for insert to authenticated with check ((select auth.uid()) = user_id);
revoke all on public.phase_changes from public,anon,authenticated;
grant select,insert on public.phase_changes to authenticated;

-- 4. Where a trade belongs. `certain` is false when the data can't settle it:
--    no date, only a date on a boundary day, the same instant as another trade that set the boundary,
--    or no closing time with a boundary later that day.
create function public.phase_of_trade(p_trade public.trades,out stage_id uuid,out certain boolean)
language plpgsql stable security invoker set search_path = '' as $$
declare v_at timestamptz := coalesce(p_trade."closedAt",p_trade."openedAt"); v_zone text; v_day timestamptz; v_next timestamptz;
begin
  certain := true;
  select id into stage_id from public.account_stages where account_id=p_trade."accountId" and ended_by_trade_id=p_trade.id order by stage_order limit 1;
  if stage_id is not null then return; end if;
  if v_at is null and p_trade.date is not null then
    v_zone := public.user_zone(p_trade.user_id);v_day := public.local_to_utc(p_trade.date::timestamp,v_zone);v_at := v_day;
  end if;
  select id into stage_id from public.account_stages
    where account_id=p_trade."accountId" and (stage_order=1 or v_at > starts_at) order by stage_order desc limit 1;
  -- Accounts whose first stage isn't number 1 (never created by the app) still get their first one.
  if stage_id is null then select id into stage_id from public.account_stages where account_id=p_trade."accountId" order by stage_order limit 1; end if;
  if stage_id is null then return; end if;
  if v_at is null then
    certain := not exists(select 1 from public.account_stages where account_id=p_trade."accountId" and stage_order>1);
  elsif v_day is not null then
    v_next := public.local_to_utc((p_trade.date+1)::timestamp,v_zone);
    certain := not exists(select 1 from public.account_stages where account_id=p_trade."accountId" and stage_order>1 and starts_at > v_day and starts_at < v_next);
  else
    certain := not exists(select 1 from public.account_stages where account_id=p_trade."accountId" and stage_order>1 and started_after_trade_id is not null and starts_at=v_at);
    if certain and p_trade.pnl is not null and p_trade."closedAt" is null then
      v_next := public.local_to_utc((p_trade.date+1)::timestamp,public.user_zone(p_trade.user_id));
      certain := not exists(select 1 from public.account_stages where account_id=p_trade."accountId" and stage_order>1 and starts_at > v_at and starts_at < v_next);
    end if;
  end if;
end $$;
revoke all on function public.phase_of_trade(public.trades) from public,anon;
grant execute on function public.phase_of_trade(public.trades) to authenticated;

-- 5. Existing data. Boundaries and trade times are converted with the user's stored time zone.
update public.account_stages s set boundary_zone=public.user_zone(s.user_id),
  starts_at=public.local_to_utc(s.started_at,public.user_zone(s.user_id)),
  ends_at=public.local_to_utc(s.ended_at,public.user_zone(s.user_id));
alter table public.account_stages alter column starts_at set not null;
update public.trades t set
  "openedAt"=case when t.date is not null and t."tradeTime" is not null then public.local_to_utc(t.date+t."tradeTime",public.user_zone(t.user_id)) end,
  "closedAt"=case when t.date is not null and t."tradeTime" is not null and t.pnl is not null and t.duration is not null
    then public.local_to_utc(t.date+t."tradeTime",public.user_zone(t.user_id))+make_interval(secs=>(t.duration*60)::double precision) end
where t.date is not null;
-- Exactly the phase shown until today: the last stage started at or before the recorded time, else the first.
update public.trades t set "phaseId"=coalesce(
  (select s.id from public.account_stages s where s.account_id=t."accountId" and t.date is not null
     and s.started_at <= t.date+coalesce(t."tradeTime",time '00:00') order by s.stage_order desc limit 1),
  (select s.id from public.account_stages s where s.account_id=t."accountId" order by s.stage_order limit 1))
where exists(select 1 from public.account_stages s where s.account_id=t."accountId");
-- Nothing is moved: where the rule disagrees or can't be sure, the user is asked.
update public.trades t set "phaseStatus"='review'
where t."phaseId" is not null and exists(select 1 from public.phase_of_trade(t) r where r.stage_id is distinct from t."phaseId" or not r.certain);

-- 6. Keep the instants and the phase up to date.
create function public.place_trade_in_phase() returns trigger language plpgsql security invoker set search_path = '' as $$
declare v_zone text; v_place record; v_new boolean; v_times boolean;
begin
  v_new := tg_op='INSERT';
  v_times := v_new or (new.date,new."tradeTime",new.duration,new.pnl is null) is distinct from (old.date,old."tradeTime",old.duration,old.pnl is null);
  if v_times then
    if new.date is null or new."tradeTime" is null then new."openedAt" := null;new."closedAt" := null;
    else
      v_zone := public.user_zone(new.user_id);new."openedAt" := public.local_to_utc(new.date+new."tradeTime",v_zone);
      new."closedAt" := case when new.pnl is not null and new.duration is not null then new."openedAt"+make_interval(secs=>(new.duration*60)::double precision) end;
    end if;
  end if;
  if not v_new and not v_times and new."closedAt" is not distinct from old."closedAt" and new."accountId"=old."accountId" then return new; end if;
  -- save_trade inserts an empty row and fills it in the same transaction: still a new trade.
  v_new := v_new or new.created_at=now() or new."accountId" is distinct from old."accountId";
  if new."phaseStatus"='manual' and not v_new then return new; end if;
  select * into v_place from public.phase_of_trade(new);
  if v_new or new."phaseId" is null then
    new."phaseId" := v_place.stage_id;new."phaseStatus" := case when v_place.stage_id is null or v_place.certain then 'auto' else 'review' end;
  else
    -- An edited trade is never moved silently: it waits for the user to confirm.
    new."phaseStatus" := case when v_place.stage_id=new."phaseId" and v_place.certain then 'auto' else 'review' end;
  end if;
  return new;
end $$;
revoke all on function public.place_trade_in_phase() from public,anon,authenticated;
-- Triggers run in name order: this one must come after sync_trade_net_result_trigger, which computes pnl.
create trigger trade_phase_placement_trigger
before insert or update of date,"tradeTime",duration,pnl,"grossPnl",commission,"closedAt","accountId" on public.trades
for each row execute function public.place_trade_in_phase();

-- Stages written through the wall-clock columns get their exact instants.
create function public.sync_stage_instants() returns trigger language plpgsql security invoker set search_path = '' as $$
declare v_zone text := public.user_zone(new.user_id);
begin
  if tg_op='INSERT' then
    new.boundary_zone := coalesce(new.boundary_zone,v_zone);
    new.starts_at := coalesce(new.starts_at,public.local_to_utc(new.started_at,v_zone));
    new.ends_at := coalesce(new.ends_at,public.local_to_utc(new.ended_at,v_zone));
    return new;
  end if;
  if new.started_at is distinct from old.started_at and new.starts_at is not distinct from old.starts_at then
    new.starts_at := public.local_to_utc(new.started_at,v_zone);new.started_after_trade_id := null;new.boundary_zone := v_zone;
  end if;
  if new.ended_at is distinct from old.ended_at and new.ends_at is not distinct from old.ends_at then
    new.ends_at := public.local_to_utc(new.ended_at,v_zone);new.ended_by_trade_id := null;
  end if;
  return new;
end $$;
revoke all on function public.sync_stage_instants() from public,anon,authenticated;
create trigger sync_stage_instants_trigger before insert or update of started_at,ended_at on public.account_stages
for each row execute function public.sync_stage_instants();

-- Trades left without a phase (their account just got stages, or a stage was removed) are placed by the rule.
create function public.place_unplaced_trades(p_account uuid) returns void language sql security invoker set search_path = '' as $$
  update public.trades t set "phaseId"=r.stage_id,"phaseStatus"=case when r.certain then 'auto' else 'review' end
  from (select x.id,p.stage_id,p.certain from public.trades x cross join lateral public.phase_of_trade(x) p where x."accountId"=p_account and x."phaseId" is null) r
  where t.id=r.id and r.stage_id is not null
$$;
revoke all on function public.place_unplaced_trades(uuid) from public,anon;
grant execute on function public.place_unplaced_trades(uuid) to authenticated;
create function public.place_after_first_stage() returns trigger language plpgsql security invoker set search_path = '' as $$
begin perform public.place_unplaced_trades(new.account_id);return null; end $$;
revoke all on function public.place_after_first_stage() from public,anon,authenticated;
create trigger place_after_first_stage_trigger after insert on public.account_stages
for each row when (new.stage_order=1) execute function public.place_after_first_stage();

-- 7. Existing stage functions, corrected.
-- The start of a stage can move earlier too, back to the start of the previous one.
create or replace function public.update_active_stage(p_account_id uuid,p_data jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_active public.account_stages; v_previous public.account_stages; v_at timestamp := (p_data->>'startedAt')::timestamp;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  if not public.stage_rules_ok(p_data) then raise sqlstate '22023' using message='Invalid stage rules'; end if;
  select * into v_active from public.account_stages where account_id=p_account_id and user_id=auth.uid() and ended_at is null;
  if not found then raise sqlstate 'P0002' using message='Active stage not found'; end if;
  select * into v_previous from public.account_stages where account_id=p_account_id and user_id=auth.uid() and stage_order=v_active.stage_order-1;
  if v_previous.id is not null and v_at < v_previous.started_at then raise sqlstate '22023' using message='The stage cannot start before the previous one'; end if;
  -- The previous stage still ends exactly where this one starts.
  if v_previous.id is not null then update public.account_stages set ended_at=v_at where id=v_previous.id; end if;
  update public.account_stages set started_at=v_at,starting_balance=(p_data->>'startingBalance')::numeric,
    profit_target_pct=nullif(p_data->>'profitTargetPct','')::numeric,max_loss_pct=(p_data->>'maxLossPct')::numeric,
    daily_loss_pct=nullif(p_data->>'dailyLossPct','')::numeric,drawdown_type=coalesce(p_data->>'drawdownType','static'),
    profit_split_pct=nullif(p_data->>'profitSplitPct','')::numeric
  where id=v_active.id;
  return v_active.id;
end $$;
create or replace function public.undo_last_stage(p_account_id uuid)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_active public.account_stages; v_previous public.account_stages;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  perform 1 from public.trading_accounts where id=p_account_id and user_id=auth.uid() for update;
  if not found then raise sqlstate 'P0002' using message='Account not found'; end if;
  select * into v_active from public.account_stages where account_id=p_account_id and user_id=auth.uid() and ended_at is null;
  if not found or v_active.stage_order=1 then raise sqlstate '22023' using message='There is no stage change to undo'; end if;
  if exists(select 1 from public.withdrawals where stage_id=v_active.id) then raise sqlstate '22023' using message='Delete this stage''s withdrawals first'; end if;
  delete from public.account_stages where id=v_active.id;
  update public.account_stages set ended_at=null,ends_at=null,ended_by_trade_id=null where account_id=p_account_id and user_id=auth.uid() and stage_order=v_active.stage_order-1
    returning * into v_previous;
  perform public.sync_account_type_from_stage(p_account_id,v_previous.stage);
  perform public.place_unplaced_trades(p_account_id);
  return v_previous.id;
end $$;

-- 8. One entry point for every boundary change: preview, then confirm exactly what was previewed.
--    p_action: start | transition | edit | undo. p_data.boundaryTradeId picks the trade that ended the
--    previous phase; without it, p_data.startedAt is the user's local date and time.
--    Not confirmed: everything is applied, read and rolled back, so the preview can't differ from the result.
--    p_keep: trades the user wants to leave in the phase they are in.
create function public.change_account_phase(p_account_id uuid,p_action text,p_data jsonb,p_confirm boolean default false,p_keep uuid[] default '{}',p_token text default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_zone text; v_trade public.trades; v_trade_id uuid := nullif(p_data->>'boundaryTradeId','')::uuid; v_at timestamptz; v_data jsonb := coalesce(p_data,'{}'::jsonb);
  v_active public.account_stages; v_before jsonb; v_stages_before jsonb; v_stages_after jsonb; v_moves jsonb; v_review integer; v_token text; v_result jsonb; v_moved jsonb;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  perform 1 from public.trading_accounts where id=p_account_id and user_id=auth.uid() for update;
  if not found then raise sqlstate 'P0002' using message='Account not found'; end if;
  if p_action not in ('start','transition','edit','undo') then raise sqlstate '22023' using message='Invalid phase change'; end if;
  v_zone := public.user_zone(auth.uid());

  if p_action<>'undo' then
    if v_trade_id is not null then
      if p_action='start' then raise sqlstate '22023' using message='The first stage starts at a date and time'; end if;
      select * into v_trade from public.trades where id=v_trade_id and "accountId"=p_account_id and user_id=auth.uid();
      if not found then raise sqlstate 'P0002' using message='Operation not found in this account'; end if;
      v_at := coalesce(v_trade."closedAt",v_trade."openedAt");
      if v_trade.pnl is null or v_at is null then raise sqlstate '22023' using message='Choose a closed operation with a date and time'; end if;
      v_data := v_data || jsonb_build_object('startedAt',public.utc_to_local(v_at,v_zone)::text);
    elsif p_action='edit' and (nullif(v_data->>'startedAt','') is null or exists(select 1 from public.account_stages
        where account_id=p_account_id and ended_at is null and started_at=(v_data->>'startedAt')::timestamp)) then
      -- Only the rules change: the exact boundary and the trade that set it stay.
      select * into v_active from public.account_stages where account_id=p_account_id and ended_at is null;
      v_at := v_active.starts_at;v_trade_id := v_active.started_after_trade_id;
      v_data := v_data || jsonb_build_object('startedAt',v_active.started_at::text);
    else
      if nullif(v_data->>'startedAt','') is null then raise sqlstate '22023' using message='Choose the operation or a date and time'; end if;
      v_at := public.local_to_utc((v_data->>'startedAt')::timestamp,v_zone);
    end if;
  end if;

  select coalesce(jsonb_object_agg(t.id,jsonb_build_object('stageId',s.id,'stage',s.stage,'status',t."phaseStatus")),'{}'::jsonb) into v_before
    from public.trades t join public.account_stages s on s.id=t."phaseId" where t."accountId"=p_account_id;
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'stage',stage,'order',stage_order,'startsAt',starts_at,'endsAt',ends_at,'endedByTradeId',ended_by_trade_id) order by stage_order),'[]'::jsonb)
    into v_stages_before from public.account_stages where account_id=p_account_id;

  begin
    if p_action='start' then perform public.start_account_stages(p_account_id,v_data);
    elsif p_action='transition' then perform public.transition_account_stage(p_account_id,v_data);
    elsif p_action='edit' then perform public.update_active_stage(p_account_id,v_data);
    else perform public.undo_last_stage(p_account_id);
    end if;
    select * into v_active from public.account_stages where account_id=p_account_id and ended_at is null;
    if p_action<>'undo' then
      update public.account_stages set starts_at=v_at,started_after_trade_id=v_trade_id,boundary_zone=v_zone where id=v_active.id;
      update public.account_stages set ends_at=v_at,ended_by_trade_id=v_trade_id where account_id=p_account_id and stage_order=v_active.stage_order-1;
    end if;
    -- Trades the user placed by hand stay where they are.
    update public.trades t set "phaseId"=r.stage_id,"phaseStatus"=case when r.certain then 'auto' else 'review' end
      from (select x.id,p.stage_id,p.certain from public.trades x cross join lateral public.phase_of_trade(x) p where x."accountId"=p_account_id and x."phaseStatus"<>'manual') r
      where t.id=r.id and (t."phaseId",t."phaseStatus") is distinct from (r.stage_id,case when r.certain then 'auto' else 'review' end);

    select coalesce(jsonb_agg(jsonb_build_object('tradeId',t.id,'sequence',t.sequence,'symbol',t.symbol,'direction',t.direction,'pnl',t.pnl::text,
        'date',t.date,'time',t."tradeTime",'at',coalesce(t."closedAt",t."openedAt"),'closeKnown',t."closedAt" is not null,'savedAt',t.created_at,
        'futureDated',coalesce(t."openedAt">t.created_at+interval '1 hour',false),'certain',t."phaseStatus"<>'review',
        'from',v_before->t.id::text->>'stage','fromId',v_before->t.id::text->>'stageId','to',s.stage,'toId',s.id,
        'canKeep',exists(select 1 from public.account_stages k where k.id=(v_before->t.id::text->>'stageId')::uuid))
        order by coalesce(t."closedAt",t."openedAt",public.local_to_utc(t.date::timestamp,v_zone)) desc nulls last,t.sequence desc),'[]'::jsonb)
      into v_moves from public.trades t join public.account_stages s on s.id=t."phaseId"
      where t."accountId"=p_account_id and v_before ? t.id::text and v_before->t.id::text->>'stageId' is distinct from s.id::text;
    select count(*) into v_review from public.trades where "accountId"=p_account_id and "phaseStatus"='review';
    -- The new stage's id is random, so the fingerprint uses its name.
    v_token := md5(concat_ws('|',p_action,v_data->>'stage',v_at::text,v_trade_id::text,
      (select string_agg(concat_ws(':',m->>'tradeId',m->>'from',m->>'to'),',' order by m->>'tradeId') from jsonb_array_elements(v_moves) m)));
    v_result := jsonb_build_object('token',v_token,'moves',v_moves,'review',v_review,'boundaryAt',v_at,'zone',v_zone,'saved',p_confirm,'stageId',v_active.id);

    if not p_confirm then raise exception using errcode='PV001',message='preview'; end if;
    if p_token is distinct from v_token then raise sqlstate 'PT409' using message='Your operations changed since the preview. Review it again.'; end if;
    update public.trades t set "phaseId"=(v_before->t.id::text->>'stageId')::uuid,"phaseStatus"='manual'
      where t."accountId"=p_account_id and t.id=any(coalesce(p_keep,'{}')) and t.id in (select (m->>'tradeId')::uuid from jsonb_array_elements(v_moves) m where (m->>'canKeep')::boolean);
    select coalesce(jsonb_agg(jsonb_build_object('tradeId',m->>'tradeId','from',m->>'from','to',m->>'to')),'[]'::jsonb) into v_moved
      from jsonb_array_elements(v_moves) m where not ((m->>'tradeId')::uuid=any(coalesce(p_keep,'{}')) and (m->>'canKeep')::boolean);
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'stage',stage,'order',stage_order,'startsAt',starts_at,'endsAt',ends_at,'endedByTradeId',ended_by_trade_id) order by stage_order),'[]'::jsonb)
      into v_stages_after from public.account_stages where account_id=p_account_id;
    insert into public.phase_changes(user_id,account_id,action,before,after,moved) values(auth.uid(),p_account_id,p_action,v_stages_before,v_stages_after,v_moved);
    v_result := v_result || jsonb_build_object('moved',jsonb_array_length(v_moved));
  exception when sqlstate 'PV001' then null;
  end;
  return v_result;
end $$;
revoke all on function public.change_account_phase(uuid,text,jsonb,boolean,uuid[],text) from public,anon;
grant execute on function public.change_account_phase(uuid,text,jsonb,boolean,uuid[],text) to authenticated;

-- Move one trade by hand, or confirm the phase it is in. It then stays there through boundary changes.
create function public.move_trade_to_phase(p_trade_id uuid,p_stage_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_trade public.trades; v_from text; v_to text;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  select * into v_trade from public.trades where id=p_trade_id and user_id=auth.uid() for update;
  if not found then raise sqlstate 'P0002' using message='Operation not found'; end if;
  select stage into v_to from public.account_stages where id=p_stage_id and account_id=v_trade."accountId" and user_id=auth.uid();
  if v_to is null then raise sqlstate '22023' using message='Choose a phase of this account'; end if;
  select stage into v_from from public.account_stages where id=v_trade."phaseId";
  update public.trades set "phaseId"=p_stage_id,"phaseStatus"='manual' where id=p_trade_id;
  insert into public.phase_changes(user_id,account_id,action,moved) values(auth.uid(),v_trade."accountId",'move',
    jsonb_build_array(jsonb_build_object('tradeId',p_trade_id,'from',v_from,'to',v_to)));
  return jsonb_build_object('tradeId',p_trade_id,'from',v_from,'to',v_to);
end $$;
revoke all on function public.move_trade_to_phase(uuid,uuid) from public,anon;
grant execute on function public.move_trade_to_phase(uuid,uuid) to authenticated;

-- 9. Imports keep the file's closing time (to the second) instead of only the rounded duration.
create or replace function public.commit_import_batch(p_job uuid,p_limit integer default 150)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_job public.import_jobs; v_row record; v_saved jsonb; v_id uuid; v_done integer := 0; v_left integer; v_closed timestamp; v_zone text;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  select * into v_job from public.import_jobs where id=p_job and user_id=auth.uid() for update;
  if v_job.id is null then raise sqlstate 'P0002' using message='Import not found'; end if;
  if v_job.status not in ('ready','importing') then raise sqlstate '22023' using message='This import cannot be imported now'; end if;
  update public.import_jobs set status='importing' where id=p_job;
  v_zone := public.user_zone(auth.uid());
  for v_row in select row_index,mapped from public.import_rows
    where job_id=p_job and user_id=auth.uid() and status='ready' and trade_id is null and mapped ? 'shared'
    order by row_index limit least(greatest(p_limit,1),500)
  loop
    v_saved := public.save_trade_idea(v_row.mapped->'shared',v_row.mapped->'executions');
    v_closed := nullif(v_row.mapped->'shared'->>'closedAt','')::timestamp;
    if v_closed is not null then
      update public.trades set "closedAt"=public.local_to_utc(v_closed,v_zone)
        where user_id=auth.uid() and pnl is not null and id in (select (x->>'id')::uuid from jsonb_array_elements(v_saved) x);
    end if;
    v_id := (v_saved->0->>'id')::uuid;
    update public.import_rows set trade_id=v_id,trade_version=(select version from public.trades where id=v_id)
      where job_id=p_job and row_index=v_row.row_index;
    v_done := v_done+1;
  end loop;
  select count(*) into v_left from public.import_rows where job_id=p_job and status='ready' and trade_id is null and mapped ? 'shared';
  if v_left=0 then
    update public.import_jobs set status='imported',imported_at=now(),undo_until=now()+interval '7 days' where id=p_job;
  end if;
  return jsonb_build_object('imported',v_done,'remaining',v_left);
end $$;

-- 10. Read views: the new columns are appended.
create or replace view public.trade_records with (security_invoker=true) as
select id,user_id,"accountId",sequence,date,symbol,"riskPercent"::text,"rewardRisk"::text,
  duration,pnl::text,notes,feelings,"evidenceUrl",strategy,direction,session,tags,"sourceRow",version,
  "setupGrade",mindset,"evidencePath","additionalEvidenceUrls","additionalEvidencePaths",
  "tradeTime","grossPnl"::text,commission::text,"ideaId",
  "entryPrice"::text,"stopPrice"::text,"targetPrice"::text,lots::text,"sessionId",
  "instrumentId","exitPrice"::text,
  "openedAt","closedAt","phaseId","phaseStatus",created_at as "savedAt"
from public.trades;
create or replace view public.account_stage_records with (security_invoker=true) as
select id,account_id,user_id,stage,stage_order,started_at::text,ended_at::text,starting_balance::text,
  profit_target_pct::text,max_loss_pct::text,daily_loss_pct::text,drawdown_type,profit_split_pct::text,template_id,note,
  starts_at,ends_at,boundary_zone,started_after_trade_id,ended_by_trade_id
from public.account_stages;
