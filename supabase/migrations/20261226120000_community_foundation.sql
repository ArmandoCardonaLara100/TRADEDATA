-- Part 4 — Community foundation (Steps 9 and 10). Additive; safe to run twice. No existing trade, account,
-- friendship or share is deleted. Everything a user can make public goes through security-definer functions
-- and triggers here, so the rules, age, block and filter checks cannot be skipped by calling the API directly.

-- 1. Rules acceptance (versioned, auditable).
create or replace function public.community_rules_version() returns text language sql immutable set search_path = '' as $$ select '2026-12-22'::text $$;
create table if not exists public.community_rules_acceptances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  version text not null,
  language text not null check (language in ('es','en')),
  accepted_at timestamptz not null default now(),
  unique (user_id,version)
);
alter table public.community_rules_acceptances enable row level security;
drop policy if exists own_rules_acceptance on public.community_rules_acceptances;
create policy own_rules_acceptance on public.community_rules_acceptances for select to authenticated using ((select auth.uid())=user_id);
revoke all on public.community_rules_acceptances from public,anon,authenticated;
grant select on public.community_rules_acceptances to authenticated;

-- 2. Age (18+): set at registration by the server, or later by the user through confirm_age(); never by a client write.
alter table public.profiles add column if not exists age_confirmed_at timestamptz;
alter table public.profiles add column if not exists age_confirmation_source text check (age_confirmation_source is null or age_confirmation_source in ('registration','settings'));
create or replace function public.protect_profile_age() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated','anon') and coalesce(current_setting('tradedata.age_confirm',true),'')<>'1' then
    if tg_op='INSERT' then new.age_confirmed_at:=null;new.age_confirmation_source:=null;
    else new.age_confirmed_at:=old.age_confirmed_at;new.age_confirmation_source:=old.age_confirmation_source; end if;
  end if;
  return new;
end $$;
drop trigger if exists profiles_protect_age on public.profiles;
create trigger profiles_protect_age before insert or update on public.profiles for each row execute function public.protect_profile_age();

-- 3. Moderation state per user (only moderators change it).
create table if not exists public.user_moderation (
  user_id uuid primary key references auth.users(id) on delete cascade,
  suspended_at timestamptz,
  suspended_reason text,
  warnings integer not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.user_moderation enable row level security;
drop policy if exists own_moderation on public.user_moderation;
create policy own_moderation on public.user_moderation for select to authenticated using ((select auth.uid())=user_id);
revoke all on public.user_moderation from public,anon,authenticated;
grant select on public.user_moderation to authenticated;

create or replace function public.is_moderator(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.user_roles where user_id=p_user and role='admin')
$$;
create or replace function public.is_suspended(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.user_moderation where user_id=p_user and suspended_at is not null)
$$;
-- May this user publish to others? Current rules accepted, 18+ confirmed, not suspended.
create or replace function public.can_post(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_user is not null
    and exists(select 1 from public.community_rules_acceptances where user_id=p_user and version=public.community_rules_version())
    and exists(select 1 from public.profiles where id=p_user and age_confirmed_at is not null)
    and not public.is_suspended(p_user)
$$;
create or replace function public.require_can_post(p_user uuid) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_user is null then raise sqlstate '42501' using message='Authentication required'; end if;
  if public.is_suspended(p_user) then raise sqlstate '42501' using message='COMMUNITY_SUSPENDED: Your account cannot post right now.'; end if;
  if not exists(select 1 from public.profiles where id=p_user and age_confirmed_at is not null) then raise sqlstate '42501' using message='COMMUNITY_AGE: Confirm you are 18 or older to post.'; end if;
  if not exists(select 1 from public.community_rules_acceptances where user_id=p_user and version=public.community_rules_version()) then raise sqlstate '42501' using message='COMMUNITY_RULES: Accept the community rules to post.'; end if;
end $$;

-- 4. Automatic filter (server-side). Lower case, accents folded, whitespace collapsed; then links, t.me/,
-- wa.me/, phone numbers (9+ digits, prices with a decimal point are not phones), "garantizado", "señales VIP".
create or replace function public.normalize_for_filter(p text) returns text language sql immutable set search_path = '' as $$
  select regexp_replace(lower(translate(coalesce(p,''),'ÁÀÄÂÉÈËÊÍÌÏÎÓÒÖÔÚÙÜÛÑáàäâéèëêíìïîóòöôúùüûñ','AAAAEEEEIIIIOOOOUUUUNaaaaeeeeiiiioooouuuun')),'\s+',' ','g')
$$;
create or replace function public.needs_review(p text) returns boolean language sql immutable set search_path = '' as $$
  with n as (select public.normalize_for_filter(p) t)
  select t ~ '(https?:/ ?/|www ?\.)'
      or t ~ 't ?\. ?me ?/' or t ~ 'wa ?\. ?me ?/'
      or t ~ '\m[a-z0-9-]+\.(com|net|org|io|me|gg|ly|co|app|xyz|info|biz|link|site|online|store|shop|live|tv|club|vip|pro|mx|es|ar|cl|pe)\M'
      or t ~ 'garantizad[oa]s?|\mguaranteed\M'
      or t ~ 'senal(es)? ?vip|\mvip ?signals?\M'
      or exists(select 1 from regexp_matches(t,'\+?\d[\d \-()]{7,}\d','g') m where length(regexp_replace(m[1],'\D','','g'))>=9)
  from n
$$;
grant execute on function public.needs_review(text) to authenticated,anon;

-- 5. Blocks and follows.
create table if not exists public.user_blocks (
  blocker uuid not null references auth.users(id) on delete cascade,
  blocked uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker,blocked),
  check (blocker<>blocked)
);
alter table public.user_blocks enable row level security;
drop policy if exists own_blocks on public.user_blocks;
create policy own_blocks on public.user_blocks for select to authenticated using ((select auth.uid())=blocker);
revoke all on public.user_blocks from public,anon,authenticated;
grant select on public.user_blocks to authenticated;
create or replace function public.blocked_between(p_a uuid,p_b uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_a is not null and p_b is not null and exists(select 1 from public.user_blocks where (blocker=p_a and blocked=p_b) or (blocker=p_b and blocked=p_a))
$$;

create table if not exists public.follows (
  follower uuid not null references auth.users(id) on delete cascade,
  followee uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower,followee),
  check (follower<>followee)
);
create index if not exists follows_followee on public.follows(followee);
alter table public.follows enable row level security;
drop policy if exists own_follows on public.follows;
create policy own_follows on public.follows for select to authenticated using ((select auth.uid()) in (follower,followee));
revoke all on public.follows from public,anon,authenticated;
grant select on public.follows to authenticated;
-- "Amigos" = mutual follows.
create or replace function public.is_mutual(p_a uuid,p_b uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_a is not null and p_b is not null and exists(select 1 from public.follows where follower=p_a and followee=p_b) and exists(select 1 from public.follows where follower=p_b and followee=p_a)
$$;
-- Accepted friendships are mutual follows (the friendship records stay as they are).
insert into public.follows(follower,followee,created_at)
  select requester,addressee,updated_at from public.friendships where status='accepted'
  union all select addressee,requester,updated_at from public.friendships where status='accepted'
on conflict do nothing;
create or replace function public.friendship_follows() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status='accepted' and (tg_op='INSERT' or old.status is distinct from 'accepted') then
    insert into public.follows(follower,followee) values(new.requester,new.addressee),(new.addressee,new.requester) on conflict do nothing;
  end if;
  return null;
end $$;
drop trigger if exists friendship_follows_trigger on public.friendships;
create trigger friendship_follows_trigger after insert or update of status on public.friendships for each row execute function public.friendship_follows();

-- 6. Community profile settings. No row = private; money hidden; nothing shown until the owner picks it.
create table if not exists public.community_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  visibility text not null default 'private' check (visibility in ('private','public')),
  country text check (country is null or country ~ '^[A-Z]{2}$'),
  markets text[] not null default '{}' check (markets <@ array['forex','indices','commodities','crypto','stocks','futures','options']::text[]),
  instruments text[] not null default '{}' check (cardinality(instruments)<=12),
  methodology text[] not null default '{}' check (methodology <@ array['smc_ict','price_action','scalping','swing','order_flow','other']::text[]),
  stats_account_id uuid,
  stats_period text not null default 'all' check (stats_period in ('all','ytd','12m','6m','3m')),
  stats_metrics text[] not null default '{}' check (stats_metrics <@ array['trades','win_rate','avg_r','profit_factor','max_drawdown','r_curve']::text[]),
  show_money boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.community_profiles enable row level security;
drop policy if exists own_community_profile on public.community_profiles;
create policy own_community_profile on public.community_profiles for select to authenticated using ((select auth.uid())=user_id);
revoke all on public.community_profiles from public,anon,authenticated;
grant select on public.community_profiles to authenticated;

-- 7. Moderation state on everything that can be seen by others.
alter table public.trade_shares add column if not exists visibility text not null default 'public' check (visibility in ('private','friends','public'));
-- Existing links stay public (approved); new cards start as "solo yo".
alter table public.trade_shares alter column visibility set default 'private';
alter table public.trade_shares add column if not exists show_amounts boolean not null default false;
alter table public.trade_shares add column if not exists show_screenshot boolean not null default true;
alter table public.trade_shares add column if not exists note text check (note is null or length(note)<=500);
alter table public.trade_shares add column if not exists moderation_status text not null default 'visible' check (moderation_status in ('visible','pending','hidden'));
alter table public.feed_posts add column if not exists moderation_status text not null default 'visible' check (moderation_status in ('visible','pending','hidden'));
alter table public.post_comments add column if not exists moderation_status text not null default 'visible' check (moderation_status in ('visible','pending','hidden'));

-- Only moderation functions (which set tradedata.moderating) change a status, except that new matching
-- content always goes to 'pending'. 'hidden' stays hidden whatever the owner edits.
create or replace function public.guard_moderation(p_old text,p_new text,p_flag boolean) returns text language sql stable set search_path = '' as $$
  select case when coalesce(current_setting('tradedata.moderating',true),'')='1' then p_new
    when coalesce(p_old,'visible')='hidden' then 'hidden'
    when p_flag then 'pending'
    else coalesce(p_old,'visible') end
$$;
create or replace function public.trade_share_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('tradedata.moderating',true),'')='1' then return new; end if;
  new.moderation_status:=public.guard_moderation(case when tg_op='INSERT' then null else old.moderation_status end,new.moderation_status,
    public.needs_review(new.note) and (tg_op='INSERT' or new.note is distinct from old.note));
  -- Making a card visible to others is posting.
  if new.enabled and new.visibility<>'private' and (tg_op='INSERT' or old.visibility='private' or not old.enabled or new.note is distinct from old.note or new.visibility is distinct from old.visibility) then
    perform public.require_can_post(new.user_id);
  end if;
  return new;
end $$;
drop trigger if exists trade_share_guard_trigger on public.trade_shares;
create trigger trade_share_guard_trigger before insert or update on public.trade_shares for each row execute function public.trade_share_guard();

-- Text of a feed post, for the filter.
create or replace function public.feed_post_text(p_kind text,p_ref uuid,p_payload jsonb) returns text language sql stable security definer set search_path = '' as $$
  select case p_kind
    when 'recap' then coalesce(p_payload->>'note','')
    when 'trade' then coalesce((select string_agg(coalesce(notes,''),' ') from public.trades where "ideaId"=p_ref),'')
    when 'premarket' then coalesce((select coalesce(intention,'')||' '||coalesce(notes,'') from public.trading_sessions where id=p_ref),'')
    else '' end
$$;
create or replace function public.feed_post_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('tradedata.moderating',true),'')='1' then return new; end if;
  if tg_op='INSERT' then perform public.require_can_post(new.author); end if;
  new.moderation_status:=public.guard_moderation(case when tg_op='INSERT' then null else old.moderation_status end,new.moderation_status,
    public.needs_review(public.feed_post_text(new.kind,new.ref_id,new.payload)));
  return new;
end $$;
drop trigger if exists feed_post_guard_trigger on public.feed_posts;
create trigger feed_post_guard_trigger before insert or update on public.feed_posts for each row execute function public.feed_post_guard();
-- A shared session or trade whose text changes after posting is checked again.
create or replace function public.recheck_feed_text() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name='trading_sessions' then
    if public.needs_review(coalesce(new.intention,'')||' '||coalesce(new.notes,'')) then update public.feed_posts set moderation_status=public.guard_moderation(moderation_status,moderation_status,true) where kind='premarket' and ref_id=new.id; end if;
  else
    if public.needs_review(new.notes) then update public.feed_posts set moderation_status=public.guard_moderation(moderation_status,moderation_status,true) where kind='trade' and ref_id=new."ideaId"; end if;
  end if;
  return null;
end $$;
drop trigger if exists recheck_session_text on public.trading_sessions;
create trigger recheck_session_text after update of intention,notes on public.trading_sessions for each row execute function public.recheck_feed_text();
drop trigger if exists recheck_trade_text on public.trades;
create trigger recheck_trade_text after update of notes on public.trades for each row execute function public.recheck_feed_text();

create or replace function public.post_comment_guard() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_author uuid;
begin
  if coalesce(current_setting('tradedata.moderating',true),'')='1' then return new; end if;
  if tg_op='INSERT' then
    perform public.require_can_post(new.user_id);
    select author into v_author from public.feed_posts where id=new.post_id;
    if public.blocked_between(v_author,new.user_id) then raise sqlstate 'P0002' using message='Post not found'; end if;
  end if;
  new.moderation_status:=public.guard_moderation(case when tg_op='INSERT' then null else old.moderation_status end,new.moderation_status,
    public.needs_review(new.body) and (tg_op='INSERT' or new.body is distinct from old.body));
  return new;
end $$;
drop trigger if exists post_comment_guard_trigger on public.post_comments;
create trigger post_comment_guard_trigger before insert or update on public.post_comments for each row execute function public.post_comment_guard();

-- Existing shared notes are run through the filter once (nothing is deleted; matches wait for review).
update public.feed_posts set moderation_status='pending' where moderation_status='visible' and public.needs_review(public.feed_post_text(kind,ref_id,payload));
update public.post_comments set moderation_status='pending' where moderation_status='visible' and public.needs_review(body);

-- 8. Reports.
create table if not exists public.content_reports (
  id uuid primary key default gen_random_uuid(),
  reporter uuid not null references auth.users(id) on delete cascade,
  target_type text not null check (target_type in ('profile','card','post','comment')),
  target_id uuid not null,
  target_user uuid not null references auth.users(id) on delete cascade,
  reason text not null check (reason in ('spam','scam','signals','harassment','hate','private_data','impersonation','other')),
  details text check (details is null or length(details)<=500),
  status text not null default 'open' check (status in ('open','resolved','dismissed')),
  created_at timestamptz not null default now(),
  resolved_by uuid references auth.users(id),
  resolved_at timestamptz
);
create unique index if not exists content_reports_open_once on public.content_reports(reporter,target_type,target_id) where status='open';
create index if not exists content_reports_queue on public.content_reports(status,created_at);
alter table public.content_reports enable row level security;
drop policy if exists own_reports on public.content_reports;
create policy own_reports on public.content_reports for select to authenticated using ((select auth.uid())=reporter);
revoke all on public.content_reports from public,anon,authenticated;
grant select on public.content_reports to authenticated;

-- 9. Moderation audit.
create table if not exists public.moderation_actions (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references auth.users(id),
  action text not null check (action in ('hide','restore','approve','warn','suspend','unsuspend','dismiss')),
  target_type text not null check (target_type in ('profile','card','post','comment','user')),
  target_id uuid not null,
  target_user uuid references auth.users(id) on delete set null,
  reason text not null check (length(btrim(reason)) between 3 and 500),
  previous_state text,
  new_state text,
  report_id uuid references public.content_reports(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.moderation_actions enable row level security;
revoke all on public.moderation_actions from public,anon,authenticated;

-- 10. Functions the app calls (as the signed-in user; auth.uid() is the actor, never a parameter).
create or replace function public.accept_community_rules(p_version text,p_language text) returns timestamptz language plpgsql security definer set search_path = '' as $$
declare v_at timestamptz;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  if p_version is distinct from public.community_rules_version() then raise sqlstate '22023' using message='These rules have changed. Read the current version and accept it.'; end if;
  insert into public.community_rules_acceptances(user_id,version,language) values(auth.uid(),p_version,case when p_language='en' then 'en' else 'es' end)
  on conflict (user_id,version) do nothing;
  select accepted_at into v_at from public.community_rules_acceptances where user_id=auth.uid() and version=p_version;
  return v_at;
end $$;
create or replace function public.confirm_age() returns timestamptz language plpgsql security definer set search_path = '' as $$
declare v_at timestamptz;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  perform set_config('tradedata.age_confirm','1',true);
  update public.profiles set age_confirmed_at=coalesce(age_confirmed_at,now()),age_confirmation_source=coalesce(age_confirmation_source,'settings') where id=auth.uid() returning age_confirmed_at into v_at;
  perform set_config('tradedata.age_confirm','',true);
  if v_at is null then raise sqlstate 'P0002' using message='Profile not found'; end if;
  return v_at;
end $$;
create or replace function public.community_status() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('version',public.community_rules_version(),
    'rulesAcceptedAt',(select accepted_at from public.community_rules_acceptances where user_id=auth.uid() and version=public.community_rules_version()),
    'ageConfirmedAt',(select age_confirmed_at from public.profiles where id=auth.uid()),
    'suspended',public.is_suspended(auth.uid()),'warnings',coalesce((select warnings from public.user_moderation where user_id=auth.uid()),0),
    'canPost',public.can_post(auth.uid())) where auth.uid() is not null
$$;

create or replace function public.save_community_profile(p_data jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare v_account uuid := nullif(p_data->>'statsAccountId','')::uuid;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  if v_account is not null and not exists(select 1 from public.trading_accounts where id=v_account and user_id=auth.uid()) then raise sqlstate 'P0002' using message='Trading account not found'; end if;
  insert into public.community_profiles(user_id,visibility,country,markets,instruments,methodology,stats_account_id,stats_period,stats_metrics,show_money,updated_at)
  values(auth.uid(),coalesce(p_data->>'visibility','private'),nullif(upper(p_data->>'country'),''),
    coalesce((select array_agg(x) from jsonb_array_elements_text(p_data->'markets') x),'{}'),
    coalesce((select array_agg(left(upper(btrim(x)),20)) from jsonb_array_elements_text(p_data->'instruments') x where btrim(x)<>''),'{}'),
    coalesce((select array_agg(x) from jsonb_array_elements_text(p_data->'methodology') x),'{}'),
    v_account,coalesce(p_data->>'statsPeriod','all'),coalesce((select array_agg(x) from jsonb_array_elements_text(p_data->'statsMetrics') x),'{}'),
    coalesce((p_data->>'showMoney')::boolean,false),now())
  on conflict (user_id) do update set visibility=excluded.visibility,country=excluded.country,markets=excluded.markets,instruments=excluded.instruments,methodology=excluded.methodology,
    stats_account_id=excluded.stats_account_id,stats_period=excluded.stats_period,stats_metrics=excluded.stats_metrics,show_money=excluded.show_money,updated_at=now();
  -- A public profile is published content.
  if coalesce(p_data->>'visibility','private')='public' then perform public.require_can_post(auth.uid()); end if;
end $$;

create or replace function public.block_user(p_user uuid,p_block boolean) returns boolean language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise sqlstate '42501' using message='Authentication required'; end if;
  if p_user is null or p_user=v_me or not exists(select 1 from public.profiles where id=p_user) then raise sqlstate 'P0002' using message='User not found'; end if;
  if p_block then
    insert into public.user_blocks(blocker,blocked) values(v_me,p_user) on conflict do nothing;
    delete from public.follows where (follower=v_me and followee=p_user) or (follower=p_user and followee=v_me);
    update public.friendships set status='blocked',blocked_by=v_me,updated_at=now() where least(requester,addressee)=least(v_me,p_user) and greatest(requester,addressee)=greatest(v_me,p_user) and status<>'blocked';
    delete from public.friend_permissions where (owner=v_me and friend=p_user) or (owner=p_user and friend=v_me);
  else
    delete from public.user_blocks where blocker=v_me and blocked=p_user;
    delete from public.friendships where least(requester,addressee)=least(v_me,p_user) and greatest(requester,addressee)=greatest(v_me,p_user) and status='blocked' and blocked_by=v_me;
  end if;
  return p_block;
end $$;

create or replace function public.follow_user(p_user uuid,p_follow boolean) returns text language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise sqlstate '42501' using message='Authentication required'; end if;
  if p_user is null or p_user=v_me then raise sqlstate '22023' using message='You cannot follow yourself'; end if;
  if p_follow then
    if public.blocked_between(v_me,p_user) or public.is_suspended(p_user)
      or not (exists(select 1 from public.community_profiles where user_id=p_user and visibility='public') or public.are_friends(v_me,p_user)) then
      raise sqlstate 'P0002' using message='User not found'; end if;
    if (select count(*) from public.follows where follower=v_me and created_at>now()-interval '1 day')>=100 then raise sqlstate '54000' using message='Too many follows today. Try again tomorrow.'; end if;
    insert into public.follows(follower,followee) values(v_me,p_user) on conflict do nothing;
  else
    delete from public.follows where follower=v_me and followee=p_user;
  end if;
  return case when public.is_mutual(v_me,p_user) then 'friends' when exists(select 1 from public.follows where follower=v_me and followee=p_user) then 'following'
    when exists(select 1 from public.follows where follower=p_user and followee=v_me) then 'follower' else 'none' end;
end $$;

create or replace function public.report_content(p_type text,p_id uuid,p_reason text,p_details text default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_user uuid; v_id uuid;
begin
  if v_me is null then raise sqlstate '42501' using message='Authentication required'; end if;
  if p_type not in ('profile','card','post','comment') then raise sqlstate '22023' using message='Unknown content type'; end if;
  if p_reason is null or p_reason not in ('spam','scam','signals','harassment','hate','private_data','impersonation','other') then raise sqlstate '22023' using message='Choose a reason for the report'; end if;
  v_user := case p_type
    when 'profile' then (select id from public.profiles where id=p_id)
    when 'card' then (select user_id from public.trade_shares where id=p_id)
    when 'post' then (select author from public.feed_posts where id=p_id)
    when 'comment' then (select user_id from public.post_comments where id=p_id) end;
  if v_user is null then raise sqlstate 'P0002' using message='Content not found'; end if;
  if v_user=v_me then raise sqlstate '22023' using message='You cannot report your own content'; end if;
  select id into v_id from public.content_reports where reporter=v_me and target_type=p_type and target_id=p_id and status='open';
  if v_id is not null then return v_id; end if;
  if (select count(*) from public.content_reports where reporter=v_me and created_at>now()-interval '1 day')>=20 then raise sqlstate '54000' using message='Too many reports today. Try again tomorrow.'; end if;
  insert into public.content_reports(reporter,target_type,target_id,target_user,reason,details) values(v_me,p_type,p_id,v_user,p_reason,nullif(left(btrim(coalesce(p_details,'')),500),'')) returning id into v_id;
  return v_id;
end $$;

-- Who may see a shared trade card (called by the server with the signed-in viewer, or null).
create or replace function public.card_access(p_share uuid,p_viewer uuid) returns text language sql stable security definer set search_path = '' as $$
  select case
    when s.id is null or not s.enabled then 'none'
    when s.user_id=p_viewer then 'owner'
    when s.moderation_status<>'visible' or public.is_suspended(s.user_id) or public.blocked_between(s.user_id,p_viewer) then 'none'
    when s.visibility='public' then 'public'
    when s.visibility='friends' and public.is_mutual(s.user_id,p_viewer) then 'friend'
    else 'none' end
  from (select 1) x left join public.trade_shares s on s.id=p_share
$$;
revoke all on function public.card_access(uuid,uuid) from public,anon,authenticated;
do $$ begin if exists(select 1 from pg_roles where rolname='service_role') then grant execute on function public.card_access(uuid,uuid) to service_role; end if; end $$;

-- A profile as the viewer may see it. Private, suspended, blocked or unknown all look the same: unavailable.
create or replace function public.public_profile(p_username text) returns jsonb language sql stable security definer set search_path = '' as $$
  with p as (select pr.id,pr.name,pr.username,pr.avatar_data,pr.created_at,c.* from public.profiles pr left join public.community_profiles c on c.user_id=pr.id where pr.username=lower(btrim(p_username)))
  select case
    when p.id is null then jsonb_build_object('status','unavailable')
    when p.id<>coalesce(auth.uid(),'00000000-0000-0000-0000-000000000000'::uuid) and (coalesce(p.visibility,'private')<>'public' or public.is_suspended(p.id) or public.blocked_between(p.id,auth.uid())) then jsonb_build_object('status','unavailable')
    else jsonb_build_object('status','ok','id',p.id,'mine',p.id=auth.uid(),'public',coalesce(p.visibility,'private')='public',
      'name',case when public.needs_review(p.name) then p.username else p.name end,'username',p.username,'avatar',p.avatar_data,'since',to_char(p.created_at,'YYYY-MM'),
      'country',p.country,'markets',coalesce(to_jsonb(p.markets),'[]'),'instruments',coalesce(to_jsonb(p.instruments),'[]'),'methodology',coalesce(to_jsonb(p.methodology),'[]'),
      'relation',case when auth.uid() is null or p.id=auth.uid() then null when public.is_mutual(auth.uid(),p.id) then 'friends'
        when exists(select 1 from public.follows where follower=auth.uid() and followee=p.id) then 'following'
        when exists(select 1 from public.follows where follower=p.id and followee=auth.uid()) then 'follower' else 'none' end,
      'followers',(select count(*) from public.follows where followee=p.id),'following',(select count(*) from public.follows where follower=p.id)) end
  from (select 1) x left join p on true
$$;
grant execute on function public.public_profile(text) to anon,authenticated;
-- The owner's statistics settings, for the server only (it computes the verified block with the app's analytics).
create or replace function public.profile_stats_config(p_user uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('accountId',c.stats_account_id,'period',c.stats_period,'metrics',to_jsonb(c.stats_metrics),'showMoney',c.show_money)
  from public.community_profiles c join public.trading_accounts a on a.id=c.stats_account_id and a.user_id=c.user_id and a.archived_at is null
  where c.user_id=p_user
$$;
revoke all on function public.profile_stats_config(uuid) from public,anon,authenticated;
do $$ begin if exists(select 1 from pg_roles where rolname='service_role') then grant execute on function public.profile_stats_config(uuid) to service_role; end if; end $$;

-- 11. Moderation (admins only, checked with the database's own role table).
create or replace function public.moderation_queue() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_moderator(auth.uid()) then raise sqlstate '42501' using message='Moderators only'; end if;
  return jsonb_build_object(
   'reports',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'targetType',r.target_type,'targetId',r.target_id,'reason',r.reason,'details',r.details,'createdAt',r.created_at,
      'target',public.public_name(r.target_user),'targetUser',r.target_user,'reporter',public.public_name(r.reporter),'content',public.moderation_content(r.target_type,r.target_id),
      'reports',(select count(*) from public.content_reports x where x.target_type=r.target_type and x.target_id=r.target_id and x.status='open')) order by r.created_at)
     from public.content_reports r where r.status='open'),'[]'),
   'pending',coalesce((select jsonb_agg(x order by x->>'createdAt') from (
      select jsonb_build_object('targetType','card','targetId',s.id,'targetUser',s.user_id,'target',public.public_name(s.user_id),'createdAt',s.updated_at,'content',public.moderation_content('card',s.id)) x from public.trade_shares s where s.moderation_status='pending' and s.enabled
      union all select jsonb_build_object('targetType','post','targetId',p.id,'targetUser',p.author,'target',public.public_name(p.author),'createdAt',p.created_at,'content',public.moderation_content('post',p.id)) from public.feed_posts p where p.moderation_status='pending'
      union all select jsonb_build_object('targetType','comment','targetId',c.id,'targetUser',c.user_id,'target',public.public_name(c.user_id),'createdAt',c.created_at,'content',public.moderation_content('comment',c.id)) from public.post_comments c where c.moderation_status='pending') y),'[]'),
   'suspended',coalesce((select jsonb_agg(jsonb_build_object('user',m.user_id,'name',public.public_name(m.user_id),'since',m.suspended_at,'reason',m.suspended_reason)) from public.user_moderation m where m.suspended_at is not null),'[]'));
end $$;
-- What a moderator needs to judge: the text and state, never amounts or private images.
create or replace function public.moderation_content(p_type text,p_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select case p_type
    when 'card' then (select jsonb_build_object('state',s.moderation_status,'visibility',s.visibility,'note',s.note,'symbol',t.symbol,'direction',t.direction,'date',t.date) from public.trade_shares s join public.trades t on t.id=s.trade_id where s.id=p_id)
    when 'post' then (select jsonb_build_object('state',p.moderation_status,'kind',p.kind,'text',left(public.feed_post_text(p.kind,p.ref_id,p.payload),1200)) from public.feed_posts p where p.id=p_id)
    when 'comment' then (select jsonb_build_object('state',c.moderation_status,'text',c.body) from public.post_comments c where c.id=p_id)
    when 'profile' then (select jsonb_build_object('state',case when public.is_suspended(pr.id) then 'suspended' else 'visible' end,'name',pr.name,'username',pr.username,'visibility',coalesce(c.visibility,'private')) from public.profiles pr left join public.community_profiles c on c.user_id=pr.id where pr.id=p_id)
  end
$$;
revoke all on function public.moderation_content(text,uuid) from public,anon,authenticated;
create or replace function public.moderate(p_action text,p_type text,p_id uuid,p_reason text,p_report uuid default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_admin uuid := auth.uid(); v_user uuid; v_prev text; v_new text;
begin
  if not public.is_moderator(v_admin) then raise sqlstate '42501' using message='Moderators only'; end if;
  if length(btrim(coalesce(p_reason,''))) < 3 then raise sqlstate '22023' using message='Write the reason for this action'; end if;
  perform set_config('tradedata.moderating','1',true);
  if p_action in ('hide','restore','approve') then
    v_new := case when p_action='hide' then 'hidden' else 'visible' end;
    if p_type='card' then select user_id,moderation_status into v_user,v_prev from public.trade_shares where id=p_id for update; update public.trade_shares set moderation_status=v_new where id=p_id;
    elsif p_type='post' then select author,moderation_status into v_user,v_prev from public.feed_posts where id=p_id for update; update public.feed_posts set moderation_status=v_new where id=p_id;
    elsif p_type='comment' then select user_id,moderation_status into v_user,v_prev from public.post_comments where id=p_id for update; update public.post_comments set moderation_status=v_new where id=p_id;
    else raise sqlstate '22023' using message='This content cannot be hidden; suspend the user instead'; end if;
    if v_user is null then raise sqlstate 'P0002' using message='Content not found'; end if;
  elsif p_action in ('warn','suspend','unsuspend') then
    v_user := case p_type when 'user' then p_id when 'profile' then p_id
      when 'card' then (select user_id from public.trade_shares where id=p_id) when 'post' then (select author from public.feed_posts where id=p_id)
      when 'comment' then (select user_id from public.post_comments where id=p_id) end;
    if v_user is null or not exists(select 1 from public.profiles where id=v_user) then raise sqlstate 'P0002' using message='User not found'; end if;
    if v_user=v_admin then raise sqlstate '22023' using message='You cannot moderate yourself'; end if;
    insert into public.user_moderation(user_id) values(v_user) on conflict do nothing;
    select case when suspended_at is null then 'active' else 'suspended' end into v_prev from public.user_moderation where user_id=v_user;
    if p_action='warn' then update public.user_moderation set warnings=warnings+1,updated_at=now() where user_id=v_user;v_new:=v_prev;
      perform public.notify_user(v_user,'platform','platform',jsonb_build_object('kind','moderation_warning','reason',left(btrim(p_reason),300)),'/comunidad/reglas','warn:'||gen_random_uuid());
    elsif p_action='suspend' then update public.user_moderation set suspended_at=coalesce(suspended_at,now()),suspended_reason=left(btrim(p_reason),500),updated_at=now() where user_id=v_user;v_new:='suspended';
      delete from public.follows where follower=v_user;
    else update public.user_moderation set suspended_at=null,suspended_reason=null,updated_at=now() where user_id=v_user;v_new:='active'; end if;
  elsif p_action='dismiss' then
    if p_report is null then raise sqlstate '22023' using message='Choose the report to dismiss'; end if;
    select target_user,status into v_user,v_prev from public.content_reports where id=p_report;v_new:='dismissed';
  else raise sqlstate '22023' using message='Unknown action'; end if;
  insert into public.moderation_actions(admin_id,action,target_type,target_id,target_user,reason,previous_state,new_state,report_id)
    values(v_admin,p_action,p_type,p_id,v_user,btrim(p_reason),v_prev,v_new,p_report);
  -- The open reports on this target are settled by the action.
  update public.content_reports set status=case when p_action='dismiss' then 'dismissed' else 'resolved' end,resolved_by=v_admin,resolved_at=now()
    where status='open' and ((p_report is not null and id=p_report) or (p_action<>'dismiss' and target_type=p_type and target_id=p_id)
      or (p_action in ('warn','suspend') and target_type='profile' and target_id=v_user) or (p_action='suspend' and target_user=v_user));
  perform set_config('tradedata.moderating','',true);
  return jsonb_build_object('previous',v_prev,'new',v_new);
end $$;

-- 12. The friend feed hides blocked users and content that is not visible (authors still see their own, with its state).
create or replace function public.friend_feed(p_kind text default null,p_before timestamptz default null,p_limit integer default 20) returns jsonb language sql stable security definer set search_path = '' as $$
  with visible as (
    select p.* from public.feed_posts p
    where (p_kind is null or p.kind=p_kind) and (p_before is null or p.created_at<p_before)
      and (p.author=auth.uid() or (public.can_view_post(p.id,auth.uid()) and p.moderation_status='visible' and not public.blocked_between(p.author,auth.uid()) and not public.is_suspended(p.author)))
    order by p.created_at desc limit least(greatest(coalesce(p_limit,20),1),50)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',v.id,'kind',v.kind,'createdAt',v.created_at,'author',public.public_name(v.author),'authorId',v.author,'mine',v.author=auth.uid(),'state',v.moderation_status,
    'amounts',public.friend_can(v.author,auth.uid(),'show_amounts'),
    'content',case v.kind
      when 'trade' then (select case when public.friend_can(v.author,auth.uid(),'show_amounts') then s else s-'usd' end from (select public.idea_summary(v.ref_id) s) x)
      when 'premarket' then (select jsonb_build_object('localDate',s.local_date,'markets',s.markets,'intention',s.intention,'notes',left(s.notes,1200),
        'instruments',coalesce((select jsonb_agg(jsonb_build_object('symbol',i.symbol,'bias',i.bias,'levels',i.levels) order by i.sort_order) from public.session_instruments i where i.session_id=s.id),'[]'))
        from public.trading_sessions s where s.id=v.ref_id)
      else case when public.friend_can(v.author,auth.uid(),'show_amounts') then v.payload else v.payload-'usd' end end,
    'likes',(select count(*) from public.post_likes l where l.post_id=v.id),
    'liked',exists(select 1 from public.post_likes l where l.post_id=v.id and l.user_id=auth.uid()),
    'saved',exists(select 1 from public.saved_posts s where s.post_id=v.id and s.user_id=auth.uid()),
    'commentCount',(select count(*) from public.post_comments c where c.post_id=v.id and (c.user_id=auth.uid() or (c.moderation_status='visible' and not public.blocked_between(c.user_id,auth.uid())))),
    'comments',coalesce((select jsonb_agg(x order by x->>'createdAt') from (select jsonb_build_object('id',c.id,'author',public.public_name(c.user_id),'authorId',c.user_id,'body',c.body,'createdAt',c.created_at,'mine',c.user_id=auth.uid(),'state',c.moderation_status) x
      from public.post_comments c where c.post_id=v.id and (c.user_id=auth.uid() or (c.moderation_status='visible' and not public.blocked_between(c.user_id,auth.uid())))
      order by c.created_at desc limit 5) y),'[]')
  ) order by v.created_at desc),'[]') from visible v where auth.uid() is not null
$$;

-- Likes and comments: never between blocked users.
create or replace function public.block_interaction_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.blocked_between((select author from public.feed_posts where id=new.post_id),new.user_id) then raise sqlstate 'P0002' using message='Post not found'; end if;
  return new;
end $$;
drop trigger if exists post_likes_block_guard on public.post_likes;
create trigger post_likes_block_guard before insert on public.post_likes for each row execute function public.block_interaction_guard();
-- Friend requests: never to or from someone blocked.
create or replace function public.friendship_block_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status='pending' and public.blocked_between(new.requester,new.addressee) then raise sqlstate 'P0002' using message='No user with that username or invite'; end if;
  return new;
end $$;
drop trigger if exists friendship_block_guard_trigger on public.friendships;
create trigger friendship_block_guard_trigger before insert or update on public.friendships for each row execute function public.friendship_block_guard();

-- Grants: signed-in users call the community functions; nothing for anonymous visitors except the profile view.
revoke all on function public.accept_community_rules(text,text),public.confirm_age(),public.community_status(),public.save_community_profile(jsonb),public.block_user(uuid,boolean),public.follow_user(uuid,boolean),public.report_content(text,uuid,text,text),public.moderation_queue(),public.moderate(text,text,uuid,text,uuid) from public,anon;
grant execute on function public.accept_community_rules(text,text),public.confirm_age(),public.community_status(),public.save_community_profile(jsonb),public.block_user(uuid,boolean),public.follow_user(uuid,boolean),public.report_content(text,uuid,text,text),public.moderation_queue(),public.moderate(text,text,uuid,text,uuid) to authenticated;
revoke all on function public.require_can_post(uuid),public.can_post(uuid),public.is_suspended(uuid),public.is_moderator(uuid),public.blocked_between(uuid,uuid),public.is_mutual(uuid,uuid),public.feed_post_text(text,uuid,jsonb) from public,anon;
-- Internal checks are not callable directly (they would reveal other users' blocks, follows or status).
revoke all on function public.require_can_post(uuid),public.can_post(uuid),public.is_suspended(uuid),public.is_moderator(uuid),public.blocked_between(uuid,uuid),public.is_mutual(uuid,uuid),public.feed_post_text(text,uuid,jsonb) from authenticated;

-- 13. The signed-in user's own lists (names only, through public_name).
create or replace function public.my_connections() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'following',coalesce((select jsonb_agg(public.public_name(f.followee)||jsonb_build_object('id',f.followee,'mutual',public.is_mutual(auth.uid(),f.followee)) order by f.created_at desc) from public.follows f where f.follower=auth.uid()),'[]'),
    'followers',coalesce((select jsonb_agg(public.public_name(f.follower)||jsonb_build_object('id',f.follower,'mutual',public.is_mutual(auth.uid(),f.follower)) order by f.created_at desc) from public.follows f where f.followee=auth.uid()),'[]'),
    'blocked',coalesce((select jsonb_agg(public.public_name(b.blocked)||jsonb_build_object('id',b.blocked) order by b.created_at desc) from public.user_blocks b where b.blocker=auth.uid()),'[]'))
  where auth.uid() is not null
$$;
revoke all on function public.my_connections() from public,anon;
grant execute on function public.my_connections() to authenticated;
