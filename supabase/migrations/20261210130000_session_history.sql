-- Trading session history: scenarios, catalog instruments and editing.
-- Additive only. Existing sessions, their instruments, accounts and trades are
-- kept as they are; nothing is deleted or rewritten.

-- 1. The read view gains scenarios (appended so existing columns keep their order).
create or replace view public.trading_session_records with (security_invoker=true) as
select s.id,s.user_id,s.started_at,s.ended_at,s.local_date,s.markets,s.rest,s.focus,s.emotional,s.intention,s.rules,s.notes,
  s.screenshot_path<>'' as has_screenshot,s.shared,s.followed_plan,s.went_well,s.to_improve,s.scenarios
from public.trading_sessions s;

-- Link any session instrument saved since the catalog arrived (idempotent; symbols are not rewritten).
update public.session_instruments set instrument_id=public.catalog_instrument_id(symbol) where instrument_id is null;

-- 2. One session instrument row from a payload item: catalog instruments take
-- their symbol from the catalog; older free-text symbols are still accepted.
create function public.session_instrument_values(p_item jsonb,out o_symbol text,out o_instrument text)
language plpgsql stable security invoker set search_path = '' as $$
begin
  o_instrument := nullif(p_item->>'instrumentId','');
  if o_instrument is not null then
    select symbol into o_symbol from public.instruments where id=o_instrument and active;
    if o_symbol is null then raise sqlstate '22023' using message='Instrument is not in the catalog'; end if;
  else
    o_symbol := upper(btrim(coalesce(p_item->>'symbol','')));
    o_instrument := public.catalog_instrument_id(o_symbol);
  end if;
  if o_symbol='' then raise sqlstate '22023' using message='Choose an instrument'; end if;
end $$;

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
  insert into public.trading_sessions(user_id,local_date,markets,rest,focus,emotional,intention,rules,notes,shared,scenarios)
  values(auth.uid(),(p_data->>'localDate')::date,
    coalesce((select array_agg(value) from jsonb_array_elements_text(coalesce(p_data->'markets','[]'))),array[]::text[]),
    nullif(p_data->>'rest','')::smallint,nullif(p_data->>'focus','')::smallint,nullif(p_data->>'emotional','')::smallint,
    coalesce(p_data->>'intention',''),coalesce(p_data->'rules','{}'),coalesce(p_data->>'notes',''),coalesce((p_data->>'shared')::boolean,false),
    coalesce(p_data->>'scenarios',''))
  returning id into v_id;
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

-- 3. Edit a session of one's own. Only keys present in p_data change; the
-- instrument list is replaced when given. Review fields only once closed.
create function public.update_trading_session(p_id uuid,p_data jsonb)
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
    to_improve=case when ended_at is not null and p_data ? 'toImprove' then coalesce(p_data->>'toImprove','') else to_improve end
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

revoke all on function public.session_instrument_values(jsonb) from public,anon;
grant execute on function public.session_instrument_values(jsonb) to authenticated;
revoke all on function public.update_trading_session(uuid,jsonb) from public,anon;
grant execute on function public.update_trading_session(uuid,jsonb) to authenticated;
