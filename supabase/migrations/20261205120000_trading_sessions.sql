-- Phase 3: trading sessions ("Iniciar sesión operativa").
-- Additive only. Trades gain optional entry/stop/target/lots and a link to
-- the session they were taken in; existing rows keep nulls.

-- 1. The user's default plan: rules loaded into every new session.
create table public.trading_plans (
  user_id uuid primary key references auth.users(id) on delete cascade,
  rules jsonb not null default '{}'::jsonb check (jsonb_typeof(rules)='object' and octet_length(rules::text) <= 8000),
  intention text not null default '' check (length(intention) <= 300),
  updated_at timestamptz not null default now()
);

-- 2. Sessions. At most one open session per user.
create table public.trading_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  local_date date not null,
  markets text[] not null default array[]::text[] check (markets <@ array['asia','london','new_york']::text[]),
  rest smallint check (rest between 1 and 5),
  focus smallint check (focus between 1 and 5),
  emotional smallint check (emotional between 1 and 5),
  intention text not null default '' check (length(intention) <= 300),
  rules jsonb not null default '{}'::jsonb check (jsonb_typeof(rules)='object' and octet_length(rules::text) <= 8000),
  notes text not null default '' check (length(notes) <= 5000),
  screenshot_path text not null default '' check (length(screenshot_path) <= 300),
  shared boolean not null default false,
  followed_plan text check (followed_plan is null or followed_plan in ('yes','partially','no')),
  went_well text not null default '' check (length(went_well) <= 3000),
  to_improve text not null default '' check (length(to_improve) <= 3000),
  created_at timestamptz not null default now(),
  check (ended_at is null or ended_at >= started_at),
  unique(id,user_id)
);
create unique index trading_sessions_one_open on public.trading_sessions(user_id) where ended_at is null;
create index trading_sessions_owner_date on public.trading_sessions(user_id,local_date desc);

create table public.session_instruments (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  symbol text not null check (symbol=btrim(symbol) and length(symbol) between 1 and 30),
  bias text not null default 'neutral' check (bias in ('bullish','neutral','bearish')),
  levels text not null default '' check (length(levels) <= 300),
  sort_order integer not null default 0,
  foreign key (session_id,user_id) references public.trading_sessions(id,user_id) on delete cascade
);
create index session_instruments_session on public.session_instruments(session_id);

create table public.session_accounts (
  session_id uuid not null,
  account_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  risk_pct numeric(12,8) check (risk_pct is null or (risk_pct > 0 and risk_pct <= 100)),
  primary key(session_id,account_id),
  foreign key (session_id,user_id) references public.trading_sessions(id,user_id) on delete cascade,
  foreign key (account_id,user_id) references public.trading_accounts(id,user_id) on delete cascade
);

-- 3. Value of a 1.0 price move for 1 lot, per instrument, in the account currency.
create table public.instrument_specs (
  user_id uuid not null references auth.users(id) on delete cascade,
  symbol text not null check (symbol ~ '^[A-Z0-9]{1,30}$'),
  point_value numeric(24,10) not null check (point_value > 0 and point_value <= 1e9),
  lot_step numeric(12,6) not null default 0.01 check (lot_step > 0 and lot_step <= 100),
  updated_at timestamptz not null default now(),
  primary key(user_id,symbol)
);

do $$
declare t text;
begin
  foreach t in array array['trading_plans','trading_sessions','session_instruments','session_accounts','instrument_specs'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('create policy own_records on public.%I for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)',t);
    execute format('revoke all on public.%I from public,anon',t);
    execute format('grant select,insert,update,delete on public.%I to authenticated',t);
  end loop;
end $$;

-- 4. Trades: planned levels, size, and the session they belong to.
alter table public.trades
  add column "entryPrice" numeric(24,10) check ("entryPrice" is null or "entryPrice" > 0),
  add column "stopPrice" numeric(24,10) check ("stopPrice" is null or "stopPrice" > 0),
  add column "targetPrice" numeric(24,10) check ("targetPrice" is null or "targetPrice" > 0),
  add column lots numeric(18,6) check (lots is null or (lots > 0 and lots <= 100000)),
  add column "sessionId" uuid;
alter table public.trades add constraint trades_session_owner_fk foreign key ("sessionId",user_id)
  references public.trading_sessions(id,user_id) on delete set null ("sessionId");
create index trades_owner_session on public.trades(user_id,"sessionId") where "sessionId" is not null;

create or replace view public.trade_records with (security_invoker=true) as
select id,user_id,"accountId",sequence,date,symbol,"riskPercent"::text,"rewardRisk"::text,
  duration,pnl::text,notes,feelings,"evidenceUrl",strategy,direction,session,tags,"sourceRow",version,
  "setupGrade",mindset,"evidencePath","additionalEvidenceUrls","additionalEvidencePaths",
  "tradeTime","grossPnl"::text,commission::text,"ideaId",
  "entryPrice"::text,"stopPrice"::text,"targetPrice"::text,lots::text,"sessionId"
from public.trades;

create view public.trading_session_records with (security_invoker=true) as
select s.id,s.user_id,s.started_at,s.ended_at,s.local_date,s.markets,s.rest,s.focus,s.emotional,s.intention,s.rules,s.notes,
  s.screenshot_path<>'' as has_screenshot,s.shared,s.followed_plan,s.went_well,s.to_improve
from public.trading_sessions s;
create view public.session_account_records with (security_invoker=true) as
select session_id,account_id,user_id,risk_pct::text from public.session_accounts;
create view public.instrument_spec_records with (security_invoker=true) as
select user_id,symbol,point_value::text,lot_step::text from public.instrument_specs;
revoke all on public.trading_session_records,public.session_account_records,public.instrument_spec_records from public,anon;
grant select on public.trading_session_records,public.session_account_records,public.instrument_spec_records to authenticated;

-- Planned levels and the session are decisions of the idea: keep them in sync too.
create or replace function public.sync_trade_idea_fields()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if pg_catalog.pg_trigger_depth() > 1 then return null; end if;
  update public.trades s set
    date=new.date,"tradeTime"=new."tradeTime",symbol=new.symbol,direction=new.direction,
    strategy=new.strategy,"rewardRisk"=new."rewardRisk",session=new.session,
    "setupGrade"=new."setupGrade",mindset=new.mindset,tags=new.tags,
    "entryPrice"=new."entryPrice","stopPrice"=new."stopPrice","targetPrice"=new."targetPrice","sessionId"=new."sessionId",
    version=s.version+1,updated_at=now()
  where s."ideaId"=new."ideaId" and s.id<>new.id
    and (s.date,s."tradeTime",s.symbol,s.direction,s.strategy,s."rewardRisk",s.session,s."setupGrade",s.mindset,s.tags,
         s."entryPrice",s."stopPrice",s."targetPrice",s."sessionId")
      is distinct from
        (new.date,new."tradeTime",new.symbol,new.direction,new.strategy,new."rewardRisk",new.session,new."setupGrade",new.mindset,new.tags,
         new."entryPrice",new."stopPrice",new."targetPrice",new."sessionId");
  return null;
end $$;
drop trigger sync_trade_idea_fields_trigger on public.trades;
create trigger sync_trade_idea_fields_trigger
after update of date,"tradeTime",symbol,direction,strategy,"rewardRisk",session,"setupGrade",mindset,tags,
  "entryPrice","stopPrice","targetPrice","sessionId" on public.trades
for each row execute function public.sync_trade_idea_fields();

-- 5. One idea on N accounts, now with planned levels, lots and an open session.
create or replace function public.save_trade_idea(p_shared jsonb,p_executions jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_idea uuid; v_execution jsonb; v_saved jsonb; v_output jsonb := '[]'; v_session uuid := nullif(p_shared->>'sessionId','')::uuid; v_id uuid;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  if jsonb_typeof(p_shared) <> 'object' or jsonb_typeof(p_executions) <> 'array'
     or jsonb_array_length(p_executions) < 1 or jsonb_array_length(p_executions) > 50 then
    raise sqlstate '22023' using message='Invalid trade idea';
  end if;
  if v_session is not null and not exists(select 1 from public.trading_sessions where id=v_session and user_id=auth.uid() and ended_at is null) then
    raise sqlstate '22023' using message='The session is closed or does not exist';
  end if;
  insert into public.trade_ideas(user_id) values(auth.uid()) returning id into v_idea;
  for v_execution in select value from jsonb_array_elements(p_executions) loop
    v_saved := public.save_trade(p_shared || v_execution);
    v_id := (v_saved->>'id')::uuid;
    update public.trades set "ideaId"=v_idea,
      "entryPrice"=nullif(p_shared->>'entryPrice','')::numeric,"stopPrice"=nullif(p_shared->>'stopPrice','')::numeric,
      "targetPrice"=nullif(p_shared->>'targetPrice','')::numeric,"sessionId"=v_session,lots=nullif(v_execution->>'lots','')::numeric
    where id=v_id and user_id=auth.uid();
    select to_jsonb(r) into v_saved from public.trade_records r where id=v_id;
    v_output := v_output || jsonb_build_array(v_saved);
  end loop;
  return v_output;
end $$;
revoke all on function public.save_trade_idea(jsonb,jsonb) from public,anon;
grant execute on function public.save_trade_idea(jsonb,jsonb) to authenticated;

-- 6. Start a session with its instruments and accounts; optionally save the plan.
create function public.start_trading_session(p_data jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_id uuid; v_item jsonb; v_index integer := 0; v_accounts integer;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  if exists(select 1 from public.trading_sessions where user_id=auth.uid() and ended_at is null) then
    raise sqlstate '22023' using message='A session is already open';
  end if;
  if jsonb_typeof(coalesce(p_data->'instruments','[]'))<>'array' or jsonb_array_length(coalesce(p_data->'instruments','[]'))>20
     or jsonb_typeof(coalesce(p_data->'accounts','[]'))<>'array' or jsonb_array_length(coalesce(p_data->'accounts','[]'))>50 then
    raise sqlstate '22023' using message='Invalid session';
  end if;
  select count(*) into v_accounts from public.trading_accounts where user_id=auth.uid()
    and id in (select (value->>'accountId')::uuid from jsonb_array_elements(coalesce(p_data->'accounts','[]')));
  if v_accounts <> jsonb_array_length(coalesce(p_data->'accounts','[]')) then raise sqlstate 'P0002' using message='Account not found'; end if;
  insert into public.trading_sessions(user_id,local_date,markets,rest,focus,emotional,intention,rules,notes,shared)
  values(auth.uid(),(p_data->>'localDate')::date,
    coalesce((select array_agg(value) from jsonb_array_elements_text(coalesce(p_data->'markets','[]'))),array[]::text[]),
    nullif(p_data->>'rest','')::smallint,nullif(p_data->>'focus','')::smallint,nullif(p_data->>'emotional','')::smallint,
    coalesce(p_data->>'intention',''),coalesce(p_data->'rules','{}'),coalesce(p_data->>'notes',''),coalesce((p_data->>'shared')::boolean,false))
  returning id into v_id;
  for v_item in select value from jsonb_array_elements(coalesce(p_data->'instruments','[]')) loop
    v_index := v_index+1;
    insert into public.session_instruments(session_id,user_id,symbol,bias,levels,sort_order)
    values(v_id,auth.uid(),btrim(v_item->>'symbol'),coalesce(v_item->>'bias','neutral'),coalesce(v_item->>'levels',''),v_index);
  end loop;
  insert into public.session_accounts(session_id,account_id,user_id,risk_pct)
    select v_id,(value->>'accountId')::uuid,auth.uid(),nullif(value->>'riskPct','')::numeric from jsonb_array_elements(coalesce(p_data->'accounts','[]'));
  if coalesce((p_data->>'savePlan')::boolean,false) then
    insert into public.trading_plans(user_id,rules,intention) values(auth.uid(),coalesce(p_data->'rules','{}'),coalesce(p_data->>'intention',''))
    on conflict(user_id) do update set rules=excluded.rules,intention=excluded.intention,updated_at=now();
  end if;
  return v_id;
end $$;
revoke all on function public.start_trading_session(jsonb) from public,anon;
grant execute on function public.start_trading_session(jsonb) to authenticated;

create function public.close_trading_session(p_id uuid,p_data jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  update public.trading_sessions set ended_at=greatest(now(),started_at),followed_plan=nullif(p_data->>'followedPlan',''),
    went_well=coalesce(p_data->>'wentWell',''),to_improve=coalesce(p_data->>'toImprove','')
  where id=p_id and user_id=auth.uid() and ended_at is null returning id into v_id;
  if v_id is null then raise sqlstate 'P0002' using message='Open session not found'; end if;
  return v_id;
end $$;
revoke all on function public.close_trading_session(uuid,jsonb) from public,anon;
grant execute on function public.close_trading_session(uuid,jsonb) to authenticated;

-- Swap the session screenshot under a row lock; returns the old path to clean up.
create function public.set_session_screenshot(p_id uuid,p_path text)
returns text language plpgsql security invoker set search_path = '' as $$
declare v_previous text;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  if p_path <> '' and strpos(p_path,auth.uid()::text||'/'||p_id::text||'/') <> 1 then raise sqlstate '22023' using message='Invalid screenshot path'; end if;
  select screenshot_path into v_previous from public.trading_sessions where id=p_id and user_id=auth.uid() for update;
  if not found then raise sqlstate 'P0002' using message='Session not found'; end if;
  update public.trading_sessions set screenshot_path=p_path where id=p_id and user_id=auth.uid();
  return nullif(v_previous,'');
end $$;
revoke all on function public.set_session_screenshot(uuid,text) from public,anon;
grant execute on function public.set_session_screenshot(uuid,text) to authenticated;

-- 7. Private bucket for premarket screenshots: user / owned session / random name.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('session-evidence','session-evidence',false,4194304,array['image/png','image/jpeg','image/webp','image/gif'])
on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
create policy session_evidence_read on storage.objects for select to authenticated
using (bucket_id='session-evidence' and (storage.foldername(name))[1]=(select auth.uid()::text)
  and exists (select 1 from public.trading_sessions s where s.id::text=(storage.foldername(name))[2] and s.user_id=(select auth.uid())));
create policy session_evidence_insert on storage.objects for insert to authenticated
with check (bucket_id='session-evidence' and (storage.foldername(name))[1]=(select auth.uid()::text)
  and exists (select 1 from public.trading_sessions s where s.id::text=(storage.foldername(name))[2] and s.user_id=(select auth.uid())));
create policy session_evidence_delete on storage.objects for delete to authenticated
using (bucket_id='session-evidence' and (storage.foldername(name))[1]=(select auth.uid()::text));
