-- Phase 2: account stages and withdrawals.
-- Additive only. Each existing challenge or funded account gets one active
-- stage built from its current rules. Trades are never moved: a trade
-- belongs to the stage whose window contains its date and time.

-- 1. Reference rules by firm. Suggestions only; users edit every value.
create table public.firm_templates (
  id text primary key check (id ~ '^[a-z0-9-]{2,60}$'),
  firm text not null,
  program text not null,
  phases jsonb not null check (jsonb_typeof(phases)='array'),
  funded jsonb not null check (jsonb_typeof(funded)='object'),
  note text not null default '',
  sort_order integer not null default 0
);
alter table public.firm_templates enable row level security;
create policy read_templates on public.firm_templates for select to authenticated using (true);
revoke all on public.firm_templates from public,anon;
grant select on public.firm_templates to authenticated;
insert into public.firm_templates(id,firm,program,phases,funded,note,sort_order) values
 ('fundednext-stellar-2-step','FundedNext','Stellar 2-Step',
  '[{"profitTargetPct":8,"maxLossPct":10,"dailyLossPct":5,"drawdownType":"static"},{"profitTargetPct":5,"maxLossPct":10,"dailyLossPct":5,"drawdownType":"static"}]',
  '{"profitTargetPct":null,"maxLossPct":10,"dailyLossPct":5,"drawdownType":"static","profitSplitPct":80,"resetsBalance":true}',
  'Reference values. Firms change their rules; confirm them in your dashboard.',1),
 ('ftmo-2-step','FTMO','2-Step Challenge',
  '[{"profitTargetPct":10,"maxLossPct":10,"dailyLossPct":5,"drawdownType":"static"},{"profitTargetPct":5,"maxLossPct":10,"dailyLossPct":5,"drawdownType":"static"}]',
  '{"profitTargetPct":null,"maxLossPct":10,"dailyLossPct":5,"drawdownType":"static","profitSplitPct":80,"resetsBalance":false}',
  'Reference values. Firms change their rules; confirm them in your dashboard.',2);

-- 2. Stages: one row per period with its own starting balance and rules.
-- started_at / ended_at are wall-clock times, like trade date + time.
create table public.account_stages (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  stage text not null check (stage ~ '^phase_([1-9]|1[0-9]|20)$' or stage in ('funded','breached')),
  stage_order integer not null check (stage_order > 0),
  started_at timestamp not null,
  ended_at timestamp,
  starting_balance numeric(24,8) not null check (starting_balance > 0 and starting_balance <= 1e12),
  profit_target_pct numeric(12,8) check (profit_target_pct is null or (profit_target_pct > 0 and profit_target_pct <= 100)),
  max_loss_pct numeric(12,8) not null check (max_loss_pct > 0 and max_loss_pct <= 100),
  daily_loss_pct numeric(12,8) check (daily_loss_pct is null or (daily_loss_pct > 0 and daily_loss_pct <= 100)),
  drawdown_type text not null default 'static' check (drawdown_type in ('static','trailing')),
  profit_split_pct numeric(12,8) check (profit_split_pct is null or (profit_split_pct > 0 and profit_split_pct <= 100)),
  template_id text references public.firm_templates(id) on delete set null,
  note text not null default '' check (length(note) <= 500),
  created_at timestamptz not null default now(),
  check (ended_at is null or ended_at >= started_at),
  check (daily_loss_pct is null or daily_loss_pct <= max_loss_pct),
  unique(id,user_id),
  unique(account_id,stage_order),
  foreign key (account_id,user_id) references public.trading_accounts(id,user_id) on delete cascade
);
create unique index account_stages_one_active on public.account_stages(account_id) where ended_at is null;
create index account_stages_owner on public.account_stages(user_id,account_id);

-- 3. Withdrawals, always inside a funded stage.
create table public.withdrawals (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  stage_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  withdrawn_at timestamp not null,
  date date generated always as (withdrawn_at::date) stored,
  gross_profit_withdrawn numeric(24,8) not null check (gross_profit_withdrawn > 0 and gross_profit_withdrawn <= 1e12),
  amount_received numeric(24,8) not null check (amount_received >= 0 and amount_received <= 1e12),
  balance_before numeric(24,8) not null,
  balance_after numeric(24,8) not null,
  resets_balance boolean not null default false,
  note text not null default '' check (length(note) <= 500),
  created_at timestamptz not null default now(),
  foreign key (account_id,user_id) references public.trading_accounts(id,user_id) on delete cascade,
  foreign key (stage_id,user_id) references public.account_stages(id,user_id) on delete cascade
);
create index withdrawals_owner on public.withdrawals(user_id,account_id,withdrawn_at);

alter table public.account_stages enable row level security;
alter table public.withdrawals enable row level security;
create policy own_records on public.account_stages for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy own_records on public.withdrawals for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.account_stages,public.withdrawals from public,anon;
grant select,insert,update,delete on public.account_stages,public.withdrawals to authenticated;

create view public.account_stage_records with (security_invoker=true) as
select id,account_id,user_id,stage,stage_order,started_at::text,ended_at::text,starting_balance::text,
  profit_target_pct::text,max_loss_pct::text,daily_loss_pct::text,drawdown_type,profit_split_pct::text,template_id,note
from public.account_stages;
create view public.withdrawal_records with (security_invoker=true) as
select id,account_id,stage_id,user_id,withdrawn_at::text,date,gross_profit_withdrawn::text,amount_received::text,
  balance_before::text,balance_after::text,resets_balance,note
from public.withdrawals;
revoke all on public.account_stage_records,public.withdrawal_records from public,anon;
grant select on public.account_stage_records,public.withdrawal_records to authenticated;

-- 4. Backfill one active stage per challenge/funded account from its current rules.
-- The stage starts at the earlier of account creation and the first dated trade.
insert into public.account_stages(account_id,user_id,stage,stage_order,started_at,starting_balance,
  profit_target_pct,max_loss_pct,daily_loss_pct,drawdown_type)
select a.id,a.user_id,
  case when a."accountType"='funded' then 'funded' else 'phase_'||a."currentPhase" end,1,
  least(a."createdAt" at time zone 'UTC',coalesce((select min(t.date)::timestamp from public.trades t where t."accountId"=a.id),a."createdAt" at time zone 'UTC')),
  a."initialBalance",r."profitTarget",r."maxLossLimit",r."dailyLossLimit",r."drawdownType"
from public.trading_accounts a
join public.account_rules r on r.account_id=a.id and (
  (a."accountType"='challenge' and r.rule_kind='challenge_phase' and r.phase_number=a."currentPhase")
  or (a."accountType"='funded' and r.rule_kind='funded'));

-- 5. Validation shared by stage writes.
create function public.stage_rules_ok(p jsonb) returns boolean language sql immutable set search_path = '' as $$
  select coalesce((p->>'maxLossPct')::numeric between 0.00000001 and 100,false)
    and coalesce((p->>'startingBalance')::numeric between 0.00000001 and 1e12,false)
    and (nullif(p->>'profitTargetPct','') is null or (p->>'profitTargetPct')::numeric between 0.00000001 and 100)
    and (nullif(p->>'dailyLossPct','') is null or (p->>'dailyLossPct')::numeric between 0.00000001 and (p->>'maxLossPct')::numeric)
    and (nullif(p->>'profitSplitPct','') is null or (p->>'profitSplitPct')::numeric between 0.00000001 and 100)
    and coalesce(p->>'drawdownType','static') in ('static','trailing')
$$;
revoke all on function public.stage_rules_ok(jsonb) from public,anon;
grant execute on function public.stage_rules_ok(jsonb) to authenticated;

create function public.sync_account_type_from_stage(p_account_id uuid,p_stage text)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if p_stage='funded' then
    update public.trading_accounts set "accountType"='funded',"currentPhase"=null where id=p_account_id and user_id=auth.uid();
  elsif p_stage like 'phase_%' then
    update public.trading_accounts set "accountType"='challenge',"currentPhase"=substring(p_stage from 7)::integer where id=p_account_id and user_id=auth.uid();
  end if; -- breached keeps the last type; the stage says it was lost.
end $$;
revoke all on function public.sync_account_type_from_stage(uuid,text) from public,anon;
grant execute on function public.sync_account_type_from_stage(uuid,text) to authenticated;

-- 6. Move to the next stage: phase_n -> phase_n+1 | funded | breached, funded -> breached.
create function public.transition_account_stage(p_account_id uuid,p_data jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_active public.account_stages; v_next text := p_data->>'stage'; v_at timestamp; v_id uuid; v_phase integer;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  perform 1 from public.trading_accounts where id=p_account_id and user_id=auth.uid() for update;
  if not found then raise sqlstate 'P0002' using message='Account not found'; end if;
  select * into v_active from public.account_stages where account_id=p_account_id and user_id=auth.uid() and ended_at is null;
  if not found then raise sqlstate '22023' using message='This account has no active stage'; end if;
  if not public.stage_rules_ok(p_data) then raise sqlstate '22023' using message='Invalid stage rules'; end if;
  v_at := (p_data->>'startedAt')::timestamp;
  if v_at < v_active.started_at then raise sqlstate '22023' using message='The new stage cannot start before the current one'; end if;
  if v_active.stage='breached' then raise sqlstate '22023' using message='A lost account cannot change stage'; end if;
  if v_next='breached' or v_next='funded' then null;
  elsif v_next ~ '^phase_[0-9]+$' and v_active.stage ~ '^phase_[0-9]+$' then
    v_phase := substring(v_active.stage from 7)::integer;
    if substring(v_next from 7)::integer <> v_phase+1 then raise sqlstate '22023' using message='Phases advance one at a time'; end if;
  else raise sqlstate '22023' using message='Invalid stage transition';
  end if;
  if v_next='funded' and v_active.stage='funded' then raise sqlstate '22023' using message='The account is already funded'; end if;
  update public.account_stages set ended_at=v_at where id=v_active.id;
  insert into public.account_stages(account_id,user_id,stage,stage_order,started_at,starting_balance,profit_target_pct,
    max_loss_pct,daily_loss_pct,drawdown_type,profit_split_pct,template_id,note)
  values(p_account_id,auth.uid(),v_next,v_active.stage_order+1,v_at,(p_data->>'startingBalance')::numeric,
    nullif(p_data->>'profitTargetPct','')::numeric,(p_data->>'maxLossPct')::numeric,nullif(p_data->>'dailyLossPct','')::numeric,
    coalesce(p_data->>'drawdownType','static'),nullif(p_data->>'profitSplitPct','')::numeric,nullif(p_data->>'templateId',''),
    left(coalesce(p_data->>'note',''),500))
  returning id into v_id;
  perform public.sync_account_type_from_stage(p_account_id,v_next);
  return v_id;
end $$;
revoke all on function public.transition_account_stage(uuid,jsonb) from public,anon;
grant execute on function public.transition_account_stage(uuid,jsonb) to authenticated;

-- Start tracking stages on an account that has none (legacy or own-capital accounts).
create function public.start_account_stages(p_account_id uuid,p_data jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_id uuid; v_stage text := p_data->>'stage';
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  perform 1 from public.trading_accounts where id=p_account_id and user_id=auth.uid() for update;
  if not found then raise sqlstate 'P0002' using message='Account not found'; end if;
  if exists(select 1 from public.account_stages where account_id=p_account_id) then raise sqlstate '22023' using message='Stages already exist'; end if;
  if not (v_stage ~ '^phase_([1-9]|1[0-9]|20)$' or v_stage='funded') then raise sqlstate '22023' using message='Invalid stage'; end if;
  if not public.stage_rules_ok(p_data) then raise sqlstate '22023' using message='Invalid stage rules'; end if;
  insert into public.account_stages(account_id,user_id,stage,stage_order,started_at,starting_balance,profit_target_pct,
    max_loss_pct,daily_loss_pct,drawdown_type,profit_split_pct,template_id)
  values(p_account_id,auth.uid(),v_stage,1,(p_data->>'startedAt')::timestamp,(p_data->>'startingBalance')::numeric,
    nullif(p_data->>'profitTargetPct','')::numeric,(p_data->>'maxLossPct')::numeric,nullif(p_data->>'dailyLossPct','')::numeric,
    coalesce(p_data->>'drawdownType','static'),nullif(p_data->>'profitSplitPct','')::numeric,nullif(p_data->>'templateId',''))
  returning id into v_id;
  perform public.sync_account_type_from_stage(p_account_id,v_stage);
  return v_id;
end $$;
revoke all on function public.start_account_stages(uuid,jsonb) from public,anon;
grant execute on function public.start_account_stages(uuid,jsonb) to authenticated;

-- Edit the rules of the active stage (the firm changed them, or a typo).
create function public.update_active_stage(p_account_id uuid,p_data jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_id uuid; v_previous_end timestamp;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  if not public.stage_rules_ok(p_data) then raise sqlstate '22023' using message='Invalid stage rules'; end if;
  select max(ended_at) into v_previous_end from public.account_stages where account_id=p_account_id and user_id=auth.uid() and ended_at is not null;
  if (p_data->>'startedAt')::timestamp < v_previous_end then raise sqlstate '22023' using message='The stage cannot start before the previous one ended'; end if;
  update public.account_stages set started_at=(p_data->>'startedAt')::timestamp,starting_balance=(p_data->>'startingBalance')::numeric,
    profit_target_pct=nullif(p_data->>'profitTargetPct','')::numeric,max_loss_pct=(p_data->>'maxLossPct')::numeric,
    daily_loss_pct=nullif(p_data->>'dailyLossPct','')::numeric,drawdown_type=coalesce(p_data->>'drawdownType','static'),
    profit_split_pct=nullif(p_data->>'profitSplitPct','')::numeric
  where account_id=p_account_id and user_id=auth.uid() and ended_at is null returning id into v_id;
  if v_id is null then raise sqlstate 'P0002' using message='Active stage not found'; end if;
  -- The previous stage still ends exactly where this one starts.
  update public.account_stages set ended_at=(p_data->>'startedAt')::timestamp
    where account_id=p_account_id and user_id=auth.uid() and ended_at=v_previous_end;
  return v_id;
end $$;
revoke all on function public.update_active_stage(uuid,jsonb) from public,anon;
grant execute on function public.update_active_stage(uuid,jsonb) to authenticated;

-- Undo the last transition (only when the active stage has no withdrawals).
create function public.undo_last_stage(p_account_id uuid)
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
  update public.account_stages set ended_at=null where account_id=p_account_id and user_id=auth.uid() and stage_order=v_active.stage_order-1
    returning * into v_previous;
  perform public.sync_account_type_from_stage(p_account_id,v_previous.stage);
  return v_previous.id;
end $$;
revoke all on function public.undo_last_stage(uuid) from public,anon;
grant execute on function public.undo_last_stage(uuid) to authenticated;

-- Record a withdrawal in the active funded stage. The server computes
-- balance_before from the journal; balance_after follows the reset flag.
create function public.record_withdrawal(p_account_id uuid,p_data jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_stage public.account_stages; v_id uuid; v_at timestamp := (p_data->>'withdrawnAt')::timestamp;
  v_gross numeric := (p_data->>'grossProfitWithdrawn')::numeric; v_before numeric := (p_data->>'balanceBefore')::numeric;
  v_resets boolean := coalesce((p_data->>'resetsBalance')::boolean,false);
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  perform 1 from public.trading_accounts where id=p_account_id and user_id=auth.uid() for update;
  if not found then raise sqlstate 'P0002' using message='Account not found'; end if;
  select * into v_stage from public.account_stages where account_id=p_account_id and user_id=auth.uid() and ended_at is null;
  if not found or v_stage.stage<>'funded' then raise sqlstate '22023' using message='Withdrawals need an active funded stage'; end if;
  if v_at < v_stage.started_at then raise sqlstate '22023' using message='The withdrawal is before the funded stage started'; end if;
  if v_gross is null or v_gross <= 0 then raise sqlstate '22023' using message='Enter the profit withdrawn'; end if;
  insert into public.withdrawals(account_id,stage_id,user_id,withdrawn_at,gross_profit_withdrawn,amount_received,balance_before,balance_after,resets_balance,note)
  values(p_account_id,v_stage.id,auth.uid(),v_at,v_gross,(p_data->>'amountReceived')::numeric,v_before,
    case when v_resets then v_stage.starting_balance else v_before-v_gross end,v_resets,left(coalesce(p_data->>'note',''),500))
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.record_withdrawal(uuid,jsonb) from public,anon;
grant execute on function public.record_withdrawal(uuid,jsonb) to authenticated;

-- 7. New challenge/funded accounts start their first stage automatically;
-- accounts with stages keep type and rules under stage control.
create or replace function public.save_trading_account(p_data jsonb,p_id uuid default null)
returns uuid language plpgsql security invoker set search_path='' as $$
declare
  v_account_id uuid;
  account_type text := p_data->>'accountType';
  phase_count integer;
  current_phase integer := nullif(p_data->>'currentPhase','')::integer;
  rule jsonb;
  rule_index integer := 0;
  v_old_balance numeric;
  v_active_rule jsonb;
  v_started timestamp;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  -- An account still on its first stage with no withdrawals can be reconfigured:
  -- its first stage is rebuilt from the new rules, keeping its start.
  if p_id is not null and (select count(*) from public.account_stages where account_id=p_id and user_id=auth.uid())=1
     and not exists(select 1 from public.withdrawals where account_id=p_id and user_id=auth.uid()) then
    select started_at into v_started from public.account_stages where account_id=p_id and user_id=auth.uid();
    delete from public.account_stages where account_id=p_id and user_id=auth.uid();
  end if;
  -- Accounts with stage history: identity only. Type, phase and rules change through stages.
  if p_id is not null and exists(select 1 from public.account_stages where account_id=p_id and user_id=auth.uid()) then
    select "initialBalance" into v_old_balance from public.trading_accounts where id=p_id and user_id=auth.uid();
    update public.trading_accounts set name=p_data->>'name',currency=p_data->>'currency',
      "initialBalance"=(p_data->>'initialBalance')::numeric,"breakEvenBand"=(p_data->>'breakEvenBand')::numeric
    where id=p_id and user_id=auth.uid() returning id into v_account_id;
    if v_account_id is null then raise sqlstate 'P0002' using message='Account not found'; end if;
    -- The first stage starts at the account's starting balance.
    update public.account_stages set starting_balance=(p_data->>'initialBalance')::numeric
      where account_id=p_id and user_id=auth.uid() and stage_order=1 and starting_balance=v_old_balance;
    return v_account_id;
  end if;
  if account_type not in ('challenge','funded','own_capital','demo') then
    raise sqlstate '22023' using message='Invalid account type';
  end if;
  if jsonb_typeof(coalesce(p_data->'rules','[]'::jsonb)) <> 'array' then
    raise sqlstate '22023' using message='Invalid account rules';
  end if;
  phase_count := jsonb_array_length(coalesce(p_data->'rules','[]'::jsonb));
  if account_type='challenge' and (phase_count < 1 or phase_count > 20 or current_phase is null or current_phase < 1 or current_phase > phase_count) then
    raise sqlstate '22023' using message='Invalid challenge phases';
  end if;
  if account_type='funded' and phase_count <> 1 then
    raise sqlstate '22023' using message='Invalid funded rules';
  end if;
  if account_type<>'challenge' and current_phase is not null then
    raise sqlstate '22023' using message='Current phase applies only to challenge accounts';
  end if;
  if account_type in ('own_capital','demo') and phase_count <> 0 then
    raise sqlstate '22023' using message='Rules do not apply to this account type';
  end if;

  if p_id is null then
    insert into public.trading_accounts(
      user_id,name,currency,"initialBalance","breakEvenBand","accountType","currentPhase"
    ) values (
      auth.uid(),p_data->>'name',p_data->>'currency',(p_data->>'initialBalance')::numeric,
      (p_data->>'breakEvenBand')::numeric,account_type,
      case when account_type='challenge' then current_phase else null end
    ) returning id into v_account_id;
  else
    update public.trading_accounts set
      name=p_data->>'name',currency=p_data->>'currency',
      "initialBalance"=(p_data->>'initialBalance')::numeric,
      "breakEvenBand"=(p_data->>'breakEvenBand')::numeric,
      "accountType"=account_type,
      "currentPhase"=case when account_type='challenge' then current_phase else null end
    where id=p_id and user_id=auth.uid()
    returning id into v_account_id;
    if v_account_id is null then raise sqlstate 'P0002' using message='Account not found'; end if;
  end if;

  delete from public.account_rules r where r.account_id=v_account_id and r.user_id=auth.uid();
  for rule in select value from jsonb_array_elements(coalesce(p_data->'rules','[]'::jsonb)) loop
    rule_index := rule_index + 1;
    if account_type='challenge' and (rule->>'phaseNumber')::integer <> rule_index then
      raise sqlstate '22023' using message='Challenge phases must be sequential';
    end if;
    insert into public.account_rules(
      account_id,user_id,rule_kind,phase_number,"profitTarget","maxLossLimit","dailyLossLimit","drawdownType"
    ) values (
      v_account_id,auth.uid(),
      case when account_type='challenge' then 'challenge_phase' else 'funded' end,
      case when account_type='challenge' then (rule->>'phaseNumber')::integer else null end,
      (rule->>'profitTarget')::numeric,(rule->>'maxLossLimit')::numeric,
      (rule->>'dailyLossLimit')::numeric,rule->>'drawdownType'
    );
    if (account_type='challenge' and rule_index=current_phase) or account_type='funded' then v_active_rule := rule; end if;
  end loop;

  -- First stage for challenge and funded accounts.
  if v_active_rule is not null then
    insert into public.account_stages(account_id,user_id,stage,stage_order,started_at,starting_balance,
      profit_target_pct,max_loss_pct,daily_loss_pct,drawdown_type)
    values(v_account_id,auth.uid(),case when account_type='funded' then 'funded' else 'phase_'||current_phase end,1,
      coalesce(v_started,nullif(p_data->>'stageStartedAt','')::timestamp,(now() at time zone 'UTC')::date::timestamp),
      (p_data->>'initialBalance')::numeric,(v_active_rule->>'profitTarget')::numeric,(v_active_rule->>'maxLossLimit')::numeric,
      (v_active_rule->>'dailyLossLimit')::numeric,v_active_rule->>'drawdownType');
  end if;
  return v_account_id;
end $$;
revoke all on function public.save_trading_account(jsonb,uuid) from public,anon;
grant execute on function public.save_trading_account(jsonb,uuid) to authenticated;
