-- Customisable trading-session journal (pre-market and post-market) and the
-- user guide's saved state. Additive only: existing sessions keep every value;
-- they have no template snapshot and are shown with the original format.
-- The trade journal (trades table, save_trade) is not touched.

-- 1. User guide state, kept with the user's other preferences.
alter table public.preferences add column guide jsonb not null default '{}'::jsonb
  check (jsonb_typeof(guide)='object' and octet_length(guide::text) <= 4000);

-- 2. Templates: each user's own. Blocks are validated by the server; the
-- database bounds their size.
create table public.session_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 60),
  preset text check (preset is null or preset ~ '^[a-z_]{1,30}$'),
  pre_blocks jsonb not null default '[]'::jsonb check (jsonb_typeof(pre_blocks)='array' and jsonb_array_length(pre_blocks) <= 40),
  post_blocks jsonb not null default '[]'::jsonb check (jsonb_typeof(post_blocks)='array' and jsonb_array_length(post_blocks) <= 40),
  is_default boolean not null default false,
  used_count integer not null default 0 check (used_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (octet_length(pre_blocks::text)+octet_length(post_blocks::text) <= 60000),
  unique(id,user_id)
);
create unique index session_templates_one_default on public.session_templates(user_id) where is_default;
create index session_templates_owner on public.session_templates(user_id,updated_at desc);

-- 3. Pre-market being filled in, saved as the user types (one per user).
create table public.session_drafts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  template_id uuid references public.session_templates(id) on delete set null,
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data)='object' and octet_length(data::text) <= 60000),
  updated_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['session_templates','session_drafts'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('create policy own_records on public.%I for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)',t);
    execute format('revoke all on public.%I from public,anon',t);
    execute format('grant select,insert,update,delete on public.%I to authenticated',t);
  end loop;
end $$;

-- 4. Sessions keep a snapshot of the template used and its answers.
alter table public.trading_sessions
  add column template jsonb check (template is null or (jsonb_typeof(template)='object' and octet_length(template::text) <= 60000)),
  add column pre_answers jsonb not null default '{}'::jsonb check (jsonb_typeof(pre_answers)='object' and octet_length(pre_answers::text) <= 60000),
  add column post_answers jsonb not null default '{}'::jsonb check (jsonb_typeof(post_answers)='object' and octet_length(post_answers::text) <= 60000),
  add column lesson text not null default '' check (length(lesson) <= 1000),
  add column execution_rating smallint check (execution_rating between 1 and 5),
  add column post_completed_at timestamptz;

create or replace view public.trading_session_records with (security_invoker=true) as
select s.id,s.user_id,s.started_at,s.ended_at,s.local_date,s.markets,s.rest,s.focus,s.emotional,s.intention,s.rules,s.notes,
  s.screenshot_path<>'' as has_screenshot,s.shared,s.followed_plan,s.went_well,s.to_improve,s.scenarios,
  s.template,s.pre_answers,s.post_answers,s.lesson,s.execution_rating,s.post_completed_at
from public.trading_sessions s;

create or replace function public.start_trading_session(p_data jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_id uuid; v_item jsonb; v_index integer := 0; v_accounts integer; v_symbol text; v_instrument text;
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
  insert into public.trading_sessions(user_id,local_date,markets,rest,focus,emotional,intention,rules,notes,shared,scenarios,template,pre_answers)
  values(auth.uid(),(p_data->>'localDate')::date,
    coalesce((select array_agg(value) from jsonb_array_elements_text(coalesce(p_data->'markets','[]'))),array[]::text[]),
    nullif(p_data->>'rest','')::smallint,nullif(p_data->>'focus','')::smallint,nullif(p_data->>'emotional','')::smallint,
    coalesce(p_data->>'intention',''),coalesce(p_data->'rules','{}'),coalesce(p_data->>'notes',''),coalesce((p_data->>'shared')::boolean,false),
    coalesce(p_data->>'scenarios',''),p_data->'template',coalesce(p_data->'preAnswers','{}'))
  returning id into v_id;
  delete from public.session_drafts where user_id=auth.uid();
  update public.session_templates set used_count=used_count+1 where user_id=auth.uid() and id::text=p_data->'template'->>'id';
  for v_item in select value from jsonb_array_elements(coalesce(p_data->'instruments','[]')) loop
    v_index := v_index+1;
    select o_symbol,o_instrument into v_symbol,v_instrument from public.session_instrument_values(v_item);
    insert into public.session_instruments(session_id,user_id,symbol,instrument_id,bias,levels,sort_order)
    values(v_id,auth.uid(),v_symbol,v_instrument,coalesce(v_item->>'bias','neutral'),coalesce(v_item->>'levels',''),v_index);
  end loop;
  insert into public.session_accounts(session_id,account_id,user_id,risk_pct)
    select v_id,(value->>'accountId')::uuid,auth.uid(),nullif(value->>'riskPct','')::numeric from jsonb_array_elements(coalesce(p_data->'accounts','[]'));
  if coalesce((p_data->>'savePlan')::boolean,false) then
    insert into public.trading_plans(user_id,rules,intention) values(auth.uid(),coalesce(p_data->'rules','{}'),coalesce(p_data->>'intention',''))
    on conflict(user_id) do update set rules=excluded.rules,intention=excluded.intention,updated_at=now();
  end if;
  return v_id;
end $$;


-- 5. Editing a session also saves its answers; the post-market only once closed.
create or replace function public.update_trading_session(p_id uuid,p_data jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_session public.trading_sessions; v_item jsonb; v_index integer := 0; v_symbol text; v_instrument text;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  select * into v_session from public.trading_sessions where id=p_id and user_id=auth.uid() for update;
  if v_session.id is null then raise sqlstate 'P0002' using message='Session not found'; end if;
  if jsonb_typeof(coalesce(p_data->'instruments','[]'))<>'array' or jsonb_array_length(coalesce(p_data->'instruments','[]'))>20 then
    raise sqlstate '22023' using message='Invalid session';
  end if;
  update public.trading_sessions set
    markets=case when p_data ? 'markets' then coalesce((select array_agg(value) from jsonb_array_elements_text(p_data->'markets')),array[]::text[]) else markets end,
    rest=case when p_data ? 'rest' then nullif(p_data->>'rest','')::smallint else rest end,
    focus=case when p_data ? 'focus' then nullif(p_data->>'focus','')::smallint else focus end,
    emotional=case when p_data ? 'emotional' then nullif(p_data->>'emotional','')::smallint else emotional end,
    intention=case when p_data ? 'intention' then coalesce(p_data->>'intention','') else intention end,
    notes=case when p_data ? 'notes' then coalesce(p_data->>'notes','') else notes end,
    scenarios=case when p_data ? 'scenarios' then coalesce(p_data->>'scenarios','') else scenarios end,
    followed_plan=case when ended_at is not null and p_data ? 'followedPlan' then nullif(p_data->>'followedPlan','') else followed_plan end,
    went_well=case when ended_at is not null and p_data ? 'wentWell' then coalesce(p_data->>'wentWell','') else went_well end,
    to_improve=case when ended_at is not null and p_data ? 'toImprove' then coalesce(p_data->>'toImprove','') else to_improve end,
    pre_answers=case when p_data ? 'preAnswers' then coalesce(p_data->'preAnswers','{}') else pre_answers end,
    post_answers=case when ended_at is not null and p_data ? 'postAnswers' then coalesce(p_data->'postAnswers','{}') else post_answers end,
    lesson=case when ended_at is not null and p_data ? 'lesson' then coalesce(p_data->>'lesson','') else lesson end,
    execution_rating=case when ended_at is not null and p_data ? 'executionRating' then nullif(p_data->>'executionRating','')::smallint else execution_rating end,
    post_completed_at=case when ended_at is null then post_completed_at when (p_data->>'postCompleted')::boolean is true then coalesce(post_completed_at,now()) when (p_data->>'postCompleted')::boolean is false then null else post_completed_at end
  where id=p_id and user_id=auth.uid();
  if p_data ? 'instruments' then
    delete from public.session_instruments where session_id=p_id and user_id=auth.uid();
    for v_item in select value from jsonb_array_elements(p_data->'instruments') loop
      v_index := v_index+1;
      select o_symbol,o_instrument into v_symbol,v_instrument from public.session_instrument_values(v_item);
      insert into public.session_instruments(session_id,user_id,symbol,instrument_id,bias,levels,sort_order)
      values(p_id,auth.uid(),v_symbol,v_instrument,coalesce(v_item->>'bias','neutral'),coalesce(v_item->>'levels',''),v_index);
    end loop;
  end if;
  return p_id;
end $$;


-- 6. Images answered in template fields live in the owner's "answers" folder
-- (they can be added before the session exists). Owner only.
create policy session_answer_images_read on storage.objects for select to authenticated
using (bucket_id='session-evidence' and (storage.foldername(name))[1]=(select auth.uid()::text) and (storage.foldername(name))[2]='answers');
create policy session_answer_images_insert on storage.objects for insert to authenticated
with check (bucket_id='session-evidence' and (storage.foldername(name))[1]=(select auth.uid()::text) and (storage.foldername(name))[2]='answers');
