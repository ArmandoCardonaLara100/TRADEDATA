-- Spec 0.3 and 0.4 (December 16 fixes). Additive; no trade, account or stage is deleted.
--  * "Dejar de seguir etapas": an account's stages are archived, never deleted. Archived stages (and their
--    withdrawals) are hidden from every user query by the row-level policies, so no function can use them.
--    Trades lose their phase (it is kept in phase_changes) and the account returns to the type the user picks,
--    by default the one it had before its stages were tracked.
--  * "typeBeforeStages": the account type when its first stage was created (recorded from now on).
--  * The pass and burn pickers accept only a trade of the phase that ends.
-- Safe to run twice.

-- 1. Columns.
alter table public.account_stages add column if not exists archived_at timestamptz;
alter table public.withdrawals add column if not exists archived_at timestamptz;
alter table public.trading_accounts add column if not exists "typeBeforeStages" text
  check ("typeBeforeStages" is null or "typeBeforeStages" in ('challenge','funded','own_capital','demo','unclassified'));

-- 2. Uniqueness applies to stages in use; archived ones keep their numbers.
alter table public.account_stages drop constraint if exists account_stages_account_id_stage_order_key;
create unique index if not exists account_stages_order_live on public.account_stages(account_id,stage_order) where archived_at is null;
drop index if exists public.account_stages_one_active;
create unique index if not exists account_stages_one_active_live on public.account_stages(account_id) where ended_at is null and archived_at is null;

-- 3. Archived rows are invisible to the user and can't be changed.
drop policy if exists own_records on public.account_stages;
drop policy if exists own_live_read on public.account_stages;
drop policy if exists own_live_add on public.account_stages;
drop policy if exists own_live_change on public.account_stages;
drop policy if exists own_live_remove on public.account_stages;
create policy own_live_read on public.account_stages for select to authenticated using ((select auth.uid())=user_id and archived_at is null);
create policy own_live_add on public.account_stages for insert to authenticated with check ((select auth.uid())=user_id and archived_at is null);
create policy own_live_change on public.account_stages for update to authenticated using ((select auth.uid())=user_id and archived_at is null) with check ((select auth.uid())=user_id);
create policy own_live_remove on public.account_stages for delete to authenticated using ((select auth.uid())=user_id and archived_at is null);
drop policy if exists own_records on public.withdrawals;
drop policy if exists own_live_read on public.withdrawals;
drop policy if exists own_live_add on public.withdrawals;
drop policy if exists own_live_change on public.withdrawals;
drop policy if exists own_live_remove on public.withdrawals;
create policy own_live_read on public.withdrawals for select to authenticated using ((select auth.uid())=user_id and archived_at is null);
create policy own_live_add on public.withdrawals for insert to authenticated with check ((select auth.uid())=user_id and archived_at is null);
create policy own_live_change on public.withdrawals for update to authenticated using ((select auth.uid())=user_id and archived_at is null) with check ((select auth.uid())=user_id);
create policy own_live_remove on public.withdrawals for delete to authenticated using ((select auth.uid())=user_id and archived_at is null);

-- 4. The type an account had before its first stage, recorded when that stage is created.
create or replace function public.record_type_before_stages() returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  update public.trading_accounts set "typeBeforeStages"=coalesce("accountType",'unclassified') where id=new.account_id;
  return null;
end $$;
revoke all on function public.record_type_before_stages() from public,anon,authenticated;
drop trigger if exists record_type_before_stages_trigger on public.account_stages;
-- Named to run before the trigger that places trades; both only read the account's type.
create trigger record_type_before_stages_trigger after insert on public.account_stages
for each row when (new.stage_order=1) execute function public.record_type_before_stages();

-- 5. Stop tracking stages.
do $$
declare v_name text;
begin
  select conname into v_name from pg_constraint where conrelid='public.phase_changes'::regclass and contype='c' and pg_get_constraintdef(oid) like '%action%' and pg_get_constraintdef(oid) not like '%stop%';
  if v_name is not null then
    execute format('alter table public.phase_changes drop constraint %I',v_name);
    alter table public.phase_changes add constraint phase_changes_action_check check (action in ('start','transition','edit','undo','move','confirm','exclude','include','account','confirm_boundary','stop'));
  end if;
end $$;
-- Archiving writes rows the user can no longer read afterwards, which row-level security forbids for the user
-- role. So this one function runs as its owner; every statement is limited to the caller's own rows.
create or replace function public.stop_tracking_stages(p_account_id uuid,p_type text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_stages jsonb; v_moved jsonb; v_phase integer; v_now timestamp; v_kept integer;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  perform 1 from public.trading_accounts where id=p_account_id and user_id=auth.uid() for update;
  if not found then raise sqlstate 'P0002' using message='Account not found'; end if;
  if p_type is null or p_type not in ('challenge','funded','own_capital','demo','unclassified') then raise sqlstate '22023' using message='Choose the account type'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'stage',stage,'order',stage_order,'startedAt',started_at,'endedAt',ended_at,'startsAt',starts_at,'endsAt',ends_at,'endedByTradeId',ended_by_trade_id) order by stage_order),'[]'::jsonb),
    max(case when stage ~ '^phase_' then substring(stage from 7)::integer end)
    into v_stages,v_phase from public.account_stages where account_id=p_account_id and user_id=auth.uid() and archived_at is null;
  if jsonb_array_length(v_stages)=0 then raise sqlstate '22023' using message='This account does not track stages'; end if;
  -- Every trade's phase, kept in the history before it is cleared.
  select coalesce(jsonb_agg(jsonb_build_object('tradeId',t.id,'from',s.stage,'status',t."phaseStatus")),'[]'::jsonb) into v_moved
    from public.trades t left join public.account_stages s on s.id=t."phaseId" where t."accountId"=p_account_id and t.user_id=auth.uid() and (t."phaseId" is not null or t."phaseStatus"<>'auto');
  insert into public.phase_changes(user_id,account_id,action,before,after,moved) values(auth.uid(),p_account_id,'stop',v_stages,jsonb_build_object('accountType',p_type),v_moved);
  update public.trades set "phaseId"=null,"phaseStatus"='auto',"phaseReview"=null where "accountId"=p_account_id and user_id=auth.uid() and ("phaseId" is not null or "phaseStatus"<>'auto' or "phaseReview" is not null);
  v_now := public.utc_to_local(now(),public.user_zone(auth.uid()));
  update public.account_stages set ended_at=greatest(started_at,v_now) where account_id=p_account_id and user_id=auth.uid() and ended_at is null and archived_at is null;
  update public.withdrawals set archived_at=now() where account_id=p_account_id and user_id=auth.uid() and archived_at is null;
  update public.account_stages set archived_at=now() where account_id=p_account_id and user_id=auth.uid() and archived_at is null;
  update public.trading_accounts set "accountType"=nullif(p_type,'unclassified'),
    "currentPhase"=case when p_type='challenge' then coalesce(v_phase,1) end,"typeBeforeStages"=null
    where id=p_account_id and user_id=auth.uid();
  select count(*)::int into v_kept from public.trades where "accountId"=p_account_id and user_id=auth.uid();
  return jsonb_build_object('accountId',p_account_id,'accountType',p_type,'trades',v_kept);
end $$;
revoke all on function public.stop_tracking_stages(uuid,text) from public,anon;
grant execute on function public.stop_tracking_stages(uuid,text) to authenticated;

-- 6. Pickers: only a trade of the phase that ends.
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
      -- Only a trade of the phase that ends can end it (spec 0.3). Correcting a boundary may pick either side of it.
      select * into v_active from public.account_stages where account_id=p_account_id and ended_at is null;
      if p_action='transition' and v_trade."phaseId" is distinct from v_active.id then
        raise sqlstate '22023' using message='Choose a trade from the current phase';
      end if;
      if p_action='edit' and v_trade."phaseId" is distinct from v_active.id and v_trade."phaseId" is distinct from
         (select id from public.account_stages where account_id=p_account_id and stage_order=v_active.stage_order-1) then
        raise sqlstate '22023' using message='Choose a trade from the current phase';
      end if;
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

-- 7. Read view: the type before stages, for the "Dejar de seguir etapas" dialog.
create or replace view public.account_records with (security_invoker=true) as
select id,user_id,name,currency,"initialBalance"::text,"breakEvenBand"::text,
  "sourceSheet","sourceHash","baselineBreakEven","riskMetric",last_sequence,"createdAt",
  "accountType","currentPhase",color,"defaultRiskPercent"::text,"typeBeforeStages"
from public.trading_accounts;
