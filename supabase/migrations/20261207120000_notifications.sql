-- Phase 5: notifications and reminders.
-- Notifications are written by trusted code (database jobs, security-definer
-- functions) or, for risk alerts only, by the user for themself. Users read
-- their own, mark them read and delete them.

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null check (type in ('friend_request','friend_activity','reminder','news_alert','risk_alert','platform')),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload)='object' and octet_length(payload::text) <= 4000),
  link text not null default '' check (link='' or link ~ '^/[A-Za-z0-9/_?=&.%-]*$'),
  dedupe_key text check (dedupe_key is null or length(dedupe_key) <= 200),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique(user_id,dedupe_key)
);
create index notifications_owner_recent on public.notifications(user_id,created_at desc);
create index notifications_owner_unread on public.notifications(user_id) where read_at is null;

-- Per kind: on/off, time of day (local), channels. Missing rows use defaults.
create table public.notification_preferences (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('journal','weekly_recap','premarket','news','risk','friend_request','friend_activity','platform')),
  enabled boolean not null,
  time text check (time is null or time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  channels text[] not null default array['in_app']::text[] check (channels <@ array['in_app','email','browser_push']::text[]),
  updated_at timestamptz not null default now(),
  primary key(user_id,kind)
);

alter table public.notifications enable row level security;
alter table public.notification_preferences enable row level security;
create policy own_select on public.notifications for select to authenticated using ((select auth.uid())=user_id);
create policy own_update on public.notifications for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create policy own_delete on public.notifications for delete to authenticated using ((select auth.uid())=user_id);
-- Users may only create risk alerts about their own accounts (see create_own_risk_alert).
create policy own_risk_insert on public.notifications for insert to authenticated with check ((select auth.uid())=user_id and type='risk_alert');
create policy own_records on public.notification_preferences for all to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
revoke all on public.notifications,public.notification_preferences from public,anon,authenticated;
grant select,delete on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant insert (user_id,type,payload,link,dedupe_key) on public.notifications to authenticated;
grant select,insert,update,delete on public.notification_preferences to authenticated;

-- Effective preference for a user and kind (defaults: everything on except friend activity).
create function public.notification_enabled(p_user uuid,p_kind text)
returns boolean language sql stable security definer set search_path = '' as $$
  -- Signed-in callers may only ask about themselves; jobs (no auth.uid) may ask about anyone.
  select case when auth.uid() is not null and auth.uid()<>p_user then false
    else coalesce((select enabled and 'in_app'=any(channels) from public.notification_preferences where user_id=p_user and kind=p_kind),p_kind<>'friend_activity') end
$$;
create function public.notification_time(p_user uuid,p_kind text,p_default text)
returns time language sql stable security definer set search_path = '' as $$
  select coalesce((select time from public.notification_preferences where user_id=p_user and kind=p_kind),p_default)::time
$$;
revoke all on function public.notification_enabled(uuid,text),public.notification_time(uuid,text,text) from public,anon,authenticated;

create function public.mark_notifications_read(p_ids uuid[] default null)
returns integer language plpgsql security invoker set search_path = '' as $$
declare v_count integer;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  update public.notifications set read_at=now() where user_id=auth.uid() and read_at is null and (p_ids is null or id=any(p_ids));
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.mark_notifications_read(uuid[]) from public,anon;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;

-- Risk alerts are computed by the app after a trade is saved; one per stage, day and level.
create function public.create_own_risk_alert(p_payload jsonb,p_dedupe text)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  if not public.notification_enabled(auth.uid(),'risk') then return false; end if;
  if not exists(select 1 from public.trading_accounts where id=(p_payload->>'accountId')::uuid and user_id=auth.uid()) then
    raise sqlstate 'P0002' using message='Account not found';
  end if;
  insert into public.notifications(user_id,type,payload,link,dedupe_key)
  values(auth.uid(),'risk_alert',p_payload,'/funded-accounts?account='||(p_payload->>'accountId'),left('risk:'||p_dedupe,200))
  on conflict (user_id,dedupe_key) do nothing;
  return found;
end $$;
grant execute on function public.notification_enabled(uuid,text) to authenticated;
revoke all on function public.create_own_risk_alert(jsonb,text) from public,anon;
grant execute on function public.create_own_risk_alert(jsonb,text) to authenticated;

-- Currencies that move an instrument (mirror of the app's mapping, for news reminders).
create function public.instrument_currencies(p_symbol text)
returns text[] language plpgsql immutable set search_path = '' as $$
declare s text := regexp_replace(upper(split_part(p_symbol,'.',1)),'[^A-Z0-9]','','g');
begin
  if s in ('NAS100','NDX','US100','US30','DJ30','SPX500','US500','SPX','US2000','USOIL','WTI','UKOIL','BRENT','XTIUSD','XBRUSD','NATGAS') then return array['USD']; end if;
  if s in ('GER40','DE40','GER30','DAX','EU50','FRA40','ESP35') then return array['EUR']; end if;
  if s in ('UK100','FTSE') then return array['GBP']; end if;
  if s in ('JP225','NIKKEI') then return array['JPY']; end if;
  if s ~ '^X(AU|AG|PT|PD)[A-Z]{3}$' then return array[substr(s,4,3)]; end if;
  if s ~ '^(BTC|ETH|SOL|XRP|LTC)(USD|USDT)$' then return array['USD']; end if;
  if s ~ '^[A-Z]{6}$' then return array[substr(s,1,3),substr(s,4,3)]; end if;
  return array[]::text[];
end $$;

-- Reminders, run every few minutes by pg_cron. Idempotent thanks to dedupe keys.
create function public.run_notification_jobs(p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = '' as $$
declare r record; v_local timestamp; v_date date; v_count integer := 0; v_n integer; v_ideas integer; v_net numeric; v_week_start date;
begin
  for r in
    select u.id as user_id,coalesce(p.timezone,'UTC') as tz
    from auth.users u left join public.preferences p on p.user_id=u.id
    where exists(select 1 from public.trading_accounts a where a.user_id=u.id)
  loop
    begin
      v_local := p_now at time zone r.tz;
    exception when others then
      v_local := p_now at time zone 'UTC';
    end;
    v_date := v_local::date;

    -- Fill the journal: 30 min after the day's last recorded trade, if today's trades lack notes.
    if public.notification_enabled(r.user_id,'journal') then
      select count(*) into v_n from public.trades t where t.user_id=r.user_id and t.date=v_date and t.notes='';
      if v_n>0 and (select max(created_at) from public.trades t where t.user_id=r.user_id and t.date=v_date) <= p_now - interval '30 minutes' then
        insert into public.notifications(user_id,type,payload,link,dedupe_key)
        values(r.user_id,'reminder',jsonb_build_object('kind','journal','count',v_n),'/journal','journal:'||v_date)
        on conflict (user_id,dedupe_key) do nothing;
        get diagnostics v_n = row_count; v_count := v_count+v_n;
      end if;
    end if;

    -- Time-of-day reminders wait until the app has stored the user's real timezone.
    -- Weekly recap: Friday at the chosen local time (default 16:00).
    if r.tz<>'UTC' and public.notification_enabled(r.user_id,'weekly_recap') and extract(isodow from v_local)=5
       and v_local::time >= public.notification_time(r.user_id,'weekly_recap','16:00') then
      v_week_start := v_date - 4;
      select count(distinct t."ideaId"),coalesce(sum(t.pnl),0) into v_ideas,v_net from public.trades t
        where t.user_id=r.user_id and t.date between v_week_start and v_date and t.pnl is not null;
      insert into public.notifications(user_id,type,payload,link,dedupe_key)
      values(r.user_id,'reminder',jsonb_build_object('kind','weekly_recap','ideas',v_ideas,'net',round(v_net,2)::text),'/statistics','weekly:'||to_char(v_date,'IYYY-IW'))
      on conflict (user_id,dedupe_key) do nothing;
      get diagnostics v_n = row_count; v_count := v_count+v_n;
    end if;

    -- Premarket: weekdays from the chosen local time (default 06:30) for 3 hours, if no session started today.
    if r.tz<>'UTC' and public.notification_enabled(r.user_id,'premarket') and extract(isodow from v_local) between 1 and 5
       and v_local::time >= public.notification_time(r.user_id,'premarket','06:30')
       and v_local::time < public.notification_time(r.user_id,'premarket','06:30') + interval '3 hours'
       and not exists(select 1 from public.trading_sessions s where s.user_id=r.user_id and s.local_date=v_date) then
      insert into public.notifications(user_id,type,payload,link,dedupe_key)
      values(r.user_id,'reminder',jsonb_build_object('kind','premarket'),'/session','premarket:'||v_date)
      on conflict (user_id,dedupe_key) do nothing;
      get diagnostics v_n = row_count; v_count := v_count+v_n;
    end if;

    -- High-impact news on the user's currencies, 15 minutes before.
    if public.notification_enabled(r.user_id,'news') then
      insert into public.notifications(user_id,type,payload,link,dedupe_key)
      select r.user_id,'news_alert',jsonb_build_object('kind','news','event',e.event,'currency',e.currency,'startsAt',e.starts_at),'/news','news:'||e.id
      from public.economic_events e
      where e.impact='high' and e.starts_at > p_now and e.starts_at <= p_now + interval '15 minutes'
        and e.currency = any(array(
          select distinct unnest(public.instrument_currencies(x.symbol)) from (
            select name as symbol from public.saved_instruments where user_id=r.user_id
            union select symbol from public.trades where user_id=r.user_id and date >= v_date - 90 and symbol<>''
          ) x))
      on conflict (user_id,dedupe_key) do nothing;
      get diagnostics v_n = row_count; v_count := v_count+v_n;
    end if;
  end loop;
  -- Keep the table small: read notifications older than 90 days go away.
  delete from public.notifications where read_at is not null and created_at < p_now - interval '90 days';
  return v_count;
end $$;
revoke all on function public.run_notification_jobs(timestamptz) from public,anon,authenticated;

-- Schedule with pg_cron where available (Supabase). Local test databases skip this.
do $$
begin
  if exists(select 1 from pg_available_extensions where name='pg_cron') then
    create extension if not exists pg_cron;
    perform cron.unschedule(jobid) from cron.job where jobname='tradedata-notifications';
    perform cron.schedule('tradedata-notifications','*/5 * * * *','select public.run_notification_jobs()');
  end if;
end $$;
