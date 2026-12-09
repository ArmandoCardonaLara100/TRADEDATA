-- December 8 redesign, phase 2: the simplified instrument card.
-- Additive only. Each watched instrument can keep one chart photo and a note.
-- Existing rows keep their bias and key levels; the new columns start empty.

-- 1. New optional fields on watched instruments.
alter table public.session_instruments
  add column note text not null default '' check (length(note) <= 1000),
  add column image_path text not null default '' check (
    image_path = '' or image_path ~ '^[0-9a-f-]{36}/answers/[0-9a-f-]{36}\.(png|jpg|webp)$');

-- 2. A chart photo path is kept only when it is in the caller's own folder.
create or replace function public.session_instrument_image(p_item jsonb)
returns text language sql stable security invoker set search_path = '' as $$
  select case when coalesce(p_item->>'imagePath','') ~ '^[0-9a-f-]{36}/answers/[0-9a-f-]{36}\.(png|jpg|webp)$'
    and split_part(p_item->>'imagePath','/',1) = auth.uid()::text then p_item->>'imagePath' else '' end
$$;
revoke all on function public.session_instrument_image(jsonb) from public,anon;
grant execute on function public.session_instrument_image(jsonb) to authenticated;

-- 3. Starting and editing a session also save the note and the chart photo.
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
      insert into public.session_instruments(session_id,user_id,symbol,instrument_id,bias,levels,note,image_path,sort_order)
      values(p_id,auth.uid(),v_symbol,v_instrument,coalesce(v_item->>'bias','neutral'),coalesce(v_item->>'levels',''),
      left(coalesce(v_item->>'note',''),1000),public.session_instrument_image(v_item),v_index);
    end loop;
  end if;
  return p_id;
end $$;

-- 4. Chart photos up to 10 MB (uploaded straight to storage, not through the app server).
update storage.buckets set file_size_limit = 10485760 where id = 'session-evidence';
