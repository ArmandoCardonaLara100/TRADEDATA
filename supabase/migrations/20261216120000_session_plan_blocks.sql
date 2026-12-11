-- December 9, change 2: "Plan y reglas" becomes part of the session format.
-- Additive only. No existing row is rewritten:
--  * formats keep plan_blocks = null until the trader saves them; the app
--    shows the default plan (title, today's rules from the saved plan,
--    intention) for a format without one, so nothing is duplicated and no
--    customised format is overwritten;
--  * sessions keep their columns; new sessions also keep today's plan
--    answers (the plan blocks themselves go in the existing template snapshot).
--    Older sessions have '{}' and are shown as before.

-- 1. The plan part of a format.
alter table public.session_templates
  add column plan_blocks jsonb check (plan_blocks is null or (jsonb_typeof(plan_blocks)='array'
    and jsonb_array_length(plan_blocks) <= 40 and octet_length(plan_blocks::text) <= 30000));

-- 2. Today's plan answers of a session (checklist as adjusted that day, numbers, text).
alter table public.trading_sessions
  add column plan_answers jsonb not null default '{}'::jsonb
    check (jsonb_typeof(plan_answers)='object' and octet_length(plan_answers::text) <= 60000);

-- 3. The session records view gains the new column (appended at the end).
create or replace view public.trading_session_records with (security_invoker=true) as
select s.id,s.user_id,s.started_at,s.ended_at,s.local_date,s.markets,s.rest,s.focus,s.emotional,s.intention,s.rules,s.notes,
  s.screenshot_path<>'' as has_screenshot,s.shared,s.followed_plan,s.went_well,s.to_improve,s.scenarios,
  s.template,s.pre_answers,s.post_answers,s.lesson,s.execution_rating,s.post_completed_at,s.plan_answers
from public.trading_sessions s;

-- 4. Starting a session also keeps today's plan answers. Plan answers are
-- written only here: a session's plan is never rewritten afterwards.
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
  insert into public.trading_sessions(user_id,local_date,markets,rest,focus,emotional,intention,rules,notes,shared,scenarios,template,pre_answers,plan_answers)
  values(auth.uid(),(p_data->>'localDate')::date,
    coalesce((select array_agg(value) from jsonb_array_elements_text(coalesce(p_data->'markets','[]'))),array[]::text[]),
    nullif(p_data->>'rest','')::smallint,nullif(p_data->>'focus','')::smallint,nullif(p_data->>'emotional','')::smallint,
    coalesce(p_data->>'intention',''),coalesce(p_data->'rules','{}'),coalesce(p_data->>'notes',''),coalesce((p_data->>'shared')::boolean,false),
    coalesce(p_data->>'scenarios',''),p_data->'template',coalesce(p_data->'preAnswers','{}'),coalesce(p_data->'planAnswers','{}'))
  returning id into v_id;
  delete from public.session_drafts where user_id=auth.uid();
  update public.session_templates set used_count=used_count+1 where user_id=auth.uid() and id::text=p_data->'template'->>'id';
  for v_item in select value from jsonb_array_elements(coalesce(p_data->'instruments','[]')) loop
    v_index := v_index+1;
    select o_symbol,o_instrument into v_symbol,v_instrument from public.session_instrument_values(v_item);
    insert into public.session_instruments(session_id,user_id,symbol,instrument_id,bias,levels,note,image_path,sort_order)
    values(v_id,auth.uid(),v_symbol,v_instrument,coalesce(v_item->>'bias','neutral'),coalesce(v_item->>'levels',''),
      left(coalesce(v_item->>'note',''),1000),public.session_instrument_image(v_item),v_index);
  end loop;
  insert into public.session_accounts(session_id,account_id,user_id,risk_pct)
    select v_id,(value->>'accountId')::uuid,auth.uid(),nullif(value->>'riskPct','')::numeric from jsonb_array_elements(coalesce(p_data->'accounts','[]'));
  if coalesce((p_data->>'savePlan')::boolean,false) then
    insert into public.trading_plans(user_id,rules,intention) values(auth.uid(),coalesce(p_data->'rules','{}'),coalesce(p_data->>'intention',''))
    on conflict(user_id) do update set rules=excluded.rules,intention=excluded.intention,updated_at=now();
  end if;
  return v_id;
end $$;
