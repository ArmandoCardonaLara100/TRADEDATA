-- December 8 redesign, phase 3: journal PDF exports built in the background.
-- Additive only. A big report is generated after the request returns, stored in
-- the owner's private folder, and announced with an in-app notification whose
-- download link works for 24 hours. Nothing existing is changed.

-- 1. One row per background export.
create table public.report_exports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','ready','failed')),
  file_name text not null check (file_name ~ '^TradeData_[A-Za-z0-9_-]{1,60}\.pdf$'),
  path text not null default '' check (path = '' or path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.pdf$'),
  pages integer check (pages is null or pages between 0 and 100000),
  bytes bigint check (bytes is null or bytes >= 0),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index report_exports_owner on public.report_exports(user_id,created_at desc);
alter table public.report_exports enable row level security;
create policy own_select on public.report_exports for select to authenticated using ((select auth.uid())=user_id);
create policy own_insert on public.report_exports for insert to authenticated
  with check ((select auth.uid())=user_id and status='pending' and path='' and pages is null and bytes is null and completed_at is null);
create policy own_delete on public.report_exports for delete to authenticated using ((select auth.uid())=user_id);
revoke all on public.report_exports from public,anon,authenticated;
grant select,delete on public.report_exports to authenticated;
grant insert (file_name) on public.report_exports to authenticated;

-- 2. Finishing an export: only the owner, only once. A ready export sends the notification.
create function public.finish_report_export(p_id uuid,p_ok boolean,p_pages integer,p_bytes bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare v_file text;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  update public.report_exports set
    status=case when p_ok then 'ready' else 'failed' end,
    path=case when p_ok then auth.uid()::text||'/'||p_id::text||'.pdf' else '' end,
    pages=case when p_ok then p_pages end,bytes=case when p_ok then p_bytes end,completed_at=now()
  where id=p_id and user_id=auth.uid() and status='pending'
  returning file_name into v_file;
  if v_file is not null and p_ok then
    insert into public.notifications(user_id,type,payload,link)
    values(auth.uid(),'platform',jsonb_build_object('kind','report_ready','pages',p_pages,'fileName',v_file),'/api/report/exports/'||p_id::text);
  end if;
end $$;
revoke all on function public.finish_report_export(uuid,boolean,integer,bigint) from public,anon;
grant execute on function public.finish_report_export(uuid,boolean,integer,bigint) to authenticated;

-- 3. Private storage for the finished files, in each owner's own folder.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('report-exports','report-exports',false,52428800,array['application/pdf'])
on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
create policy report_exports_read on storage.objects for select to authenticated
using (bucket_id='report-exports' and (storage.foldername(name))[1]=(select auth.uid()::text));
create policy report_exports_insert on storage.objects for insert to authenticated
with check (bucket_id='report-exports' and (storage.foldername(name))[1]=(select auth.uid()::text));
create policy report_exports_delete on storage.objects for delete to authenticated
using (bucket_id='report-exports' and (storage.foldername(name))[1]=(select auth.uid()::text));
