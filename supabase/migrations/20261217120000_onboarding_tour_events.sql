-- December 9, change 3: events of the onboarding tours ("Guíame").
-- Additive only: existing events and metadata rules are unchanged; the
-- onboarding feature and two metadata keys (tour_key, tour_step) are allowed.

alter table public.analytics_events drop constraint analytics_events_pair_check;
alter table public.analytics_events add constraint analytics_events_pair_check check (
  (feature = 'overview' and event_name in ('overview_viewed', 'pdf_exported'))
  or (feature = 'trading_journal' and event_name in ('journal_viewed', 'trade_created', 'trade_updated', 'trade_deleted', 'instrument_saved', 'strategy_saved',
      'import_started', 'import_mapped', 'import_completed', 'import_undone', 'import_failed'))
  or (feature = 'statistics' and event_name in ('statistics_viewed', 'statistics_filter_changed', 'statistics_pdf_exported'))
  or (feature = 'calendar' and event_name in ('calendar_viewed', 'calendar_day_opened'))
  or (feature = 'monte_carlo' and event_name in ('monte_carlo_viewed', 'simulation_run'))
  or (feature = 'funded_accounts' and event_name = 'funded_accounts_viewed')
  or (feature = 'news' and event_name in ('news_viewed', 'news_filter_changed', 'news_article_opened'))
  or (feature = 'review' and event_name in ('review_viewed', 'review_submitted'))
  or (feature = 'trade_sharing' and event_name in ('trade_share_created', 'trade_share_revoked'))
  or (feature = 'onboarding' and event_name in ('tour_started', 'tour_step_viewed', 'tour_skipped', 'tour_completed', 'tour_import_clicked', 'tour_target_missing'))
);

create or replace function public.record_analytics_event(
  p_feature text,
  p_event_name text,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_metadata jsonb := coalesce(p_metadata, '{}'::jsonb);
  v_key text;
  v_simulation_size numeric;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if jsonb_typeof(v_metadata) <> 'object' or pg_column_size(v_metadata) > 512 then
    raise exception 'Invalid analytics metadata' using errcode = '22023';
  end if;
  for v_key in select jsonb_object_keys(v_metadata) loop
    if v_key not in ('export_type', 'filter_name', 'simulation_size', 'category', 'tour_key', 'tour_step') then
      raise exception 'Unsupported analytics metadata key' using errcode = '22023';
    end if;
  end loop;

  if v_metadata ? 'export_type' then
    if p_feature <> 'overview' or p_event_name <> 'pdf_exported'
       or jsonb_typeof(v_metadata->'export_type') <> 'string'
       or v_metadata->>'export_type' <> 'account_pdf' then
      raise exception 'Invalid analytics export metadata' using errcode = '22023';
    end if;
  end if;
  if v_metadata ? 'filter_name' then
    if p_feature <> 'news' or p_event_name <> 'news_filter_changed'
       or jsonb_typeof(v_metadata->'filter_name') <> 'string'
       or v_metadata->>'filter_name' not in ('currency', 'country', 'category', 'search') then
      raise exception 'Invalid analytics filter metadata' using errcode = '22023';
    end if;
  end if;
  if v_metadata ? 'category' then
    if p_feature <> 'news' or p_event_name <> 'news_article_opened'
       or jsonb_typeof(v_metadata->'category') <> 'string'
       or v_metadata->>'category' not in ('latest', 'stocks', 'forex', 'crypto') then
      raise exception 'Invalid analytics category metadata' using errcode = '22023';
    end if;
  end if;
  if v_metadata ? 'simulation_size' then
    if p_feature <> 'monte_carlo' or p_event_name <> 'simulation_run'
       or jsonb_typeof(v_metadata->'simulation_size') <> 'number' then
      raise exception 'Invalid analytics simulation metadata' using errcode = '22023';
    end if;
    v_simulation_size := (v_metadata->>'simulation_size')::numeric;
    if v_simulation_size < 1 or v_simulation_size > 1000 or mod(v_simulation_size, 1) <> 0 then
      raise exception 'Invalid analytics simulation metadata' using errcode = '22023';
    end if;
  end if;

  -- Onboarding tours: which tour and which step, nothing else.
  if v_metadata ? 'tour_key' then
    if p_feature <> 'onboarding' or jsonb_typeof(v_metadata->'tour_key') <> 'string'
       or v_metadata->>'tour_key' !~ '^[a-z_-]{1,30}$' then
      raise exception 'Invalid analytics tour metadata' using errcode = '22023';
    end if;
  end if;
  if v_metadata ? 'tour_step' then
    if p_feature <> 'onboarding' or jsonb_typeof(v_metadata->'tour_step') <> 'number'
       or (v_metadata->>'tour_step')::numeric not between 0 and 50 or mod((v_metadata->>'tour_step')::numeric, 1) <> 0 then
      raise exception 'Invalid analytics tour metadata' using errcode = '22023';
    end if;
  end if;

  insert into public.analytics_events (user_id, feature, event_name, metadata)
  values (v_user_id, p_feature, p_event_name, v_metadata);
end;
$$;

revoke all on function public.record_analytics_event(text, text, jsonb) from public,anon;
grant execute on function public.record_analytics_event(text, text, jsonb) to authenticated;
