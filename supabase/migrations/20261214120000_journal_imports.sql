-- December 8 redesign, phase 4: import a journal from another app or a spreadsheet.
-- Additive only. Nothing is saved as a trade until the trader confirms; every
-- imported trade is remembered by its import row, so an import can be undone for
-- 7 days without touching trades that existed before or were edited afterwards.

-- 1. The trader's own names for catalog instruments (GOLD -> XAUUSD, NAS100 -> US100…).
create table public.user_symbol_aliases (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  alias text not null check (alias ~ '^[A-Z0-9._/!-]{1,30}$'),
  instrument_id text not null references public.instruments(id),
  created_at timestamptz not null default now(),
  primary key (user_id,alias)
);

-- 2. Column matching remembered per source and set of column names.
create table public.import_mappings (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  source text not null check (source ~ '^[a-z0-9_]{1,30}$'),
  header_signature text not null check (header_signature ~ '^[0-9a-f]{64}$'),
  mapping jsonb not null check (jsonb_typeof(mapping)='object' and octet_length(mapping::text) <= 20000),
  updated_at timestamptz not null default now(),
  primary key (user_id,source,header_signature)
);

-- 3. One row per import, from upload to import (or undo).
create table public.import_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  source text not null check (source ~ '^[a-z0-9_]{1,30}$'),
  file_name text not null check (length(file_name) between 1 and 200),
  file_sha256 text check (file_sha256 is null or file_sha256 ~ '^[0-9a-f]{64}$'),
  file_bytes bigint check (file_bytes is null or file_bytes >= 0),
  status text not null default 'uploaded' check (status in ('uploaded','parsing','mapping','ready','importing','imported','undone','failed')),
  account_id uuid references public.trading_accounts(id) on delete set null,
  timezone text check (timezone is null or length(timezone) <= 64),
  stats jsonb not null default '{}'::jsonb check (jsonb_typeof(stats)='object' and octet_length(stats::text) <= 200000),
  created_at timestamptz not null default now(),
  imported_at timestamptz,
  undo_until timestamptz
);
create index import_jobs_owner on public.import_jobs(user_id,created_at desc);
create index import_jobs_file on public.import_jobs(user_id,file_sha256);

-- 4. Every row of the file: as read, as mapped, its issues and, once imported, its trade.
create table public.import_rows (
  job_id uuid not null references public.import_jobs(id) on delete cascade,
  row_index integer not null check (row_index >= 0 and row_index < 20000),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  raw jsonb not null check (jsonb_typeof(raw)='object' and octet_length(raw::text) <= 60000),
  mapped jsonb check (mapped is null or (jsonb_typeof(mapped)='object' and octet_length(mapped::text) <= 60000)),
  issues jsonb not null default '[]'::jsonb check (jsonb_typeof(issues)='array'),
  status text not null default 'needs_fix' check (status in ('ready','needs_fix','duplicate','skipped')),
  trade_id uuid,
  trade_version integer,
  primary key (job_id,row_index)
);
create index import_rows_trade on public.import_rows(trade_id) where trade_id is not null;

do $$
declare t text;
begin
  foreach t in array array['user_symbol_aliases','import_mappings','import_jobs','import_rows'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('create policy own_records on public.%I for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)',t);
    execute format('revoke all on public.%I from public,anon',t);
    execute format('grant select,insert,update,delete on public.%I to authenticated',t);
  end loop;
end $$;

-- 5. Import the next batch of ready rows through the same path as the journal
--    (save_trade_idea -> save_trade). Batches keep each call short.
create function public.commit_import_batch(p_job uuid,p_limit integer default 150)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_job public.import_jobs; v_row record; v_saved jsonb; v_id uuid; v_done integer := 0; v_left integer;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  select * into v_job from public.import_jobs where id=p_job and user_id=auth.uid() for update;
  if v_job.id is null then raise sqlstate 'P0002' using message='Import not found'; end if;
  if v_job.status not in ('ready','importing') then raise sqlstate '22023' using message='This import cannot be imported now'; end if;
  update public.import_jobs set status='importing' where id=p_job;
  for v_row in select row_index,mapped from public.import_rows
    where job_id=p_job and user_id=auth.uid() and status='ready' and trade_id is null and mapped ? 'shared'
    order by row_index limit least(greatest(p_limit,1),500)
  loop
    v_saved := public.save_trade_idea(v_row.mapped->'shared',v_row.mapped->'executions');
    v_id := (v_saved->0->>'id')::uuid;
    update public.import_rows set trade_id=v_id,trade_version=(select version from public.trades where id=v_id)
      where job_id=p_job and row_index=v_row.row_index;
    v_done := v_done+1;
  end loop;
  select count(*) into v_left from public.import_rows where job_id=p_job and status='ready' and trade_id is null and mapped ? 'shared';
  if v_left=0 then
    update public.import_jobs set status='imported',imported_at=now(),undo_until=now()+interval '7 days' where id=p_job;
  end if;
  return jsonb_build_object('imported',v_done,'remaining',v_left);
end $$;
revoke all on function public.commit_import_batch(uuid,integer) from public,anon;
grant execute on function public.commit_import_batch(uuid,integer) to authenticated;

-- 6. Undo (within 7 days): delete exactly the trades this import created, unless a
--    trade was edited after the import, which is kept and reported.
create function public.undo_import_batch(p_job uuid,p_limit integer default 300)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_job public.import_jobs; v_row record; v_removed integer := 0; v_kept integer := 0; v_left integer; v_count integer;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  select * into v_job from public.import_jobs where id=p_job and user_id=auth.uid() for update;
  if v_job.id is null then raise sqlstate 'P0002' using message='Import not found'; end if;
  if v_job.status not in ('imported','importing') or v_job.undo_until is null and v_job.status='imported' then
    raise sqlstate '22023' using message='This import cannot be undone';
  end if;
  if v_job.undo_until is not null and v_job.undo_until < now() then raise sqlstate '22023' using message='The 7 days to undo this import have passed'; end if;
  for v_row in select row_index,trade_id,trade_version from public.import_rows
    where job_id=p_job and user_id=auth.uid() and trade_id is not null order by row_index limit least(greatest(p_limit,1),1000)
  loop
    delete from public.trades where id=v_row.trade_id and user_id=auth.uid() and version=v_row.trade_version;
    get diagnostics v_count = row_count;
    if v_count=1 then v_removed := v_removed+1;
    elsif exists(select 1 from public.trades where id=v_row.trade_id and user_id=auth.uid()) then v_kept := v_kept+1;
    end if;
    update public.import_rows set trade_id=null,status=case when v_count=1 then 'skipped' else status end,
      issues=case when v_count=1 then issues else issues || '["kept_after_edit"]'::jsonb end
      where job_id=p_job and row_index=v_row.row_index;
  end loop;
  select count(*) into v_left from public.import_rows where job_id=p_job and trade_id is not null;
  if v_left=0 then
    update public.import_jobs set status='undone',
      stats=stats || jsonb_build_object('undoneAt',now(),'keptAfterEdit',coalesce((stats->>'keptAfterEdit')::integer,0)+v_kept)
      where id=p_job;
  elsif v_kept>0 then
    update public.import_jobs set stats=stats || jsonb_build_object('keptAfterEdit',coalesce((stats->>'keptAfterEdit')::integer,0)+v_kept) where id=p_job;
  end if;
  return jsonb_build_object('removed',v_removed,'kept',v_kept,'remaining',v_left);
end $$;
revoke all on function public.undo_import_batch(uuid,integer) from public,anon;
grant execute on function public.undo_import_batch(uuid,integer) to authenticated;

-- 7. Uploaded files, in each owner's own folder (up to 50 MB each).
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('journal-imports','journal-imports',false,52428800,null)
on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit;
create policy journal_imports_read on storage.objects for select to authenticated
using (bucket_id='journal-imports' and (storage.foldername(name))[1]=(select auth.uid()::text));
create policy journal_imports_insert on storage.objects for insert to authenticated
with check (bucket_id='journal-imports' and (storage.foldername(name))[1]=(select auth.uid()::text));
create policy journal_imports_delete on storage.objects for delete to authenticated
using (bucket_id='journal-imports' and (storage.foldername(name))[1]=(select auth.uid()::text));

-- 8. Product events for imports (no metadata: the analytics rules keep it minimal).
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
);
