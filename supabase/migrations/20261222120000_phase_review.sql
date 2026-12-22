-- Funded phases, follow-up (spec C8–C10). Additive: no trade changes phase here.
--  * "phaseReview": trades on the day a phase boundary falls are listed for the user to confirm (C10).
--  * 'excluded': a trade after the burn taken out of the funded record. It stays in the journal, under its
--    account, but counts in no phase, rule or funded-account view (C8, "Eliminar del registro de esta cuenta").
--  * move_trade_to_account: a trade after the burn moved to another of the user's accounts (C8).
--  * needs_zone_review: a boundary saved while the user's time zone was never set (C3, C10).
-- Safe to run twice: every statement checks what is already there.

-- 1. Columns and allowed values.
alter table public.trades add column if not exists "phaseReview" text check ("phaseReview" is null or "phaseReview" in ('boundary_day'));
alter table public.account_stages add column if not exists needs_zone_review boolean not null default false;
do $$
declare v_name text;
begin
  select conname into v_name from pg_constraint where conrelid='public.trades'::regclass and contype='c' and pg_get_constraintdef(oid) like '%"phaseStatus"%' and pg_get_constraintdef(oid) not like '%excluded%';
  if v_name is not null then
    execute format('alter table public.trades drop constraint %I',v_name);
    alter table public.trades add constraint trades_phase_status_check check ("phaseStatus" in ('auto','manual','review','excluded'));
  end if;
  select conname into v_name from pg_constraint where conrelid='public.phase_changes'::regclass and contype='c' and pg_get_constraintdef(oid) like '%action%' and pg_get_constraintdef(oid) not like '%exclude%';
  if v_name is not null then
    execute format('alter table public.phase_changes drop constraint %I',v_name);
    alter table public.phase_changes add constraint phase_changes_action_check check (action in ('start','transition','edit','undo','move','confirm','exclude','include','account','confirm_boundary'));
  end if;
end $$;
create index if not exists trades_phase_review_day on public.trades(user_id,"accountId") where "phaseReview" is not null;

-- 2. Existing data, flagged only (never moved).
-- Every trade whose closing day (else its recorded day), in the boundary's zone, is the day a later phase began,
-- except the trade the user chose as the one that ended a phase: its phase is already certain.
update public.trades t set "phaseReview"='boundary_day'
where t."phaseReview" is null and t."phaseStatus" in ('auto','review')
  and not exists(select 1 from public.account_stages e where e.ended_by_trade_id=t.id)
  and exists(select 1 from public.account_stages s where s.account_id=t."accountId" and s.stage_order>1
    and coalesce(public.utc_to_local(t."closedAt",s.boundary_zone)::date,t.date)=public.utc_to_local(s.starts_at,s.boundary_zone)::date);
-- Boundaries whose time was read in UTC because the user never saved a time zone.
update public.account_stages s set needs_zone_review=true
where not s.needs_zone_review and s.stage_order>1 and coalesce(s.boundary_zone,'UTC')='UTC'
  and coalesce((select p.timezone from public.preferences p where p.user_id=s.user_id),'UTC')='UTC';

-- 3. Trades outside the funded record are never placed back automatically.
create or replace function public.place_trade_in_phase() returns trigger language plpgsql security invoker set search_path = '' as $$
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
  if new."phaseStatus" in ('manual','excluded') and not v_new then return new; end if;
  select * into v_place from public.phase_of_trade(new);
  if v_new or new."phaseId" is null then
    new."phaseId" := v_place.stage_id;new."phaseStatus" := case when v_place.stage_id is null or v_place.certain then 'auto' else 'review' end;
  else
    -- An edited trade is never moved silently: it waits for the user to confirm.
    new."phaseStatus" := case when v_place.stage_id=new."phaseId" and v_place.certain then 'auto' else 'review' end;
  end if;
  return new;
end $$;
create or replace function public.place_unplaced_trades(p_account uuid) returns void language sql security invoker set search_path = '' as $$
  update public.trades t set "phaseId"=r.stage_id,"phaseStatus"=case when r.certain then 'auto' else 'review' end
  from (select x.id,p.stage_id,p.certain from public.trades x cross join lateral public.phase_of_trade(x) p
        where x."accountId"=p_account and x."phaseId" is null and x."phaseStatus"<>'excluded') r
  where t.id=r.id and r.stage_id is not null
$$;
create or replace function public.change_account_phase(p_account_id uuid,p_action text,p_data jsonb,p_confirm boolean default false,p_keep uuid[] default '{}',p_token text default null)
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
      from (select x.id,p.stage_id,p.certain from public.trades x cross join lateral public.phase_of_trade(x) p where x."accountId"=p_account_id and x."phaseStatus" not in ('manual','excluded')) r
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

-- 4. Where the rule would put each trade, for the review card (nothing is saved).
create or replace function public.phase_proposals(p_account_id uuid)
returns table(trade_id uuid,stage_id uuid,certain boolean) language sql stable security invoker set search_path = '' as $$
  select t.id,p.stage_id,p.certain from public.trades t cross join lateral public.phase_of_trade(t) p
  where t."accountId"=p_account_id and t.user_id=auth.uid()
$$;
revoke all on function public.phase_proposals(uuid) from public,anon;
grant execute on function public.phase_proposals(uuid) to authenticated;

-- 5. Confirming a trade's phase (same or another one) also clears its boundary-day flag.
create or replace function public.move_trade_to_phase(p_trade_id uuid,p_stage_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_trade public.trades; v_from text; v_to text;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  select * into v_trade from public.trades where id=p_trade_id and user_id=auth.uid() for update;
  if not found then raise sqlstate 'P0002' using message='Operation not found'; end if;
  select stage into v_to from public.account_stages where id=p_stage_id and account_id=v_trade."accountId" and user_id=auth.uid();
  if v_to is null then raise sqlstate '22023' using message='Choose a phase of this account'; end if;
  select stage into v_from from public.account_stages where id=v_trade."phaseId";
  update public.trades set "phaseId"=p_stage_id,"phaseStatus"='manual',"phaseReview"=null where id=p_trade_id;
  insert into public.phase_changes(user_id,account_id,action,moved) values(auth.uid(),v_trade."accountId",case when v_trade."phaseId"=p_stage_id then 'confirm' else 'move' end,
    jsonb_build_array(jsonb_build_object('tradeId',p_trade_id,'from',v_from,'to',v_to)));
  return jsonb_build_object('tradeId',p_trade_id,'from',v_from,'to',v_to);
end $$;

-- 6. After the burn: take a trade out of the funded record, or put it back.
create or replace function public.set_trade_excluded(p_trade_id uuid,p_excluded boolean)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_trade public.trades; v_stage text; v_place record; v_to text;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  select * into v_trade from public.trades where id=p_trade_id and user_id=auth.uid() for update;
  if not found then raise sqlstate 'P0002' using message='Operation not found'; end if;
  select stage into v_stage from public.account_stages where id=v_trade."phaseId";
  if p_excluded then
    if v_trade."phaseStatus"='excluded' then return jsonb_build_object('tradeId',p_trade_id,'excluded',true); end if;
    if v_stage is distinct from 'breached' then raise sqlstate '22023' using message='Only trades after the burn can leave the funded record'; end if;
    update public.trades set "phaseId"=null,"phaseStatus"='excluded',"phaseReview"=null where id=p_trade_id;
  else
    if v_trade."phaseStatus"<>'excluded' then return jsonb_build_object('tradeId',p_trade_id,'excluded',false); end if;
    select * into v_place from public.phase_of_trade(v_trade);
    update public.trades set "phaseId"=v_place.stage_id,"phaseStatus"=case when v_place.certain then 'auto' else 'review' end where id=p_trade_id;
    select stage into v_to from public.account_stages where id=v_place.stage_id;
  end if;
  insert into public.phase_changes(user_id,account_id,action,moved) values(auth.uid(),v_trade."accountId",case when p_excluded then 'exclude' else 'include' end,
    jsonb_build_array(jsonb_build_object('tradeId',p_trade_id,'from',v_stage,'to',v_to)));
  return jsonb_build_object('tradeId',p_trade_id,'excluded',p_excluded);
end $$;
revoke all on function public.set_trade_excluded(uuid,boolean) from public,anon;
grant execute on function public.set_trade_excluded(uuid,boolean) to authenticated;

-- 7. After the burn: move a trade to another of the user's accounts. Notes, images and prices go with it;
--    it takes the next number there and the phase the rule gives it in that account.
create or replace function public.move_trade_to_account(p_trade_id uuid,p_account_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_trade public.trades; v_stage text; v_n integer; v_target text;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  select * into v_trade from public.trades where id=p_trade_id and user_id=auth.uid() for update;
  if not found then raise sqlstate 'P0002' using message='Operation not found'; end if;
  select name into v_target from public.trading_accounts where id=p_account_id and user_id=auth.uid() for update;
  if v_target is null then raise sqlstate 'P0002' using message='Account not found'; end if;
  if p_account_id=v_trade."accountId" then raise sqlstate '22023' using message='Choose another account'; end if;
  select stage into v_stage from public.account_stages where id=v_trade."phaseId";
  if v_stage is distinct from 'breached' and v_trade."phaseStatus"<>'excluded' then raise sqlstate '22023' using message='Only trades after the burn can be moved to another account'; end if;
  if exists(select 1 from public.trades where "ideaId"=v_trade."ideaId" and "accountId"=p_account_id) then raise sqlstate '22023' using message='This trade is already in that account'; end if;
  -- A phase boundary never points at a trade of another account.
  update public.account_stages set ended_by_trade_id=null where ended_by_trade_id=p_trade_id;
  update public.account_stages set started_after_trade_id=null where started_after_trade_id=p_trade_id;
  update public.trading_accounts set last_sequence=greatest(last_sequence,coalesce((select max(sequence) from public.trades where "accountId"=p_account_id),0))+1
    where id=p_account_id returning last_sequence into v_n;
  -- version+1: it was edited, so undoing its import keeps it.
  update public.trades set "accountId"=p_account_id,sequence=v_n,"phaseId"=null,"phaseStatus"='auto',"phaseReview"=null,version=version+1,updated_at=now() where id=p_trade_id;
  insert into public.phase_changes(user_id,account_id,action,moved) values(auth.uid(),v_trade."accountId",'account',
    jsonb_build_array(jsonb_build_object('tradeId',p_trade_id,'from',v_stage,'to',v_target,'sequence',v_n)));
  return jsonb_build_object('tradeId',p_trade_id,'accountId',p_account_id,'sequence',v_n);
end $$;
revoke all on function public.move_trade_to_account(uuid,uuid) from public,anon;
grant execute on function public.move_trade_to_account(uuid,uuid) to authenticated;

-- 8. The user confirms a boundary that was read without their time zone.
create or replace function public.confirm_phase_boundary(p_stage_id uuid)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_account uuid;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  update public.account_stages set needs_zone_review=false where id=p_stage_id and user_id=auth.uid() returning account_id into v_account;
  if v_account is null then raise sqlstate 'P0002' using message='Stage not found'; end if;
  insert into public.phase_changes(user_id,account_id,action) values(auth.uid(),v_account,'confirm_boundary');
  return p_stage_id;
end $$;
revoke all on function public.confirm_phase_boundary(uuid) from public,anon;
grant execute on function public.confirm_phase_boundary(uuid) to authenticated;
-- A boundary the user sets again is theirs: the flag goes.
create or replace function public.clear_zone_review() returns trigger language plpgsql security invoker set search_path = '' as $$
begin if new.starts_at is distinct from old.starts_at then new.needs_zone_review := false; end if; return new; end $$;
revoke all on function public.clear_zone_review() from public,anon,authenticated;
drop trigger if exists clear_zone_review_trigger on public.account_stages;
create trigger clear_zone_review_trigger before update of starts_at on public.account_stages for each row execute function public.clear_zone_review();

-- 9. Read views: new columns appended.
create or replace view public.trade_records with (security_invoker=true) as
select id,user_id,"accountId",sequence,date,symbol,"riskPercent"::text,"rewardRisk"::text,
  duration,pnl::text,notes,feelings,"evidenceUrl",strategy,direction,session,tags,"sourceRow",version,
  "setupGrade",mindset,"evidencePath","additionalEvidenceUrls","additionalEvidencePaths",
  "tradeTime","grossPnl"::text,commission::text,"ideaId",
  "entryPrice"::text,"stopPrice"::text,"targetPrice"::text,lots::text,"sessionId",
  "instrumentId","exitPrice"::text,
  "openedAt","closedAt","phaseId","phaseStatus",created_at as "savedAt","phaseReview"
from public.trades;
create or replace view public.account_stage_records with (security_invoker=true) as
select id,account_id,user_id,stage,stage_order,started_at::text,ended_at::text,starting_balance::text,
  profit_target_pct::text,max_loss_pct::text,daily_loss_pct::text,drawdown_type,profit_split_pct::text,template_id,note,
  starts_at,ends_at,boundary_zone,started_after_trade_id,ended_by_trade_id,needs_zone_review
from public.account_stages;
