-- Phase 1: multi-account view.
-- Additive only. Every existing trade becomes the single execution of its own
-- trade idea; no trade, account or balance value is changed or removed.

-- 1. Trade ideas: one trading decision executed on 1..N accounts.
create table public.trade_ideas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,user_id)
);
create index trade_ideas_owner on public.trade_ideas(user_id);
alter table public.trade_ideas enable row level security;
create policy own_records on public.trade_ideas for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.trade_ideas from public,anon;
grant select,insert,update,delete on public.trade_ideas to authenticated;

-- 2. Existing trades are executions. Backfill one idea per trade.
alter table public.trades add column "ideaId" uuid;
update public.trades set "ideaId"=gen_random_uuid() where "ideaId" is null;
insert into public.trade_ideas(id,user_id,created_at,updated_at)
  select "ideaId",user_id,created_at,updated_at from public.trades;
alter table public.trades alter column "ideaId" set not null;
alter table public.trades
  add constraint trades_idea_owner_fk foreign key ("ideaId",user_id)
    references public.trade_ideas(id,user_id),
  add constraint trades_one_execution_per_account unique ("ideaId","accountId");
create index trades_owner_idea on public.trades(user_id,"ideaId");

-- New executions without an idea (legacy save_trade, workbook import) get
-- their own idea, so every insert path keeps working unchanged.
create function public.assign_trade_idea()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new."ideaId" is null then
    insert into public.trade_ideas(user_id) values (new.user_id) returning id into new."ideaId";
  end if;
  return new;
end $$;
revoke all on function public.assign_trade_idea() from public,anon,authenticated;
create trigger assign_trade_idea_trigger
before insert on public.trades
for each row execute function public.assign_trade_idea();

-- An idea disappears with its last execution (trade, account or relink).
create function public.remove_empty_trade_idea()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op='DELETE' or old."ideaId" is distinct from new."ideaId" then
    delete from public.trade_ideas i where i.id=old."ideaId"
      and not exists (select 1 from public.trades t where t."ideaId"=old."ideaId");
  end if;
  return null;
end $$;
revoke all on function public.remove_empty_trade_idea() from public,anon,authenticated;
create trigger remove_empty_trade_idea_trigger
after delete or update of "ideaId" on public.trades
for each row execute function public.remove_empty_trade_idea();

-- Decision fields describe the idea, so editing one execution keeps its
-- siblings in sync. Money, risk, notes and evidence stay per execution.
create function public.sync_trade_idea_fields()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if pg_catalog.pg_trigger_depth() > 1 then return null; end if;
  update public.trades s set
    date=new.date,"tradeTime"=new."tradeTime",symbol=new.symbol,direction=new.direction,
    strategy=new.strategy,"rewardRisk"=new."rewardRisk",session=new.session,
    "setupGrade"=new."setupGrade",mindset=new.mindset,tags=new.tags,
    version=s.version+1,updated_at=now()
  where s."ideaId"=new."ideaId" and s.id<>new.id
    and (s.date,s."tradeTime",s.symbol,s.direction,s.strategy,s."rewardRisk",s.session,s."setupGrade",s.mindset,s.tags)
      is distinct from
        (new.date,new."tradeTime",new.symbol,new.direction,new.strategy,new."rewardRisk",new.session,new."setupGrade",new.mindset,new.tags);
  return null;
end $$;
revoke all on function public.sync_trade_idea_fields() from public,anon,authenticated;
create trigger sync_trade_idea_fields_trigger
after update of date,"tradeTime",symbol,direction,strategy,"rewardRisk",session,"setupGrade",mindset,tags on public.trades
for each row execute function public.sync_trade_idea_fields();

-- 3. Account presentation and 1R fallback.
alter table public.trading_accounts
  add column color text not null default '' check (color='' or color ~ '^#[0-9a-fA-F]{6}$'),
  add column "defaultRiskPercent" numeric(12,8) check ("defaultRiskPercent" is null or ("defaultRiskPercent" > 0 and "defaultRiskPercent" <= 1));
create function public.account_palette_color(p_index integer)
returns text language sql immutable set search_path = '' as $$
  select (array['#4c8dff','#36b88f','#f5a524','#a78bfa','#ed7186','#22c3d6','#e879c7','#94a3b8'])[(p_index % 8)+1]
$$;
with ranked as (
  select id,(row_number() over (partition by user_id order by "createdAt",id)-1)::integer as i from public.trading_accounts
)
update public.trading_accounts a set color=public.account_palette_color(r.i) from ranked r where a.id=r.id and a.color='';

create function public.assign_account_color()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.color='' then
    new.color := public.account_palette_color((select count(*)::integer from public.trading_accounts where user_id=new.user_id));
  end if;
  return new;
end $$;
revoke all on function public.assign_account_color() from public,anon,authenticated;
create trigger assign_account_color_trigger
before insert on public.trading_accounts
for each row execute function public.assign_account_color();

-- 4. Saved account groups.
create table public.account_groups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (name=btrim(name) and length(name) between 1 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,user_id)
);
create unique index account_groups_user_name on public.account_groups(user_id,lower(name));
create table public.account_group_members (
  group_id uuid not null,
  account_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key(group_id,account_id),
  foreign key (group_id,user_id) references public.account_groups(id,user_id) on delete cascade,
  foreign key (account_id,user_id) references public.trading_accounts(id,user_id) on delete cascade
);
create index account_group_members_owner on public.account_group_members(user_id,group_id);
create index account_group_members_account on public.account_group_members(account_id,user_id);
alter table public.account_groups enable row level security;
alter table public.account_group_members enable row level security;
create policy own_records on public.account_groups for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy own_records on public.account_group_members for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.account_groups,public.account_group_members from public,anon;
grant select,insert,update,delete on public.account_groups,public.account_group_members to authenticated;

-- Replace a group's name and members atomically.
create function public.save_account_group(p_name text,p_account_ids uuid[],p_id uuid default null)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_id uuid; v_owned integer;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  if p_account_ids is null or cardinality(p_account_ids) < 1 or cardinality(p_account_ids) > 100 then
    raise sqlstate '22023' using message='Choose between 1 and 100 accounts';
  end if;
  select count(*) into v_owned from public.trading_accounts where user_id=auth.uid() and id=any(p_account_ids);
  if v_owned <> (select count(distinct x) from unnest(p_account_ids) x) then
    raise sqlstate 'P0002' using message='Account not found';
  end if;
  if p_id is null then
    insert into public.account_groups(user_id,name) values(auth.uid(),btrim(p_name)) returning id into v_id;
  else
    update public.account_groups set name=btrim(p_name),updated_at=now()
      where id=p_id and user_id=auth.uid() returning id into v_id;
    if v_id is null then raise sqlstate 'P0002' using message='Group not found'; end if;
    delete from public.account_group_members where group_id=v_id and user_id=auth.uid();
  end if;
  insert into public.account_group_members(group_id,account_id,user_id)
    select distinct v_id,x,auth.uid() from unnest(p_account_ids) x;
  return v_id;
end $$;
revoke all on function public.save_account_group(text,uuid[],uuid) from public,anon;
grant execute on function public.save_account_group(text,uuid[],uuid) to authenticated;

-- 5. Persisted view selection.
alter table public.preferences
  add column scope text check (scope is null or length(scope) <= 4000),
  add column "countBy" text not null default 'idea' check ("countBy" in ('idea','execution')),
  add column units text not null default 'usd' check (units in ('usd','pct','r'));

-- 6. Views: append columns so existing consumers keep their column order.
create or replace view public.account_records with (security_invoker=true) as
select id,user_id,name,currency,"initialBalance"::text,"breakEvenBand"::text,
  "sourceSheet","sourceHash","baselineBreakEven","riskMetric",last_sequence,"createdAt",
  "accountType","currentPhase",color,"defaultRiskPercent"::text
from public.trading_accounts;

create or replace view public.trade_records with (security_invoker=true) as
select id,user_id,"accountId",sequence,date,symbol,"riskPercent"::text,"rewardRisk"::text,
  duration,pnl::text,notes,feelings,"evidenceUrl",strategy,direction,session,tags,"sourceRow",version,
  "setupGrade",mindset,"evidencePath","additionalEvidenceUrls","additionalEvidencePaths",
  "tradeTime","grossPnl"::text,commission::text,"ideaId"
from public.trades;

-- 7. One idea, N executions, in one transaction. Each execution goes through
-- save_trade so validation, sequencing and net-result rules stay identical.
create function public.save_trade_idea(p_shared jsonb,p_executions jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_idea uuid; v_execution jsonb; v_saved jsonb; v_output jsonb := '[]';
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  if jsonb_typeof(p_shared) <> 'object' or jsonb_typeof(p_executions) <> 'array'
     or jsonb_array_length(p_executions) < 1 or jsonb_array_length(p_executions) > 50 then
    raise sqlstate '22023' using message='Invalid trade idea';
  end if;
  insert into public.trade_ideas(user_id) values(auth.uid()) returning id into v_idea;
  for v_execution in select value from jsonb_array_elements(p_executions) loop
    v_saved := public.save_trade(p_shared || v_execution);
    update public.trades set "ideaId"=v_idea where id=(v_saved->>'id')::uuid and user_id=auth.uid();
    v_output := v_output || jsonb_build_array(v_saved || jsonb_build_object('ideaId',v_idea));
  end loop;
  return v_output;
end $$;
revoke all on function public.save_trade_idea(jsonb,jsonb) from public,anon;
grant execute on function public.save_trade_idea(jsonb,jsonb) to authenticated;

-- Link existing executions (on different accounts) into one idea. The
-- earliest execution's idea is kept; nothing else about the trades changes.
create function public.link_trade_executions(p_trade_ids uuid[])
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_idea uuid; v_found integer;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  if p_trade_ids is null or cardinality(p_trade_ids) < 2 or cardinality(p_trade_ids) > 50 then
    raise sqlstate '22023' using message='Choose between 2 and 50 operations';
  end if;
  perform 1 from public.trades where user_id=auth.uid() and id=any(p_trade_ids) for update;
  get diagnostics v_found = row_count;
  if v_found <> (select count(distinct x) from unnest(p_trade_ids) x) then
    raise sqlstate 'P0002' using message='Operation not found';
  end if;
  select "ideaId" into v_idea from public.trades where user_id=auth.uid() and id=any(p_trade_ids)
    order by date nulls last,"tradeTime" nulls last,created_at,id limit 1;
  -- Every execution moves to the kept idea, including siblings of the chosen trades.
  update public.trades set "ideaId"=v_idea,version=version+1,updated_at=now()
    where user_id=auth.uid() and "ideaId"<>v_idea
      and "ideaId" in (select "ideaId" from public.trades where user_id=auth.uid() and id=any(p_trade_ids));
  return v_idea;
exception when unique_violation then
  raise sqlstate '22023' using message='An idea can have only one execution per account';
end $$;
revoke all on function public.link_trade_executions(uuid[]) from public,anon;
grant execute on function public.link_trade_executions(uuid[]) to authenticated;

create function public.unlink_trade_execution(p_trade_id uuid)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_idea uuid;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  perform 1 from public.trades where id=p_trade_id and user_id=auth.uid() for update;
  if not found then raise sqlstate 'P0002' using message='Operation not found'; end if;
  insert into public.trade_ideas(user_id) values(auth.uid()) returning id into v_idea;
  update public.trades set "ideaId"=v_idea,version=version+1,updated_at=now() where id=p_trade_id and user_id=auth.uid();
  return v_idea;
end $$;
revoke all on function public.unlink_trade_execution(uuid) from public,anon;
grant execute on function public.unlink_trade_execution(uuid) to authenticated;
