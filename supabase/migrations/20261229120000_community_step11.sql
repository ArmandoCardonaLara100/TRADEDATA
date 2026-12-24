-- Dec 23, Part 2 — Community Step 11: closed beta, official communities, posts, forum, limits, auto-hide.
-- Additive and safe to run twice: new tables use "if not exists", functions "create or replace", checks are
-- dropped and re-added with a superset of their values. No existing row is deleted or changed, except that
-- moderation_actions.admin_id may now be null (automatic hides) — existing rows keep their admin.
--
-- Every write goes through security-definer functions that take the actor from auth.uid(); the tables have RLS
-- on and no grants, so a direct API request cannot skip the beta, rules, age, suspension, membership, filter,
-- block or rate-limit checks. Reads for the pages also go through functions that apply the same visibility.

-- 1. Closed beta --------------------------------------------------------------------------------------------
create table if not exists public.community_invites (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9-]{6,32}$'),
  note text check (note is null or length(note)<=200),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  max_uses integer check (max_uses is null or max_uses between 1 and 10000),
  uses integer not null default 0 check (uses>=0),
  revoked_at timestamptz,
  check (max_uses is null or uses<=max_uses)
);
create table if not exists public.community_invite_redemptions (
  id uuid primary key default gen_random_uuid(),
  invite_id uuid not null references public.community_invites(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  redeemed_at timestamptz not null default now(),
  unique (invite_id,user_id)
);
create table if not exists public.community_invite_attempts (
  user_id uuid not null references auth.users(id) on delete cascade,
  attempted_at timestamptz not null default now()
);
create index if not exists community_invite_attempts_user on public.community_invite_attempts(user_id,attempted_at);
create table if not exists public.community_beta_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  source text not null check (source in ('invite','admin')),
  invite_id uuid references public.community_invites(id) on delete set null,
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now()
);
alter table public.community_invites enable row level security;
alter table public.community_invite_redemptions enable row level security;
alter table public.community_invite_attempts enable row level security;
alter table public.community_beta_members enable row level security;
revoke all on public.community_invites,public.community_invite_redemptions,public.community_invite_attempts,public.community_beta_members from public,anon,authenticated;

-- Administrators always have the beta; everyone else needs a row (from an invite).
create or replace function public.has_community_beta(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_user is not null and (public.is_moderator(p_user) or exists(select 1 from public.community_beta_members where user_id=p_user))
$$;
create or replace function public.require_community_beta(p_user uuid) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_community_beta(p_user) then raise sqlstate '42501' using message='COMMUNITY_BETA: Not found'; end if;
end $$;

-- Redeem: one atomic step (the invite row is locked). Invalid, expired, revoked and used-up codes all answer the
-- same way. Attempts are kept even when the code is wrong (no exception), and limited to 10 per hour.
create or replace function public.redeem_community_invite(p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_code text := upper(btrim(coalesce(p_code,''))); v_invite public.community_invites;
begin
  if v_me is null then raise sqlstate '42501' using message='Authentication required'; end if;
  if public.has_community_beta(v_me) then return jsonb_build_object('status','already'); end if;
  if (select count(*) from public.community_invite_attempts where user_id=v_me and attempted_at>now()-interval '1 hour')>=10 then return jsonb_build_object('status','limit'); end if;
  insert into public.community_invite_attempts(user_id) values(v_me);
  select * into v_invite from public.community_invites where code=v_code for update;
  if v_invite.id is null or v_invite.revoked_at is not null or (v_invite.expires_at is not null and v_invite.expires_at<=now())
     or (v_invite.max_uses is not null and v_invite.uses>=v_invite.max_uses)
     or exists(select 1 from public.community_invite_redemptions where invite_id=v_invite.id and user_id=v_me) then
    return jsonb_build_object('status','invalid');
  end if;
  insert into public.community_invite_redemptions(invite_id,user_id) values(v_invite.id,v_me);
  update public.community_invites set uses=uses+1 where id=v_invite.id;
  insert into public.community_beta_members(user_id,source,invite_id) values(v_me,'invite',v_invite.id) on conflict (user_id) do nothing;
  return jsonb_build_object('status','ok');
end $$;

create or replace function public.admin_create_invite(p_code text,p_note text,p_expires timestamptz,p_max_uses integer) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_code text := upper(btrim(coalesce(p_code,''))); v_id uuid;
begin
  if not public.is_moderator(auth.uid()) then raise sqlstate '42501' using message='Moderators only'; end if;
  if v_code='' then v_code := 'TD-'||upper(substr(encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex'),1,4))||'-'||upper(substr(encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex'),1,4)); end if;
  if v_code !~ '^[A-Z0-9-]{6,32}$' then raise sqlstate '22023' using message='Use 6 to 32 letters, numbers or dashes'; end if;
  if p_expires is not null and p_expires<=now() then raise sqlstate '22023' using message='The expiry must be in the future'; end if;
  if exists(select 1 from public.community_invites where code=v_code) then raise sqlstate '23505' using message='That code already exists'; end if;
  insert into public.community_invites(code,note,created_by,expires_at,max_uses) values(v_code,nullif(left(btrim(coalesce(p_note,'')),200),''),auth.uid(),p_expires,p_max_uses) returning id into v_id;
  return jsonb_build_object('id',v_id,'code',v_code);
end $$;
create or replace function public.admin_revoke_invite(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_moderator(auth.uid()) then raise sqlstate '42501' using message='Moderators only'; end if;
  update public.community_invites set revoked_at=coalesce(revoked_at,now()) where id=p_id;
  if not found then raise sqlstate 'P0002' using message='Invite not found'; end if;
end $$;
create or replace function public.admin_list_invites() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_moderator(auth.uid()) then raise sqlstate '42501' using message='Moderators only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'code',i.code,'note',i.note,'createdAt',i.created_at,'expiresAt',i.expires_at,'maxUses',i.max_uses,'uses',i.uses,'revokedAt',i.revoked_at,
    'state',case when i.revoked_at is not null then 'revoked' when i.expires_at is not null and i.expires_at<=now() then 'expired' when i.max_uses is not null and i.uses>=i.max_uses then 'used' else 'active' end,
    'redemptions',coalesce((select jsonb_agg(public.public_name(r.user_id)||jsonb_build_object('id',r.user_id,'at',r.redeemed_at) order by r.redeemed_at) from public.community_invite_redemptions r where r.invite_id=i.id),'[]'))
    order by i.created_at desc) from public.community_invites i),'[]');
end $$;

-- 2. Suspensions with an end ---------------------------------------------------------------------------------
-- suspended_until null + suspended_at set = permanent (until an administrator lifts it). A temporary one ends by
-- itself: is_suspended() compares with now(); the history stays in moderation_actions.
alter table public.user_moderation add column if not exists suspended_until timestamptz;
create or replace function public.is_suspended(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.user_moderation where user_id=p_user and suspended_at is not null and (suspended_until is null or suspended_until>now()))
$$;

-- 3. Official communities ------------------------------------------------------------------------------------
create table if not exists public.communities (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,40}$' and slug not in ('reglas','inicio','admin','nueva')),
  icon text not null check (icon ~ '^[a-z0-9-]{2,40}$'),
  name_es text not null check (length(btrim(name_es)) between 2 and 60),
  name_en text not null check (length(btrim(name_en)) between 2 and 60),
  description_es text not null default '' check (length(description_es)<=160),
  description_en text not null default '' check (length(description_en)<=160),
  rules_es text check (rules_es is null or length(rules_es)<=2000),
  rules_en text check (rules_en is null or length(rules_en)<=2000),
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.community_members (
  community_id uuid not null references public.communities(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (community_id,user_id)
);
create index if not exists community_members_user on public.community_members(user_id);
alter table public.communities enable row level security;
alter table public.community_members enable row level security;
revoke all on public.communities,public.community_members from public,anon,authenticated;

insert into public.communities(slug,icon,name_es,name_en,description_es,description_en,sort_order) values
 ('general','messages-square','General','General','Para hablar de trading en general y presentarte.','To talk about trading in general and introduce yourself.',10),
 ('principiantes','graduation-cap','Principiantes','Beginners','Preguntas de quien empieza: ninguna pregunta es tonta.','Questions from people starting out: no question is silly.',20),
 ('forex','arrow-left-right','Forex','Forex','Pares de divisas, sesiones y noticias que los mueven.','Currency pairs, sessions and the news that moves them.',30),
 ('oro','coins','Oro (XAUUSD)','Gold (XAUUSD)','Todo sobre operar el oro.','Everything about trading gold.',40),
 ('indices','chart-line','Índices','Indices','NAS100, US30, SPX, DAX y otros índices.','NAS100, US30, SPX, DAX and other indices.',50),
 ('cripto','bitcoin','Cripto','Crypto','Bitcoin, Ethereum y el resto del mercado cripto.','Bitcoin, Ethereum and the rest of the crypto market.',60),
 ('futuros','calendar-clock','Futuros','Futures','Futuros de índices, materias primas y su gestión.','Index and commodity futures and how to manage them.',70),
 ('cuentas-de-fondeo','landmark','Cuentas de fondeo','Funded accounts','Challenges, reglas de las firmas y retiros.','Challenges, firm rules and payouts.',80),
 ('psicologia','brain','Psicología y disciplina','Psychology and discipline','Rachas, disciplina y cómo seguir tu plan.','Streaks, discipline and how to follow your plan.',90)
on conflict (slug) do nothing;

-- 4. Posts, threads, comments, reactions ---------------------------------------------------------------------
create table if not exists public.community_posts (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete cascade,
  author uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('post','thread')),
  title text,
  body text not null,
  tag text,
  share_id uuid references public.trade_shares(id) on delete set null,
  images text[] not null default '{}',
  moderation_status text not null default 'visible' check (moderation_status in ('visible','pending','hidden')),
  useful_comment_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (cardinality(images)<=4),
  check ((kind='post' and title is null and tag is null and length(btrim(body)) between 1 and 2000)
      or (kind='thread' and length(btrim(coalesce(title,''))) between 3 and 140 and tag in ('question','analysis','strategy','funding','psychology','other')
          and length(btrim(body)) between 1 and 5000 and share_id is null and cardinality(images)=0))
);
create table if not exists public.community_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.community_posts(id) on delete cascade,
  parent_id uuid references public.community_comments(id) on delete cascade,
  author uuid not null references auth.users(id) on delete cascade,
  body text not null check (length(btrim(body)) between 1 and 2000),
  image text,
  moderation_status text not null default 'visible' check (moderation_status in ('visible','pending','hidden')),
  created_at timestamptz not null default now()
);
do $$ begin
  if not exists(select 1 from pg_constraint where conname='community_posts_useful_comment_fkey') then
    alter table public.community_posts add constraint community_posts_useful_comment_fkey foreign key (useful_comment_id) references public.community_comments(id) on delete set null;
  end if;
end $$;
create table if not exists public.community_reactions (
  post_id uuid not null references public.community_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id,user_id)
);
-- Posts and threads per user and local day (posts + threads together, and comments), counted atomically.
create table if not exists public.community_daily_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  posts integer not null default 0,
  comments integer not null default 0,
  primary key (user_id,day)
);
create index if not exists community_posts_feed on public.community_posts(community_id,kind,created_at desc,id desc);
create index if not exists community_posts_recent on public.community_posts(created_at desc,id desc);
create index if not exists community_posts_author on public.community_posts(author,created_at desc);
create index if not exists community_comments_post on public.community_comments(post_id,created_at);
create index if not exists community_comments_parent on public.community_comments(parent_id) where parent_id is not null;
create index if not exists community_reactions_recent on public.community_reactions(post_id,created_at);
create index if not exists community_reactions_user on public.community_reactions(user_id);
alter table public.community_posts enable row level security;
alter table public.community_comments enable row level security;
alter table public.community_reactions enable row level security;
alter table public.community_daily_usage enable row level security;
revoke all on public.community_posts,public.community_comments,public.community_reactions,public.community_daily_usage from public,anon,authenticated;

-- A moderation status only changes through moderation functions (as for cards and friend posts).
create or replace function public.community_content_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op='UPDATE' and new.moderation_status is distinct from old.moderation_status and coalesce(current_setting('tradedata.moderating',true),'')<>'1' then
    new.moderation_status:=old.moderation_status;
  end if;
  return new;
end $$;
drop trigger if exists community_posts_guard on public.community_posts;
create trigger community_posts_guard before update on public.community_posts for each row execute function public.community_content_guard();
drop trigger if exists community_comments_guard on public.community_comments;
create trigger community_comments_guard before update on public.community_comments for each row execute function public.community_content_guard();
-- A useful answer that is hidden or no longer visible stops marking its thread as resolved.
create or replace function public.community_useful_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.moderation_status<>'visible' then update public.community_posts set useful_comment_id=null where useful_comment_id=new.id; end if;
  return new;
end $$;
drop trigger if exists community_comments_useful on public.community_comments;
create trigger community_comments_useful after update of moderation_status on public.community_comments for each row execute function public.community_useful_guard();

-- 5. Shared helpers (internal) -------------------------------------------------------------------------------
-- Links for the new-account rule: the same patterns as the automatic filter (needs_review).
create or replace function public.has_link(p text) returns boolean language sql immutable set search_path = '' as $$
  with n as (select public.normalize_for_filter(p) t)
  select t ~ '(https?:/ ?/|www ?\.)' or t ~ 't ?\. ?me ?/' or t ~ 'wa ?\. ?me ?/'
      or t ~ '\m[a-z0-9-]+\.(com|net|org|io|me|gg|ly|co|app|xyz|info|biz|link|site|online|store|shop|live|tv|club|vip|pro|mx|es|ar|cl|pe)\M'
  from n
$$;
-- New account: younger than 7 days OR fewer than 5 journal trades.
create or replace function public.is_new_community_account(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select created_at from public.profiles where id=p_user),(select created_at from auth.users where id=p_user),now())>now()-interval '7 days'
      or (select count(*) from public.trades where user_id=p_user)<5
$$;
-- The user's local day (their Configuración timezone; UTC when unset or unknown).
create or replace function public.community_local_day(p_user uuid) returns date language sql stable security definer set search_path = '' as $$
  select (now() at time zone coalesce((select n.name from public.preferences p join pg_catalog.pg_timezone_names n on n.name=p.timezone where p.user_id=p_user limit 1),'UTC'))::date
$$;
-- Verified badge: a public profile whose statistics come from the owner's own active account with closed trades
-- (the same source as the verified block on /@usuario). Not a flag anyone can set.
create or replace function public.is_verified_trader(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.community_profiles c join public.trading_accounts a on a.id=c.stats_account_id and a.user_id=c.user_id and a.archived_at is null
    where c.user_id=p_user and c.visibility='public' and not public.is_suspended(p_user)
      and exists(select 1 from public.trades t where t."accountId"=a.id and t.pnl is not null))
$$;
-- Who may see a community post or comment: beta, and visible (or one's own), not between blocked users, author not suspended.
create or replace function public.community_visible(p_author uuid,p_status text,p_viewer uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_community_beta(p_viewer) and (p_author=p_viewer or (p_status='visible' and not public.blocked_between(p_author,p_viewer) and not public.is_suspended(p_author)))
$$;
-- Images uploaded by the server under <user>/... in the private bucket, not used anywhere yet.
create or replace function public.community_media_ok(p_user uuid,p_paths text[]) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v text;
begin
  foreach v in array coalesce(p_paths,'{}') loop
    if v !~ ('^'||p_user::text||'/[0-9a-f-]{36}\.(png|jpg|webp)$') then return false; end if;
    if not exists(select 1 from storage.objects where bucket_id='community-media' and name=v) then return false; end if;
    if exists(select 1 from public.community_posts where v=any(images)) or exists(select 1 from public.community_comments where image=v) then return false; end if;
  end loop;
  return true;
end $$;

-- Every publishing action: beta, rules, 18+, not suspended, then the new-account rules and the daily limits.
create or replace function public.community_gate(p_user uuid,p_action text,p_text text,p_images integer) returns void language plpgsql security definer set search_path = '' as $$
declare v_new boolean; v_day date; v_posts integer; v_comments integer;
begin
  perform public.require_community_beta(p_user);
  perform public.require_can_post(p_user);
  if p_action not in ('post','comment') then return; end if;
  v_new := public.is_new_community_account(p_user);
  if v_new and public.has_link(p_text) then raise sqlstate '42501' using message='COMMUNITY_NEWLINK: New accounts cannot publish links yet.'; end if;
  if v_new and p_action='comment' and p_images>0 then raise sqlstate '42501' using message='COMMUNITY_NEWIMAGE: New accounts cannot add images to comments yet.'; end if;
  v_day := public.community_local_day(p_user);
  insert into public.community_daily_usage(user_id,day,posts,comments) values(p_user,v_day,(p_action='post')::int,(p_action='comment')::int)
  on conflict (user_id,day) do update set posts=public.community_daily_usage.posts+(p_action='post')::int,comments=public.community_daily_usage.comments+(p_action='comment')::int
  returning posts,comments into v_posts,v_comments;
  if p_action='post' and v_posts>(case when v_new then 3 else 20 end) then
    raise sqlstate '42501' using message=case when v_new then 'COMMUNITY_LIMIT_NEW: New accounts can publish 3 posts or threads a day.' else 'COMMUNITY_LIMIT_POSTS: You reached 20 posts or threads today.' end;
  end if;
  if p_action='comment' and v_comments>100 then raise sqlstate '42501' using message='COMMUNITY_LIMIT_COMMENTS: You reached 100 comments today.'; end if;
end $$;

-- Community notifications (each kind can be turned off in Configuración → Avisos; one per event).
create or replace function public.community_notify(p_user uuid,p_actor uuid,p_kind text,p_payload jsonb,p_link text,p_dedupe text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or p_user=p_actor or (p_actor is not null and public.blocked_between(p_user,p_actor)) then return; end if;
  perform public.notify_user(p_user,'community',p_kind,p_payload||jsonb_build_object('kind',p_kind),p_link,p_dedupe);
end $$;

-- 6. Joining ---------------------------------------------------------------------------------------------------
create or replace function public.join_community(p_slug text,p_join boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_id uuid;
begin
  if v_me is null then raise sqlstate '42501' using message='Authentication required'; end if;
  perform public.require_community_beta(v_me);
  select id into v_id from public.communities where slug=p_slug;
  if v_id is null then raise sqlstate 'P0002' using message='Community not found'; end if;
  if p_join then
    if public.is_suspended(v_me) then raise sqlstate '42501' using message='COMMUNITY_SUSPENDED: Your account cannot post right now.'; end if;
    insert into public.community_members(community_id,user_id) values(v_id,v_me) on conflict do nothing;
  else
    delete from public.community_members where community_id=v_id and user_id=v_me;
  end if;
  return jsonb_build_object('joined',exists(select 1 from public.community_members where community_id=v_id and user_id=v_me),
    'members',(select count(*) from public.community_members where community_id=v_id));
end $$;

-- 7. Publishing ------------------------------------------------------------------------------------------------
create or replace function public.create_community_post(p_slug text,p_kind text,p_title text,p_body text,p_tag text,p_share uuid,p_images text[]) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_community uuid; v_status text; v_id uuid; v_text text := coalesce(p_title,'')||' '||coalesce(p_body,'');
begin
  if v_me is null then raise sqlstate '42501' using message='Authentication required'; end if;
  perform public.require_community_beta(v_me);
  select id into v_community from public.communities where slug=p_slug;
  if v_community is null then raise sqlstate 'P0002' using message='Community not found'; end if;
  if not exists(select 1 from public.community_members where community_id=v_community and user_id=v_me) then raise sqlstate '42501' using message='COMMUNITY_MEMBER: Join the community to publish in it.'; end if;
  if p_kind not in ('post','thread') then raise sqlstate '22023' using message='Unknown kind'; end if;
  if cardinality(coalesce(p_images,'{}'))>4 then raise sqlstate '22023' using message='Up to 4 images'; end if;
  if not public.community_media_ok(v_me,coalesce(p_images,'{}')) then raise sqlstate '22023' using message='Image not found'; end if;
  if p_share is not null and not exists(select 1 from public.trade_shares where id=p_share and user_id=v_me and enabled and visibility in ('public','friends')) then
    raise sqlstate '42501' using message='COMMUNITY_CARD: Attach a card set to Friends or Public.'; end if;
  perform public.community_gate(v_me,'post',v_text,cardinality(coalesce(p_images,'{}')));
  v_status := case when public.needs_review(v_text) then 'pending' else 'visible' end;
  insert into public.community_posts(community_id,author,kind,title,body,tag,share_id,images,moderation_status)
  values(v_community,v_me,p_kind,case when p_kind='thread' then btrim(p_title) end,btrim(p_body),case when p_kind='thread' then p_tag end,case when p_kind='post' then p_share end,
    case when p_kind='post' then coalesce(p_images,'{}') else '{}' end,v_status)
  returning id into v_id;
  return jsonb_build_object('id',v_id,'state',v_status);
end $$;

create or replace function public.create_community_comment(p_post uuid,p_parent uuid,p_body text,p_image text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_post public.community_posts; v_parent public.community_comments; v_status text; v_id uuid; v_link text;
begin
  if v_me is null then raise sqlstate '42501' using message='Authentication required'; end if;
  perform public.require_community_beta(v_me);
  select * into v_post from public.community_posts where id=p_post;
  if v_post.id is null or not public.community_visible(v_post.author,v_post.moderation_status,v_me) or v_post.moderation_status<>'visible' then raise sqlstate 'P0002' using message='Post not found'; end if;
  if p_parent is not null then
    select * into v_parent from public.community_comments where id=p_parent and post_id=p_post;
    if v_parent.id is null or v_post.kind='thread' or v_parent.parent_id is not null or not public.community_visible(v_parent.author,v_parent.moderation_status,v_me) then
      raise sqlstate '22023' using message='You can reply to a comment, one level only'; end if;
  end if;
  if p_image is not null and not public.community_media_ok(v_me,array[p_image]) then raise sqlstate '22023' using message='Image not found'; end if;
  perform public.community_gate(v_me,'comment',p_body,case when p_image is null then 0 else 1 end);
  v_status := case when public.needs_review(p_body) then 'pending' else 'visible' end;
  insert into public.community_comments(post_id,parent_id,author,body,image,moderation_status) values(p_post,p_parent,v_me,btrim(p_body),p_image,v_status) returning id into v_id;
  if v_status='visible' then perform public.community_comment_notify(v_id); end if;
  return jsonb_build_object('id',v_id,'state',v_status);
end $$;
-- Who hears about a new visible comment: the author of the comment replied to, else the post's author. One each.
create or replace function public.community_comment_notify(p_comment uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c public.community_comments; p public.community_posts; v_parent uuid; v_link text; v_payload jsonb;
begin
  select * into c from public.community_comments where id=p_comment;select * into p from public.community_posts where id=c.post_id;
  if c.id is null or c.moderation_status<>'visible' or p.moderation_status<>'visible' then return; end if;
  v_link := '/comunidad/'||(select slug from public.communities where id=p.community_id)||'?post='||p.id::text;
  v_payload := public.public_name(c.author)||jsonb_build_object('what',p.kind,'title',left(coalesce(p.title,p.body),80),'text',left(c.body,120));
  if c.parent_id is not null then
    select author into v_parent from public.community_comments where id=c.parent_id;
    perform public.community_notify(v_parent,c.author,'community_reply',v_payload,v_link,'creply:'||c.id::text);
  end if;
  if v_parent is distinct from p.author then perform public.community_notify(p.author,c.author,'community_comment',v_payload,v_link,'ccomment:'||c.id::text); end if;
end $$;

create or replace function public.react_community_post(p_post uuid,p_on boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_post public.community_posts;
begin
  if v_me is null then raise sqlstate '42501' using message='Authentication required'; end if;
  perform public.require_community_beta(v_me);
  select * into v_post from public.community_posts where id=p_post;
  if v_post.id is null or v_post.moderation_status<>'visible' or not public.community_visible(v_post.author,v_post.moderation_status,v_me) then raise sqlstate 'P0002' using message='Post not found'; end if;
  if p_on then
    if v_post.author=v_me then raise sqlstate '22023' using message='You cannot mark your own post as useful'; end if;
    perform public.community_gate(v_me,'react',null,0);
    insert into public.community_reactions(post_id,user_id) values(p_post,v_me) on conflict do nothing;
  else
    delete from public.community_reactions where post_id=p_post and user_id=v_me;
  end if;
  return jsonb_build_object('reacted',exists(select 1 from public.community_reactions where post_id=p_post and user_id=v_me),'count',(select count(*) from public.community_reactions where post_id=p_post));
end $$;

-- Only the thread's author marks (or changes, or clears) the one useful answer: a visible reply by someone else.
create or replace function public.mark_useful_answer(p_thread uuid,p_comment uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_post public.community_posts; v_comment public.community_comments;
begin
  if v_me is null then raise sqlstate '42501' using message='Authentication required'; end if;
  perform public.require_community_beta(v_me);
  select * into v_post from public.community_posts where id=p_thread for update;
  if v_post.id is null or v_post.kind<>'thread' then raise sqlstate 'P0002' using message='Thread not found'; end if;
  if v_post.author<>v_me then raise sqlstate '42501' using message='Only the author of the thread can mark the useful answer'; end if;
  if public.is_suspended(v_me) then raise sqlstate '42501' using message='COMMUNITY_SUSPENDED: Your account cannot post right now.'; end if;
  if p_comment is not null then
    select * into v_comment from public.community_comments where id=p_comment and post_id=p_thread;
    if v_comment.id is null or v_comment.moderation_status<>'visible' or v_comment.parent_id is not null or v_comment.author=v_me then raise sqlstate '22023' using message='Choose a visible reply by someone else'; end if;
  end if;
  update public.community_posts set useful_comment_id=p_comment,updated_at=now() where id=p_thread;
  if p_comment is not null then
    perform public.community_notify(v_comment.author,v_me,'community_useful',public.public_name(v_me)||jsonb_build_object('title',left(v_post.title,80)),
      '/comunidad/'||(select slug from public.communities where id=v_post.community_id)||'?post='||p_thread::text,'useful:'||p_comment::text);
  end if;
  return jsonb_build_object('usefulCommentId',p_comment,'resolved',p_comment is not null);
end $$;

-- 8. Reading ---------------------------------------------------------------------------------------------------
create or replace function public.community_card(p_share uuid,p_viewer uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  -- Only the share id and the viewer's access; the server builds the card's allowlist from it (no amounts here).
  select case when p_share is null then null else jsonb_build_object('shareId',p_share,'access',public.card_access(p_share,p_viewer)) end
$$;
create or replace function public.community_post_json(p public.community_posts,p_viewer uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id',p.id,'kind',p.kind,'createdAt',p.created_at,'title',p.title,'body',p.body,'tag',p.tag,'state',p.moderation_status,'mine',p.author=p_viewer,
    'community',(select jsonb_build_object('slug',c.slug,'icon',c.icon,'nameEs',c.name_es,'nameEn',c.name_en) from public.communities c where c.id=p.community_id),
    'author',public.public_name(p.author)||jsonb_build_object('id',p.author,'verified',public.is_verified_trader(p.author),'avatar',(select avatar_data from public.profiles where id=p.author)),
    'images',cardinality(p.images),'card',public.community_card(p.share_id,p_viewer),
    'useful',(select count(*) from public.community_reactions r where r.post_id=p.id),'reacted',exists(select 1 from public.community_reactions r where r.post_id=p.id and r.user_id=p_viewer),
    'comments',(select count(*) from public.community_comments c where c.post_id=p.id and public.community_visible(c.author,c.moderation_status,p_viewer)),
    'resolved',p.useful_comment_id is not null,'usefulCommentId',p.useful_comment_id)
$$;
-- A page of posts or threads. Scope 'community' (one community) or 'home' (joined communities + people followed).
-- Sort 'recent' (newest first; cursor = createdAt + id) or 'top' (Útil in the last 7 days, then newest; cursor =
-- offset). Hidden and pending content only reaches its own author; blocked and suspended authors never.
create or replace function public.community_feed(p_scope text,p_slug text,p_kind text,p_sort text,p_tag text,p_filter text,p_before timestamptz,p_before_id uuid,p_offset integer,p_limit integer) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_community uuid; v_limit integer := least(greatest(coalesce(p_limit,20),1),50);
begin
  if v_me is null then raise sqlstate '42501' using message='Authentication required'; end if;
  perform public.require_community_beta(v_me);
  if p_scope='community' then
    select id into v_community from public.communities where slug=p_slug;
    if v_community is null then raise sqlstate 'P0002' using message='Community not found'; end if;
  end if;
  return coalesce((select jsonb_agg(public.community_post_json(x.post,v_me) order by x.rank_useful desc,x.created_at desc,x.id desc) from (
    select p as post,p.created_at,p.id,case when p_sort='top' then (select count(*) from public.community_reactions r where r.post_id=p.id and r.created_at>now()-interval '7 days') else 0 end rank_useful
    from public.community_posts p
    where p.kind=coalesce(p_kind,'post')
      and (case when p_scope='community' then p.community_id=v_community
           else (p.community_id in (select community_id from public.community_members where user_id=v_me) or p.author in (select followee from public.follows where follower=v_me) or p.author=v_me) end)
      and public.community_visible(p.author,p.moderation_status,v_me)
      and (p_tag is null or p.tag=p_tag)
      and (coalesce(p_filter,'all')='all'
        or (p_filter='unanswered' and not exists(select 1 from public.community_comments c where c.post_id=p.id and c.moderation_status='visible'))
        or (p_filter='resolved' and p.useful_comment_id is not null))
      and (p_sort='top' or p_before is null or (p.created_at,p.id)<(p_before,coalesce(p_before_id,'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
    order by rank_useful desc,p.created_at desc,p.id desc
    offset case when p_sort='top' then greatest(coalesce(p_offset,0),0) else 0 end limit v_limit) x),'[]');
end $$;
create or replace function public.community_post_detail(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); p public.community_posts;
begin
  if v_me is null then raise sqlstate '42501' using message='Authentication required'; end if;
  perform public.require_community_beta(v_me);
  select * into p from public.community_posts where id=p_id;
  if p.id is null or not public.community_visible(p.author,p.moderation_status,v_me) then raise sqlstate 'P0002' using message='Post not found'; end if;
  return public.community_post_json(p,v_me)||jsonb_build_object('commentList',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'parentId',c.parent_id,'body',c.body,'image',c.image is not null,
      'state',c.moderation_status,'mine',c.author=v_me,'createdAt',c.created_at,'useful',c.id=p.useful_comment_id,
      'author',public.public_name(c.author)||jsonb_build_object('id',c.author,'verified',public.is_verified_trader(c.author),'avatar',(select avatar_data from public.profiles where id=c.author))) order by c.created_at)
    from public.community_comments c where c.post_id=p.id and public.community_visible(c.author,c.moderation_status,v_me)),'[]'));
end $$;
create or replace function public.community_directory(p_query text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_q text := public.normalize_for_filter(btrim(coalesce(p_query,'')));
begin
  if v_me is null then raise sqlstate '42501' using message='Authentication required'; end if;
  perform public.require_community_beta(v_me);
  return coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'slug',c.slug,'icon',c.icon,'nameEs',c.name_es,'nameEn',c.name_en,'descriptionEs',c.description_es,'descriptionEn',c.description_en,
      'members',(select count(*) from public.community_members m where m.community_id=c.id),'joined',exists(select 1 from public.community_members m where m.community_id=c.id and m.user_id=v_me)) order by c.sort_order,c.slug)
    from public.communities c
    where v_q='' or public.normalize_for_filter(c.name_es||' '||c.name_en||' '||c.description_es||' '||c.description_en||' '||c.slug) like '%'||v_q||'%'),'[]');
end $$;
create or replace function public.community_detail(p_slug text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); c public.communities;
begin
  if v_me is null then raise sqlstate '42501' using message='Authentication required'; end if;
  perform public.require_community_beta(v_me);
  select * into c from public.communities where slug=p_slug;
  if c.id is null then raise sqlstate 'P0002' using message='Community not found'; end if;
  return jsonb_build_object('id',c.id,'slug',c.slug,'icon',c.icon,'nameEs',c.name_es,'nameEn',c.name_en,'descriptionEs',c.description_es,'descriptionEn',c.description_en,
    'rulesEs',c.rules_es,'rulesEn',c.rules_en,'members',(select count(*) from public.community_members m where m.community_id=c.id),
    'joined',exists(select 1 from public.community_members m where m.community_id=c.id and m.user_id=v_me),
    'canPost',public.can_post(v_me),'newAccount',public.is_new_community_account(v_me),'suspended',public.is_suspended(v_me));
end $$;
-- Members whose profile is public (and the viewer); never blocked users. The count includes everyone.
create or replace function public.community_member_list(p_slug text,p_offset integer,p_limit integer) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_id uuid;
begin
  if v_me is null then raise sqlstate '42501' using message='Authentication required'; end if;
  perform public.require_community_beta(v_me);
  select id into v_id from public.communities where slug=p_slug;
  if v_id is null then raise sqlstate 'P0002' using message='Community not found'; end if;
  return jsonb_build_object('total',(select count(*) from public.community_members where community_id=v_id),
    'items',coalesce((select jsonb_agg(x order by x->>'joinedAt' desc,x->>'id') from (
      select public.public_name(m.user_id)||jsonb_build_object('id',m.user_id,'joinedAt',m.joined_at,'verified',public.is_verified_trader(m.user_id),'avatar',pr.avatar_data,'me',m.user_id=v_me) x
      from public.community_members m join public.profiles pr on pr.id=m.user_id left join public.community_profiles cp on cp.user_id=m.user_id
      where m.community_id=v_id and (m.user_id=v_me or (coalesce(cp.visibility,'private')='public' and pr.username is not null and not public.blocked_between(m.user_id,v_me) and not public.is_suspended(m.user_id)))
      order by m.joined_at desc,m.user_id offset greatest(coalesce(p_offset,0),0) limit least(greatest(coalesce(p_limit,30),1),60)) y),'[]'));
end $$;
-- An image of a post or comment, for the server's image route (service role, with the signed-in viewer).
create or replace function public.community_media_path(p_kind text,p_id uuid,p_index integer,p_viewer uuid) returns text language sql stable security definer set search_path = '' as $$
  select case p_kind
    when 'post' then (select p.images[p_index] from public.community_posts p where p.id=p_id and public.community_visible(p.author,p.moderation_status,p_viewer))
    when 'comment' then (select c.image from public.community_comments c join public.community_posts p on p.id=c.post_id where c.id=p_id and p_index=1
      and public.community_visible(c.author,c.moderation_status,p_viewer) and public.community_visible(p.author,p.moderation_status,p_viewer)) end
$$;

-- Administrators edit the official communities (none can be created by users during the beta).
create or replace function public.admin_save_community(p_data jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.is_moderator(auth.uid()) then raise sqlstate '42501' using message='Moderators only'; end if;
  insert into public.communities(slug,icon,name_es,name_en,description_es,description_en,rules_es,rules_en,sort_order)
  values(lower(btrim(p_data->>'slug')),coalesce(nullif(p_data->>'icon',''),'messages-square'),btrim(p_data->>'nameEs'),btrim(p_data->>'nameEn'),coalesce(p_data->>'descriptionEs',''),coalesce(p_data->>'descriptionEn',''),
    nullif(btrim(coalesce(p_data->>'rulesEs','')),''),nullif(btrim(coalesce(p_data->>'rulesEn','')),''),coalesce((p_data->>'sortOrder')::int,100))
  on conflict (slug) do update set icon=excluded.icon,name_es=excluded.name_es,name_en=excluded.name_en,description_es=excluded.description_es,description_en=excluded.description_en,
    rules_es=excluded.rules_es,rules_en=excluded.rules_en,sort_order=excluded.sort_order,updated_at=now()
  returning id into v_id;
  return v_id;
end $$;

-- 9. Reports: the new content types, and automatic hiding at 3 different reporters ---------------------------------
alter table public.content_reports drop constraint if exists content_reports_target_type_check;
alter table public.content_reports add constraint content_reports_target_type_check check (target_type in ('profile','card','post','comment','community_post','community_comment'));
alter table public.moderation_actions drop constraint if exists moderation_actions_target_type_check;
alter table public.moderation_actions add constraint moderation_actions_target_type_check check (target_type in ('profile','card','post','comment','user','community_post','community_comment'));
alter table public.moderation_actions drop constraint if exists moderation_actions_action_check;
alter table public.moderation_actions add constraint moderation_actions_action_check check (action in ('hide','restore','approve','warn','suspend','unsuspend','dismiss','auto_hide'));
alter table public.moderation_actions alter column admin_id drop not null;
alter table public.moderation_actions add column if not exists details jsonb;

-- Author of a reportable item, and its moderation status (null when it does not exist).
create or replace function public.content_owner(p_type text,p_id uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select case p_type
    when 'profile' then (select id from public.profiles where id=p_id)
    when 'card' then (select user_id from public.trade_shares where id=p_id)
    when 'post' then (select author from public.feed_posts where id=p_id)
    when 'comment' then (select user_id from public.post_comments where id=p_id)
    when 'community_post' then (select author from public.community_posts where id=p_id)
    when 'community_comment' then (select author from public.community_comments where id=p_id) end
$$;
-- Lock the item and set its status (only inside moderation; returns the previous status).
create or replace function public.set_content_status(p_type text,p_id uuid,p_status text) returns text language plpgsql security definer set search_path = '' as $$
declare v_prev text;
begin
  perform set_config('tradedata.moderating','1',true);
  if p_type='card' then select moderation_status into v_prev from public.trade_shares where id=p_id for update; update public.trade_shares set moderation_status=p_status where id=p_id;
  elsif p_type='post' then select moderation_status into v_prev from public.feed_posts where id=p_id for update; update public.feed_posts set moderation_status=p_status where id=p_id;
  elsif p_type='comment' then select moderation_status into v_prev from public.post_comments where id=p_id for update; update public.post_comments set moderation_status=p_status where id=p_id;
  elsif p_type='community_post' then select moderation_status into v_prev from public.community_posts where id=p_id for update; update public.community_posts set moderation_status=p_status where id=p_id;
  elsif p_type='community_comment' then select moderation_status into v_prev from public.community_comments where id=p_id for update; update public.community_comments set moderation_status=p_status where id=p_id;
  end if;
  perform set_config('tradedata.moderating','',true);
  return v_prev;
end $$;
-- The text the filter would check for an item (to restore without skipping the filter).
create or replace function public.content_text(p_type text,p_id uuid) returns text language sql stable security definer set search_path = '' as $$
  select case p_type
    when 'card' then (select note from public.trade_shares where id=p_id)
    when 'post' then (select public.feed_post_text(kind,ref_id,payload) from public.feed_posts where id=p_id)
    when 'comment' then (select body from public.post_comments where id=p_id)
    when 'community_post' then (select coalesce(title,'')||' '||body from public.community_posts where id=p_id)
    when 'community_comment' then (select body from public.community_comments where id=p_id) end
$$;
-- "Your content was hidden" to its author (with the moderator's reason when there is one).
create or replace function public.notify_content_hidden(p_type text,p_id uuid,p_reason text,p_auto boolean) returns void language plpgsql security definer set search_path = '' as $$
declare v_user uuid := public.content_owner(p_type,p_id); v_what text := case p_type when 'community_post' then coalesce((select kind from public.community_posts where id=p_id),'post') when 'community_comment' then 'comment' when 'card' then 'card' else 'post' end;
begin
  if v_user is null or p_type='profile' then return; end if;
  perform public.notify_user(v_user,'community','community_moderation',jsonb_build_object('kind','content_hidden','what',v_what,'auto',p_auto,'reason',case when p_auto then null else left(btrim(coalesce(p_reason,'')),300) end,
    'excerpt',left(coalesce(public.content_text(p_type,p_id),''),80)),'/comunidad/reglas','hidden:'||p_type||':'||p_id::text||':'||to_char(now(),'YYYYMMDDHH24MISS'));
end $$;

create or replace function public.report_content(p_type text,p_id uuid,p_reason text,p_details text default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_user uuid; v_id uuid; v_reporters integer; v_prev text;
begin
  if v_me is null then raise sqlstate '42501' using message='Authentication required'; end if;
  if p_type not in ('profile','card','post','comment','community_post','community_comment') then raise sqlstate '22023' using message='Unknown content type'; end if;
  if p_reason is null or p_reason not in ('spam','scam','signals','harassment','hate','private_data','impersonation','other') then raise sqlstate '22023' using message='Choose a reason for the report'; end if;
  if p_type in ('community_post','community_comment') then perform public.require_community_beta(v_me); end if;
  v_user := public.content_owner(p_type,p_id);
  if v_user is null then raise sqlstate 'P0002' using message='Content not found'; end if;
  if v_user=v_me then raise sqlstate '22023' using message='You cannot report your own content'; end if;
  -- One open report per reporter and item; the item is locked so simultaneous reports are counted one by one.
  perform public.set_content_status_lock(p_type,p_id);
  select id into v_id from public.content_reports where reporter=v_me and target_type=p_type and target_id=p_id and status='open';
  if v_id is not null then return v_id; end if;
  if (select count(*) from public.content_reports where reporter=v_me and created_at>now()-interval '1 day')>=20 then raise sqlstate '54000' using message='Too many reports today. Try again tomorrow.'; end if;
  insert into public.content_reports(reporter,target_type,target_id,target_user,reason,details) values(v_me,p_type,p_id,v_user,p_reason,nullif(left(btrim(coalesce(p_details,'')),500),'')) returning id into v_id;
  -- Three different people (never the author) → hidden until a moderator decides. Reports stay open for the queue.
  if p_type<>'profile' then
    select count(distinct reporter) into v_reporters from public.content_reports where target_type=p_type and target_id=p_id and status='open' and reporter<>v_user;
    if v_reporters>=3 then
      v_prev := public.set_content_status(p_type,p_id,'hidden');
      if v_prev is distinct from 'hidden' then
        insert into public.moderation_actions(admin_id,action,target_type,target_id,target_user,reason,previous_state,new_state,details)
          values(null,'auto_hide',p_type,p_id,v_user,'Ocultado automáticamente: 3 reportes de personas distintas',v_prev,'hidden',jsonb_build_object('reporters',v_reporters));
        perform public.notify_content_hidden(p_type,p_id,null,true);
      end if;
    end if;
  end if;
  return v_id;
end $$;
-- Row lock on the reported item (serialises reports on the same item).
create or replace function public.set_content_status_lock(p_type text,p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_type='card' then perform 1 from public.trade_shares where id=p_id for update;
  elsif p_type='post' then perform 1 from public.feed_posts where id=p_id for update;
  elsif p_type='comment' then perform 1 from public.post_comments where id=p_id for update;
  elsif p_type='community_post' then perform 1 from public.community_posts where id=p_id for update;
  elsif p_type='community_comment' then perform 1 from public.community_comments where id=p_id for update;
  elsif p_type='profile' then perform 1 from public.profiles where id=p_id for update;
  end if;
end $$;

-- 10. Moderation: the existing queue and actions, now with community content and suspensions of 1 day, 7 days or permanent.
create or replace function public.moderation_content(p_type text,p_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select case p_type
    when 'card' then (select jsonb_build_object('state',s.moderation_status,'visibility',s.visibility,'note',s.note,'symbol',t.symbol,'direction',t.direction,'date',t.date) from public.trade_shares s join public.trades t on t.id=s.trade_id where s.id=p_id)
    when 'post' then (select jsonb_build_object('state',p.moderation_status,'kind',p.kind,'text',left(public.feed_post_text(p.kind,p.ref_id,p.payload),1200)) from public.feed_posts p where p.id=p_id)
    when 'comment' then (select jsonb_build_object('state',c.moderation_status,'text',c.body) from public.post_comments c where c.id=p_id)
    when 'community_post' then (select jsonb_build_object('state',p.moderation_status,'kind',p.kind,'title',p.title,'text',left(p.body,1200),'community',c.slug,'images',cardinality(p.images)) from public.community_posts p join public.communities c on c.id=p.community_id where p.id=p_id)
    when 'community_comment' then (select jsonb_build_object('state',c.moderation_status,'kind','comment','text',left(c.body,1200),'community',cm.slug,'image',c.image is not null) from public.community_comments c join public.community_posts p on p.id=c.post_id join public.communities cm on cm.id=p.community_id where c.id=p_id)
    when 'profile' then (select jsonb_build_object('state',case when public.is_suspended(pr.id) then 'suspended' else 'visible' end,'name',pr.name,'username',pr.username,'visibility',coalesce(c.visibility,'private')) from public.profiles pr left join public.community_profiles c on c.user_id=pr.id where pr.id=p_id)
  end
$$;
-- An author's moderation history, for the queue.
create or replace function public.moderation_history(p_user uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('warnings',coalesce((select warnings from public.user_moderation where user_id=p_user),0),
    'hidden',(select count(*) from public.moderation_actions where target_user=p_user and action in ('hide','auto_hide')),
    'suspensions',(select count(*) from public.moderation_actions where target_user=p_user and action='suspend'),
    'suspended',public.is_suspended(p_user),'suspendedUntil',(select suspended_until from public.user_moderation where user_id=p_user and suspended_at is not null))
$$;
create or replace function public.moderation_queue() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_moderator(auth.uid()) then raise sqlstate '42501' using message='Moderators only'; end if;
  return jsonb_build_object(
   'reports',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'targetType',r.target_type,'targetId',r.target_id,'reason',r.reason,'details',r.details,'createdAt',r.created_at,
      'target',public.public_name(r.target_user),'targetUser',r.target_user,'reporter',public.public_name(r.reporter),'content',public.moderation_content(r.target_type,r.target_id),
      'reports',(select count(distinct x.reporter) from public.content_reports x where x.target_type=r.target_type and x.target_id=r.target_id and x.status='open'),
      'reasons',(select jsonb_agg(distinct x.reason) from public.content_reports x where x.target_type=r.target_type and x.target_id=r.target_id and x.status='open'),
      'history',public.moderation_history(r.target_user),
      'actions',coalesce((select jsonb_agg(jsonb_build_object('action',a.action,'reason',a.reason,'at',a.created_at,'previous',a.previous_state,'new',a.new_state,'by',case when a.admin_id is null then null else public.public_name(a.admin_id) end) order by a.created_at desc)
        from (select * from public.moderation_actions a where a.target_type=r.target_type and a.target_id=r.target_id order by a.created_at desc limit 5) a),'[]')) order by r.created_at)
     from public.content_reports r where r.status='open'),'[]'),
   'pending',coalesce((select jsonb_agg(x order by x->>'createdAt') from (
      select jsonb_build_object('targetType','card','targetId',s.id,'targetUser',s.user_id,'target',public.public_name(s.user_id),'createdAt',s.updated_at,'content',public.moderation_content('card',s.id),'history',public.moderation_history(s.user_id)) x from public.trade_shares s where s.moderation_status='pending' and s.enabled
      union all select jsonb_build_object('targetType','post','targetId',p.id,'targetUser',p.author,'target',public.public_name(p.author),'createdAt',p.created_at,'content',public.moderation_content('post',p.id),'history',public.moderation_history(p.author)) from public.feed_posts p where p.moderation_status='pending'
      union all select jsonb_build_object('targetType','comment','targetId',c.id,'targetUser',c.user_id,'target',public.public_name(c.user_id),'createdAt',c.created_at,'content',public.moderation_content('comment',c.id),'history',public.moderation_history(c.user_id)) from public.post_comments c where c.moderation_status='pending'
      union all select jsonb_build_object('targetType','community_post','targetId',p.id,'targetUser',p.author,'target',public.public_name(p.author),'createdAt',p.created_at,'content',public.moderation_content('community_post',p.id),'history',public.moderation_history(p.author)) from public.community_posts p where p.moderation_status='pending'
      union all select jsonb_build_object('targetType','community_comment','targetId',c.id,'targetUser',c.author,'target',public.public_name(c.author),'createdAt',c.created_at,'content',public.moderation_content('community_comment',c.id),'history',public.moderation_history(c.author)) from public.community_comments c where c.moderation_status='pending') y),'[]'),
   'suspended',coalesce((select jsonb_agg(jsonb_build_object('user',m.user_id,'name',public.public_name(m.user_id),'since',m.suspended_at,'until',m.suspended_until,'reason',m.suspended_reason))
      from public.user_moderation m where m.suspended_at is not null and (m.suspended_until is null or m.suspended_until>now())),'[]'));
end $$;

drop function if exists public.moderate(text,text,uuid,text,uuid);
create or replace function public.moderate(p_action text,p_type text,p_id uuid,p_reason text,p_report uuid default null,p_days integer default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_admin uuid := auth.uid(); v_user uuid; v_prev text; v_new text;
begin
  if not public.is_moderator(v_admin) then raise sqlstate '42501' using message='Moderators only'; end if;
  if length(btrim(coalesce(p_reason,''))) < 3 then raise sqlstate '22023' using message='Write the reason for this action'; end if;
  if p_action in ('hide','restore','approve') then
    if p_type not in ('card','post','comment','community_post','community_comment') then raise sqlstate '22023' using message='This content cannot be hidden; suspend the user instead'; end if;
    v_user := public.content_owner(p_type,p_id);
    if v_user is null then raise sqlstate 'P0002' using message='Content not found'; end if;
    -- "Restaurar" never skips the filter: content the filter would hold goes back to review, and only "Aprobar" publishes it.
    v_new := case when p_action='hide' then 'hidden' when p_action='restore' and public.needs_review(public.content_text(p_type,p_id)) then 'pending' else 'visible' end;
    v_prev := public.set_content_status(p_type,p_id,v_new);
    if p_action='hide' and v_prev is distinct from 'hidden' then perform public.notify_content_hidden(p_type,p_id,p_reason,false); end if;
    if v_new='visible' and p_type='community_comment' then perform public.community_comment_notify(p_id); end if;
  elsif p_action in ('warn','suspend','unsuspend') then
    v_user := case when p_type in ('user','profile') then p_id else public.content_owner(p_type,p_id) end;
    if v_user is null or not exists(select 1 from public.profiles where id=v_user) then raise sqlstate 'P0002' using message='User not found'; end if;
    if v_user=v_admin then raise sqlstate '22023' using message='You cannot moderate yourself'; end if;
    insert into public.user_moderation(user_id) values(v_user) on conflict do nothing;
    v_prev := case when public.is_suspended(v_user) then 'suspended' else 'active' end;
    if p_action='warn' then update public.user_moderation set warnings=warnings+1,updated_at=now() where user_id=v_user;v_new:=v_prev;
      perform public.notify_user(v_user,'platform','platform',jsonb_build_object('kind','moderation_warning','reason',left(btrim(p_reason),300)),'/comunidad/reglas','warn:'||gen_random_uuid());
    elsif p_action='suspend' then
      if p_days is not null and p_days not in (1,7) then raise sqlstate '22023' using message='Suspend for 1 day, 7 days or permanently'; end if;
      update public.user_moderation set suspended_at=now(),suspended_until=case when p_days is null then null else now()+make_interval(days=>p_days) end,
        suspended_reason=left(btrim(p_reason),500),updated_at=now() where user_id=v_user;
      v_new:=case when p_days is null then 'suspended' else 'suspended_'||p_days||'d' end;
      delete from public.follows where follower=v_user;
    else update public.user_moderation set suspended_at=null,suspended_until=null,suspended_reason=null,updated_at=now() where user_id=v_user;v_new:='active'; end if;
  elsif p_action='dismiss' then
    if p_report is null then raise sqlstate '22023' using message='Choose the report to dismiss'; end if;
    select target_user,status into v_user,v_prev from public.content_reports where id=p_report;v_new:='dismissed';
  else raise sqlstate '22023' using message='Unknown action'; end if;
  insert into public.moderation_actions(admin_id,action,target_type,target_id,target_user,reason,previous_state,new_state,report_id,details)
    values(v_admin,p_action,p_type,p_id,v_user,btrim(p_reason),v_prev,v_new,p_report,case when p_action='suspend' then jsonb_build_object('days',p_days) end);
  update public.content_reports set status=case when p_action='dismiss' then 'dismissed' else 'resolved' end,resolved_by=v_admin,resolved_at=now()
    where status='open' and ((p_report is not null and id=p_report) or (p_action<>'dismiss' and target_type=p_type and target_id=p_id)
      or (p_action in ('warn','suspend') and target_type='profile' and target_id=v_user) or (p_action='suspend' and target_user=v_user));
  return jsonb_build_object('previous',v_prev,'new',v_new);
end $$;

-- Own status for the app: the beta flag and the end of a suspension.
create or replace function public.community_status() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('version',public.community_rules_version(),
    'rulesAcceptedAt',(select accepted_at from public.community_rules_acceptances where user_id=auth.uid() and version=public.community_rules_version()),
    'ageConfirmedAt',(select age_confirmed_at from public.profiles where id=auth.uid()),
    'suspended',public.is_suspended(auth.uid()),'suspendedUntil',(select suspended_until from public.user_moderation where user_id=auth.uid() and suspended_at is not null),
    'warnings',coalesce((select warnings from public.user_moderation where user_id=auth.uid()),0),
    'canPost',public.can_post(auth.uid()),'beta',public.has_community_beta(auth.uid())) where auth.uid() is not null
$$;

-- 11. Notifications: a "community" type and four kinds that can be turned off ---------------------------------
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type in ('friend_request','friend_activity','reminder','news_alert','risk_alert','platform','community'));
alter table public.notification_preferences drop constraint if exists notification_preferences_kind_check;
alter table public.notification_preferences add constraint notification_preferences_kind_check check (kind in ('journal','weekly_recap','premarket','news','risk','friend_request','friend_activity','platform','community_comment','community_reply','community_useful','community_moderation'));

-- 12. Private image bucket (the server uploads and serves; no policy gives users direct access) ---------------------
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('community-media','community-media',false,5242880,array['image/png','image/jpeg','image/webp'])
on conflict (id) do nothing;

-- 13. Grants. Supabase grants execute on new functions to anon and authenticated by default: revoke everything,
-- then give signed-in users only the entry points (each checks the actor itself).
revoke all on function public.has_community_beta(uuid),public.require_community_beta(uuid),public.redeem_community_invite(text),public.admin_create_invite(text,text,timestamptz,integer),
  public.admin_revoke_invite(uuid),public.admin_list_invites(),public.has_link(text),public.is_new_community_account(uuid),public.community_local_day(uuid),public.is_verified_trader(uuid),
  public.community_visible(uuid,text,uuid),public.community_media_ok(uuid,text[]),public.community_gate(uuid,text,text,integer),public.community_notify(uuid,uuid,text,jsonb,text,text),
  public.join_community(text,boolean),public.create_community_post(text,text,text,text,text,uuid,text[]),public.create_community_comment(uuid,uuid,text,text),public.community_comment_notify(uuid),
  public.react_community_post(uuid,boolean),public.mark_useful_answer(uuid,uuid),public.community_card(uuid,uuid),public.community_post_json(public.community_posts,uuid),
  public.community_feed(text,text,text,text,text,text,timestamptz,uuid,integer,integer),public.community_post_detail(uuid),public.community_directory(text),public.community_detail(text),
  public.community_member_list(text,integer,integer),public.community_media_path(text,uuid,integer,uuid),public.admin_save_community(jsonb),public.content_owner(text,uuid),
  public.set_content_status(text,uuid,text),public.content_text(text,uuid),public.notify_content_hidden(text,uuid,text,boolean),public.report_content(text,uuid,text,text),
  public.set_content_status_lock(text,uuid),public.moderation_content(text,uuid),public.moderation_history(uuid),public.moderation_queue(),
  public.moderate(text,text,uuid,text,uuid,integer),public.community_status(),public.is_suspended(uuid),public.community_content_guard(),public.community_useful_guard()
  from public,anon,authenticated;
grant execute on function public.redeem_community_invite(text),public.admin_create_invite(text,text,timestamptz,integer),public.admin_revoke_invite(uuid),public.admin_list_invites(),
  public.join_community(text,boolean),public.create_community_post(text,text,text,text,text,uuid,text[]),public.create_community_comment(uuid,uuid,text,text),
  public.react_community_post(uuid,boolean),public.mark_useful_answer(uuid,uuid),public.community_feed(text,text,text,text,text,text,timestamptz,uuid,integer,integer),
  public.community_post_detail(uuid),public.community_directory(text),public.community_detail(text),public.community_member_list(text,integer,integer),public.admin_save_community(jsonb),
  public.report_content(text,uuid,text,text),public.moderation_queue(),public.moderate(text,text,uuid,text,uuid,integer),public.community_status()
  to authenticated;
do $$ begin if exists(select 1 from pg_roles where rolname='service_role') then
  grant execute on function public.community_media_path(text,uuid,integer,uuid),public.has_community_beta(uuid) to service_role;
end if; end $$;
