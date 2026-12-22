-- Redesign step 6 (Part 2). Additive; safe to run twice. No trade or account value changes.
--  * Drawdown: 'static', 'trailing_eod' (trailing at the end of the trading day), 'trailing_intraday'
--    (trailing as the balance makes new highs during the day). The existing 'trailing' value keeps meaning
--    what the app has always calculated (the peak updates after every closed trade) = 'trailing_intraday'.
--  * Minimum trading days on each stage.
--  * Firm templates carry their source, the date they were checked and which values could not be verified.

-- 1. Drawdown types.
do $$
declare v_name text;
begin
  select conname into v_name from pg_constraint where conrelid='public.account_stages'::regclass and contype='c' and pg_get_constraintdef(oid) like '%drawdown_type%' and pg_get_constraintdef(oid) not like '%trailing_eod%';
  if v_name is not null then
    execute format('alter table public.account_stages drop constraint %I',v_name);
    alter table public.account_stages add constraint account_stages_drawdown_type_check check (drawdown_type in ('static','trailing','trailing_eod','trailing_intraday'));
  end if;
  select conname into v_name from pg_constraint where conrelid='public.account_rules'::regclass and contype='c' and pg_get_constraintdef(oid) like '%drawdownType%' and pg_get_constraintdef(oid) not like '%trailing_eod%';
  if v_name is not null then
    execute format('alter table public.account_rules drop constraint %I',v_name);
    alter table public.account_rules add constraint "account_rules_drawdownType_check" check ("drawdownType" in ('static','trailing','trailing_eod','trailing_intraday'));
  end if;
end $$;

-- 2. Minimum trading days per stage (null: no minimum).
alter table public.account_stages add column if not exists min_trading_days integer check (min_trading_days is null or min_trading_days between 0 and 365);

create or replace function public.stage_rules_ok(p jsonb) returns boolean language sql immutable set search_path = '' as $$
  select coalesce((p->>'maxLossPct')::numeric between 0.00000001 and 100,false)
    and coalesce((p->>'startingBalance')::numeric between 0.00000001 and 1e12,false)
    and (nullif(p->>'profitTargetPct','') is null or (p->>'profitTargetPct')::numeric between 0.00000001 and 100)
    and (nullif(p->>'dailyLossPct','') is null or (p->>'dailyLossPct')::numeric between 0.00000001 and (p->>'maxLossPct')::numeric)
    and (nullif(p->>'profitSplitPct','') is null or (p->>'profitSplitPct')::numeric between 0.00000001 and 100)
    and coalesce(p->>'drawdownType','static') in ('static','trailing','trailing_eod','trailing_intraday')
    and (nullif(p->>'minTradingDays','') is null or (p->>'minTradingDays') ~ '^\d{1,3}$' and (p->>'minTradingDays')::integer <= 365)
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
      -- Minimum trading days of the phase (spec 2.1.2), when the form sends it.
      if v_data ? 'minTradingDays' then update public.account_stages set min_trading_days=nullif(v_data->>'minTradingDays','')::integer where id=v_active.id; end if;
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

-- 3. Firm templates with their sources (checked 22 Dec 2026 on the firms' official pages).
alter table public.firm_templates add column if not exists source_name text not null default '';
alter table public.firm_templates add column if not exists source_urls text[] not null default '{}';
alter table public.firm_templates add column if not exists verified_on date;
alter table public.firm_templates add column if not exists unverified text[] not null default '{}';
alter table public.firm_templates add column if not exists rules_note text not null default '';
insert into public.firm_templates(id,firm,program,phases,funded,note,sort_order,source_name,source_urls,verified_on,unverified,rules_note) values
 ('fundednext-stellar-2-step','FundedNext','Stellar 2-Step',
  '[{"profitTargetPct":8,"maxLossPct":10,"dailyLossPct":5,"drawdownType":"static","minTradingDays":5},{"profitTargetPct":5,"maxLossPct":10,"dailyLossPct":5,"drawdownType":"static","minTradingDays":5}]',
  '{"profitTargetPct":null,"maxLossPct":10,"dailyLossPct":5,"drawdownType":"static","minTradingDays":null,"profitSplitPct":80,"resetsBalance":true}',
  'Reference values. Firms change their rules; confirm them in your dashboard.',1,
  'FundedNext — Trading Objectives (CFDs) and Help Center',array['https://fundednext.com/general-rules/cfds/trading-objectives','https://help.fundednext.com/en/articles/17255124-stellar-2-step-challenge'],'2026-12-22','{}',
  'Daily loss: 5 % of the initial balance, resets at 00:00 server time. Max loss static from the initial balance. Split 80 % standard (up to 90 % with scale-up).'),
 ('fundednext-stellar-lite-2-step','FundedNext','Stellar Lite 2-Step',
  '[{"profitTargetPct":8,"maxLossPct":8,"dailyLossPct":4,"drawdownType":"static","minTradingDays":2},{"profitTargetPct":4,"maxLossPct":8,"dailyLossPct":4,"drawdownType":"static","minTradingDays":2}]',
  '{"profitTargetPct":null,"maxLossPct":8,"dailyLossPct":4,"drawdownType":"static","minTradingDays":null,"profitSplitPct":80,"resetsBalance":true}',
  'Reference values. Firms change their rules; confirm them in your dashboard.',2,
  'FundedNext — Trading Objectives (CFDs)',array['https://fundednext.com/general-rules/cfds/trading-objectives'],'2026-12-22','{}',
  'Minimum days: 2 on the official rules page (an older FundedNext blog post says 5). Daily loss 4 % of the initial balance; max loss 8 % static.'),
 ('ftmo-2-step','FTMO','2-Step Challenge',
  '[{"profitTargetPct":10,"maxLossPct":10,"dailyLossPct":5,"drawdownType":"static","minTradingDays":4},{"profitTargetPct":5,"maxLossPct":10,"dailyLossPct":5,"drawdownType":"static","minTradingDays":4}]',
  '{"profitTargetPct":null,"maxLossPct":10,"dailyLossPct":5,"drawdownType":"static","minTradingDays":null,"profitSplitPct":null,"resetsBalance":false}',
  'Reference values. Firms change their rules; confirm them in your dashboard.',3,
  'FTMO — Trading Objectives',array['https://ftmo.com/en/trading-objectives/'],'2026-12-22',array['funded.profitSplitPct'],
  'Daily loss: 5 % of the initial capital below the balance at 00:00 CE(S)T. Max loss static. The profit split is not stated on the official Trading Objectives page: enter it from your FTMO account.')
on conflict (id) do update set firm=excluded.firm,program=excluded.program,phases=excluded.phases,funded=excluded.funded,note=excluded.note,sort_order=excluded.sort_order,
  source_name=excluded.source_name,source_urls=excluded.source_urls,verified_on=excluded.verified_on,unverified=excluded.unverified,rules_note=excluded.rules_note;

-- 4. Read view: minimum trading days appended.
create or replace view public.account_stage_records with (security_invoker=true) as
select id,account_id,user_id,stage,stage_order,started_at::text,ended_at::text,starting_balance::text,
  profit_target_pct::text,max_loss_pct::text,daily_loss_pct::text,drawdown_type,profit_split_pct::text,template_id,note,
  starts_at,ends_at,boundary_zone,started_after_trade_id,ended_by_trade_id,needs_zone_review,min_trading_days
from public.account_stages;

-- 5. Configuración (spec 2.2).
-- Archived trading accounts leave every list and scope; their trades, stages and balances stay as they are.
alter table public.trading_accounts add column if not exists archived_at timestamptz;
-- Profile picture: a small image (resized on the device, ≤ 70 kB) on the user's own profile row, under its RLS.
alter table public.profiles add column if not exists avatar_data text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname='profiles_avatar_data_check') then
    alter table public.profiles add constraint profiles_avatar_data_check check (avatar_data is null or (length(avatar_data)<=70000 and avatar_data ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$'));
  end if;
end $$;
-- Time zone: follows the browser until the user picks one by hand.
alter table public.preferences add column if not exists timezone_auto boolean not null default true;
