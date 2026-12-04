-- Phase 6: friends, per-friend permissions and a shared feed.
-- Every cross-user read goes through security-definer functions below that
-- check friendship and the owner's permission on the server. Table RLS only
-- ever exposes a user's own rows.

-- 1. Identity for friends: @username and a personal invite code.
alter table public.profiles
  add column username text check (username is null or username ~ '^[a-z0-9_]{3,20}$'),
  add column invite_code text not null default substr(replace(gen_random_uuid()::text,'-',''),1,18) check (invite_code ~ '^[a-f0-9]{18}$');
create unique index profiles_username on public.profiles(username) where username is not null;
create unique index profiles_invite_code on public.profiles(invite_code);

-- 2. Friendships: one row per pair. Blocking keeps the row so requests stop.
create table public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester uuid not null references auth.users(id) on delete cascade,
  addressee uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted','declined','blocked')),
  blocked_by uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (requester<>addressee),
  check ((status='blocked')=(blocked_by is not null))
);
create unique index friendships_pair on public.friendships(least(requester,addressee),greatest(requester,addressee));
create index friendships_addressee on public.friendships(addressee,status);
create index friendships_requester on public.friendships(requester,status,created_at);

-- What `owner` lets `friend` see. Everything off until the owner turns it on.
create table public.friend_permissions (
  owner uuid not null references auth.users(id) on delete cascade,
  friend uuid not null references auth.users(id) on delete cascade,
  journal boolean not null default false,
  statistics boolean not null default false,
  accounts boolean not null default false,
  calendar boolean not null default false,
  premarkets boolean not null default false,
  show_amounts boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key(owner,friend),
  check (owner<>friend)
);

-- 3. Feed: premarkets (shared sessions), trades (ideas) and weekly recaps.
create table public.feed_posts (
  id uuid primary key default gen_random_uuid(),
  author uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('premarket','trade','recap')),
  ref_id uuid,
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload)='object' and octet_length(payload::text) <= 4000),
  created_at timestamptz not null default now()
);
create unique index feed_posts_ref on public.feed_posts(author,kind,ref_id) where ref_id is not null;
create index feed_posts_recent on public.feed_posts(author,created_at desc);
create table public.post_likes (
  post_id uuid not null references public.feed_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(post_id,user_id)
);
create table public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.feed_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index post_comments_post on public.post_comments(post_id,created_at);
create table public.saved_posts (
  post_id uuid not null references public.feed_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(post_id,user_id)
);

-- Tables are private by default; all access goes through the functions below.
do $$
declare t text;
begin
  foreach t in array array['friendships','friend_permissions','feed_posts','post_likes','post_comments','saved_posts'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
  end loop;
end $$;
-- Owners can read their own permission rows and posts directly.
create policy own_permissions on public.friend_permissions for select to authenticated using ((select auth.uid())=owner);
create policy own_posts on public.feed_posts for select to authenticated using ((select auth.uid())=author);
grant select on public.friend_permissions,public.feed_posts to authenticated;

-- 4. Helpers (not callable by users).
create function public.are_friends(p_a uuid,p_b uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.friendships where status='accepted' and least(requester,addressee)=least(p_a,p_b) and greatest(requester,addressee)=greatest(p_a,p_b))
$$;
create function public.friend_can(p_owner uuid,p_viewer uuid,p_permission text) returns boolean language sql stable security definer set search_path = '' as $$
  select p_owner=p_viewer or (public.are_friends(p_owner,p_viewer) and coalesce((
    select case p_permission when 'journal' then journal when 'statistics' then statistics when 'accounts' then accounts
      when 'calendar' then calendar when 'premarkets' then premarkets when 'show_amounts' then show_amounts else false end
    from public.friend_permissions where owner=p_owner and friend=p_viewer),false))
$$;
create function public.can_view_post(p_post uuid,p_viewer uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.feed_posts p where p.id=p_post and public.friend_can(p.author,p_viewer,
    case p.kind when 'premarket' then 'premarkets' when 'trade' then 'journal' else 'statistics' end))
$$;
create function public.public_name(p_user uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id',p_user,'name',coalesce(nullif(p.name,''),p.username,'Trader'),'username',p.username)
  from (select p_user as id) x left join public.profiles p on p.id=x.id
$$;
-- In-app notification for another user, honouring that user's preferences.
create function public.notify_user(p_user uuid,p_type text,p_kind text,p_payload jsonb,p_link text,p_dedupe text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce((select enabled and 'in_app'=any(channels) from public.notification_preferences where user_id=p_user and kind=p_kind),p_kind<>'friend_activity') then
    insert into public.notifications(user_id,type,payload,link,dedupe_key) values(p_user,p_type,p_payload,p_link,p_dedupe) on conflict (user_id,dedupe_key) do nothing;
  end if;
end $$;
revoke all on function public.are_friends(uuid,uuid),public.friend_can(uuid,uuid,text),public.can_view_post(uuid,uuid),public.public_name(uuid),
  public.notify_user(uuid,text,text,jsonb,text,text) from public,anon,authenticated;

-- 5. Profile: choose a username.
create function public.set_username(p_username text) returns text language plpgsql security definer set search_path = '' as $$
declare v text := lower(btrim(p_username));
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  if v !~ '^[a-z0-9_]{3,20}$' then raise sqlstate '22023' using message='Use 3 to 20 letters, numbers or underscores'; end if;
  if exists(select 1 from public.profiles where username=v and id<>auth.uid()) then raise sqlstate '23505' using message='That username is taken'; end if;
  insert into public.profiles(id,username) values(auth.uid(),v) on conflict (id) do update set username=excluded.username;
  return v;
end $$;

-- 6. Requests: by @username or invite code. Max 20 new requests per day.
create function public.send_friend_request(p_handle text) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_target uuid; v_handle text := lower(btrim(coalesce(p_handle,''))); v_row public.friendships; v_id uuid;
begin
  if v_me is null then raise sqlstate '42501' using message='Authentication required'; end if;
  v_handle := regexp_replace(v_handle,'^@','');
  select id into v_target from public.profiles where (username=v_handle or invite_code=v_handle) limit 1;
  if v_target is null or v_target=v_me then raise sqlstate 'P0002' using message='No user with that username or invite'; end if;
  if (select count(*) from public.friendships where requester=v_me and created_at > now()-interval '1 day') >= 20 then
    raise sqlstate '54000' using message='Too many friend requests today. Try again tomorrow.';
  end if;
  select * into v_row from public.friendships where least(requester,addressee)=least(v_me,v_target) and greatest(requester,addressee)=greatest(v_me,v_target);
  if found then
    if v_row.status='blocked' then raise sqlstate 'P0002' using message='No user with that username or invite'; end if;
    if v_row.status='accepted' then return v_row.id; end if;
    -- They already asked me: accept. Otherwise renew the request.
    if v_row.status='pending' and v_row.addressee=v_me then
      update public.friendships set status='accepted',updated_at=now() where id=v_row.id;
      perform public.notify_user(v_target,'friend_request','friend_request',jsonb_build_object('kind','accepted')||public.public_name(v_me),'/friends','friend-accepted:'||v_row.id);
      return v_row.id;
    end if;
    update public.friendships set requester=v_me,addressee=v_target,status='pending',updated_at=now(),created_at=now() where id=v_row.id returning id into v_id;
  else
    insert into public.friendships(requester,addressee) values(v_me,v_target) returning id into v_id;
  end if;
  perform public.notify_user(v_target,'friend_request','friend_request',jsonb_build_object('kind','request','friendshipId',v_id)||public.public_name(v_me),'/friends','friend-request:'||v_id||':'||extract(epoch from now())::bigint);
  return v_id;
end $$;

-- accept | decline (addressee), cancel | remove (either side), block (either side).
create function public.respond_friend(p_id uuid,p_action text) returns text language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_row public.friendships; v_other uuid;
begin
  if v_me is null then raise sqlstate '42501' using message='Authentication required'; end if;
  select * into v_row from public.friendships where id=p_id and v_me in (requester,addressee) for update;
  if not found then raise sqlstate 'P0002' using message='Friend request not found'; end if;
  v_other := case when v_row.requester=v_me then v_row.addressee else v_row.requester end;
  if p_action in ('accept','decline') then
    if v_row.status<>'pending' or v_row.addressee<>v_me then raise sqlstate '22023' using message='Only the person invited can answer this request'; end if;
    update public.friendships set status=case when p_action='accept' then 'accepted' else 'declined' end,updated_at=now() where id=p_id;
    if p_action='accept' then
      perform public.notify_user(v_other,'friend_request','friend_request',jsonb_build_object('kind','accepted')||public.public_name(v_me),'/friends','friend-accepted:'||p_id);
      perform public.notify_user(v_me,'friend_request','friend_request',jsonb_build_object('kind','accepted')||public.public_name(v_other),'/friends?friend='||v_other,'friend-accepted-self:'||p_id);
    end if;
    update public.notifications set read_at=coalesce(read_at,now()) where user_id=v_me and type='friend_request' and payload->>'friendshipId'=p_id::text;
  elsif p_action in ('cancel','remove') then
    if v_row.status='blocked' and v_row.blocked_by<>v_me then raise sqlstate 'P0002' using message='Friend request not found'; end if;
    delete from public.friendships where id=p_id;
    delete from public.friend_permissions where (owner=v_me and friend=v_other) or (owner=v_other and friend=v_me);
  elsif p_action='block' then
    update public.friendships set status='blocked',blocked_by=v_me,updated_at=now() where id=p_id;
    delete from public.friend_permissions where (owner=v_me and friend=v_other) or (owner=v_other and friend=v_me);
  else raise sqlstate '22023' using message='Unknown action';
  end if;
  return p_action;
end $$;

-- What I let a friend see.
create function public.set_friend_permissions(p_friend uuid,p_data jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  if not public.are_friends(auth.uid(),p_friend) then raise sqlstate 'P0002' using message='Friend not found'; end if;
  insert into public.friend_permissions(owner,friend,journal,statistics,accounts,calendar,premarkets,show_amounts,updated_at)
  values(auth.uid(),p_friend,coalesce((p_data->>'journal')::boolean,false),coalesce((p_data->>'statistics')::boolean,false),coalesce((p_data->>'accounts')::boolean,false),
    coalesce((p_data->>'calendar')::boolean,false),coalesce((p_data->>'premarkets')::boolean,false),coalesce((p_data->>'showAmounts')::boolean,false),now())
  on conflict (owner,friend) do update set journal=excluded.journal,statistics=excluded.statistics,accounts=excluded.accounts,
    calendar=excluded.calendar,premarkets=excluded.premarkets,show_amounts=excluded.show_amounts,updated_at=now();
end $$;

-- My requests, friends, and permissions in both directions.
create function public.friends_overview() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'me',public.public_name(auth.uid())||jsonb_build_object('inviteCode',(select invite_code from public.profiles where id=auth.uid())),
    'incoming',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'user',public.public_name(f.requester),'createdAt',f.created_at) order by f.created_at desc)
      from public.friendships f where f.addressee=auth.uid() and f.status='pending'),'[]'),
    'outgoing',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'user',public.public_name(f.addressee),'createdAt',f.created_at) order by f.created_at desc)
      from public.friendships f where f.requester=auth.uid() and f.status='pending'),'[]'),
    'friends',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'user',public.public_name(o.other),'since',f.updated_at,
      'mine',coalesce((select to_jsonb(p)-'owner'-'friend'-'updated_at' from public.friend_permissions p where p.owner=auth.uid() and p.friend=o.other),
        '{"journal":false,"statistics":false,"accounts":false,"calendar":false,"premarkets":false,"show_amounts":false}'::jsonb),
      'theirs',coalesce((select to_jsonb(p)-'owner'-'friend'-'updated_at' from public.friend_permissions p where p.owner=o.other and p.friend=auth.uid()),
        '{"journal":false,"statistics":false,"accounts":false,"calendar":false,"premarkets":false,"show_amounts":false}'::jsonb))
      order by f.updated_at desc)
      from public.friendships f cross join lateral (select case when f.requester=auth.uid() then f.addressee else f.requester end as other) o
      where auth.uid() in (f.requester,f.addressee) and f.status='accepted'),'[]'),
    'blocked',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'user',public.public_name(case when f.requester=auth.uid() then f.addressee else f.requester end)))
      from public.friendships f where f.status='blocked' and f.blocked_by=auth.uid()),'[]'))
  where auth.uid() is not null
$$;

-- 7. R of one idea (average over executions with a known 1R).
create function public.idea_summary(p_idea uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('symbol',min(t.symbol),'direction',min(t.direction),'date',min(t.date),'time',to_char(min(t."tradeTime"),'HH24:MI'),
    'strategy',min(t.strategy),'notes',left(min(t.notes) filter (where t.notes<>''),600),'accounts',count(*),
    'open',bool_or(t.pnl is null),'usd',round(sum(t.pnl),2),
    'r',round(avg(t.pnl/nullif(a."initialBalance"*coalesce(t."riskPercent",a."defaultRiskPercent"),0)),2))
  from public.trades t join public.trading_accounts a on a.id=t."accountId" where t."ideaId"=p_idea
$$;
revoke all on function public.idea_summary(uuid) from public,anon,authenticated;

-- 8. Sharing.
create function public.share_trade_idea(p_idea uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  if not exists(select 1 from public.trades where "ideaId"=p_idea and user_id=auth.uid()) then raise sqlstate 'P0002' using message='Operation not found'; end if;
  insert into public.feed_posts(author,kind,ref_id) values(auth.uid(),'trade',p_idea) on conflict (author,kind,ref_id) where ref_id is not null do nothing returning id into v_id;
  return coalesce(v_id,(select id from public.feed_posts where author=auth.uid() and kind='trade' and ref_id=p_idea));
end $$;
create function public.share_weekly_recap(p_week_start date,p_note text default '') returns uuid language plpgsql security definer set search_path = '' as $$
declare v_payload jsonb; v_id uuid;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  with ideas as (
    select t."ideaId",sum(t.pnl) usd,avg(t.pnl/nullif(a."initialBalance"*coalesce(t."riskPercent",a."defaultRiskPercent"),0)) r
    from public.trades t join public.trading_accounts a on a.id=t."accountId"
    where t.user_id=auth.uid() and t.pnl is not null and t.date between p_week_start and p_week_start+6 group by t."ideaId")
  select jsonb_build_object('weekStart',p_week_start,'ideas',count(*),'wins',count(*) filter (where usd>0),'losses',count(*) filter (where usd<0),
    'netR',round(sum(r),2),'usd',round(coalesce(sum(usd),0),2),'note',left(coalesce(p_note,''),600)) into v_payload from ideas;
  insert into public.feed_posts(author,kind,payload) values(auth.uid(),'recap',v_payload) returning id into v_id;
  return v_id;
end $$;
-- A session started with "share my premarket" becomes a feed post.
create function public.share_session_premarket() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.shared then
    insert into public.feed_posts(author,kind,ref_id,created_at) values(new.user_id,'premarket',new.id,new.started_at)
    on conflict (author,kind,ref_id) where ref_id is not null do nothing;
  end if;
  return null;
end $$;
revoke all on function public.share_session_premarket() from public,anon,authenticated;
create trigger share_session_premarket_trigger after insert or update of shared on public.trading_sessions
for each row execute function public.share_session_premarket();
create function public.delete_post(p_post uuid) returns void language sql security definer set search_path = '' as $$
  delete from public.feed_posts where id=p_post and author=auth.uid()
$$;

-- 9. Feed: my posts and friends' posts I may see. Money hidden unless allowed.
create function public.friend_feed(p_kind text default null,p_before timestamptz default null,p_limit integer default 20) returns jsonb language sql stable security definer set search_path = '' as $$
  with visible as (
    select p.* from public.feed_posts p
    where (p_kind is null or p.kind=p_kind) and (p_before is null or p.created_at<p_before)
      and (p.author=auth.uid() or public.can_view_post(p.id,auth.uid()))
    order by p.created_at desc limit least(greatest(coalesce(p_limit,20),1),50)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',v.id,'kind',v.kind,'createdAt',v.created_at,'author',public.public_name(v.author),'mine',v.author=auth.uid(),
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
    'commentCount',(select count(*) from public.post_comments c where c.post_id=v.id),
    'comments',coalesce((select jsonb_agg(x order by x->>'createdAt') from (select jsonb_build_object('id',c.id,'author',public.public_name(c.user_id),'body',c.body,'createdAt',c.created_at,'mine',c.user_id=auth.uid()) x
      from public.post_comments c where c.post_id=v.id order by c.created_at desc limit 5) y),'[]')
  ) order by v.created_at desc),'[]') from visible v where auth.uid() is not null
$$;

create function public.react_to_post(p_post uuid,p_action text,p_body text default null) returns void language plpgsql security definer set search_path = '' as $$
declare v_author uuid;
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  select author into v_author from public.feed_posts where id=p_post;
  if v_author is null or not (v_author=auth.uid() or public.can_view_post(p_post,auth.uid())) then raise sqlstate 'P0002' using message='Post not found'; end if;
  if p_action='like' then
    insert into public.post_likes(post_id,user_id) values(p_post,auth.uid()) on conflict do nothing;
    if found and v_author<>auth.uid() then perform public.notify_user(v_author,'friend_activity','friend_activity',jsonb_build_object('kind','like','postId',p_post)||public.public_name(auth.uid()),'/friends','like:'||p_post||':'||auth.uid()); end if;
  elsif p_action='unlike' then delete from public.post_likes where post_id=p_post and user_id=auth.uid();
  elsif p_action='save' then insert into public.saved_posts(post_id,user_id) values(p_post,auth.uid()) on conflict do nothing;
  elsif p_action='unsave' then delete from public.saved_posts where post_id=p_post and user_id=auth.uid();
  elsif p_action='comment' then
    if length(btrim(coalesce(p_body,''))) not between 1 and 1000 then raise sqlstate '22023' using message='Write a comment of up to 1,000 characters'; end if;
    if (select count(*) from public.post_comments where user_id=auth.uid() and created_at>now()-interval '1 minute')>=10 then raise sqlstate '54000' using message='Too many comments. Wait a moment.'; end if;
    insert into public.post_comments(post_id,user_id,body) values(p_post,auth.uid(),btrim(p_body));
    if v_author<>auth.uid() then perform public.notify_user(v_author,'friend_activity','friend_activity',jsonb_build_object('kind','comment','postId',p_post,'text',left(btrim(p_body),120))||public.public_name(auth.uid()),'/friends','comment:'||gen_random_uuid()); end if;
  else raise sqlstate '22023' using message='Unknown action';
  end if;
end $$;
create function public.delete_comment(p_comment uuid) returns void language sql security definer set search_path = '' as $$
  delete from public.post_comments c where c.id=p_comment and (c.user_id=auth.uid() or exists(select 1 from public.feed_posts p where p.id=c.post_id and p.author=auth.uid()))
$$;

-- 10. A friend's profile: only the sections the friend lets me see.
create function public.month_stats(p_user uuid,p_from date) returns jsonb language sql stable security definer set search_path = '' as $$
  with ideas as (
    select t."ideaId",sum(t.pnl) usd,avg(t.pnl/nullif(a."initialBalance"*coalesce(t."riskPercent",a."defaultRiskPercent"),0)) r
    from public.trades t join public.trading_accounts a on a.id=t."accountId"
    where t.user_id=p_user and t.pnl is not null and t.date>=p_from and t.date<(p_from+interval '1 month')::date group by t."ideaId"),
  plan as (select avg(case followed_plan when 'yes' then 1 when 'partially' then 0.5 else 0 end) v from public.trading_sessions
    where user_id=p_user and followed_plan is not null and local_date>=p_from and local_date<(p_from+interval '1 month')::date)
  select jsonb_build_object('ideas',count(*),'winRate',round(count(*) filter (where usd>0)::numeric/nullif(count(*) filter (where usd<>0),0),4),
    'expectancy',round(avg(r),3),'netR',round(sum(r),2),'usd',round(coalesce(sum(usd),0),2),'planAdherence',(select round(v,4) from plan)) from ideas
$$;
revoke all on function public.month_stats(uuid,date) from public,anon,authenticated;

create function public.friend_profile(p_friend uuid,p_month date default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_from date := date_trunc('month',coalesce(p_month,current_date))::date; v_amounts boolean; v_out jsonb;
begin
  if v_me is null then raise sqlstate '42501' using message='Authentication required'; end if;
  if not public.are_friends(v_me,p_friend) then raise sqlstate 'P0002' using message='Friend not found'; end if;
  v_amounts := public.friend_can(p_friend,v_me,'show_amounts');
  v_out := jsonb_build_object('user',public.public_name(p_friend),'amounts',v_amounts,'month',v_from);
  if public.friend_can(p_friend,v_me,'statistics') then
    v_out := v_out||jsonb_build_object('compare',jsonb_build_object(
      'mine',public.month_stats(v_me,v_from)-'usd',
      'theirs',case when v_amounts then public.month_stats(p_friend,v_from) else public.month_stats(p_friend,v_from)-'usd' end));
  end if;
  if public.friend_can(p_friend,v_me,'journal') then
    v_out := v_out||jsonb_build_object('journal',coalesce((select jsonb_agg(case when v_amounts then s else s-'usd' end order by s->>'date' desc,s->>'time' desc) from (
      select public.idea_summary(x."ideaId") s from (select "ideaId",max(created_at) m from public.trades where user_id=p_friend group by "ideaId" order by m desc limit 20) x) y),'[]'));
  end if;
  if public.friend_can(p_friend,v_me,'accounts') then
    v_out := v_out||jsonb_build_object('accounts',coalesce((select jsonb_agg(jsonb_build_object('name',a.name,'type',a."accountType",'stage',s.stage,
      'size',case when v_amounts then a."initialBalance" else null end) order by a."createdAt")
      from public.trading_accounts a left join public.account_stages s on s.account_id=a.id and s.ended_at is null where a.user_id=p_friend),'[]'));
  end if;
  if public.friend_can(p_friend,v_me,'calendar') then
    v_out := v_out||jsonb_build_object('calendar',coalesce((select jsonb_agg(jsonb_build_object('date',d,'ideas',ideas,'netR',round(r,2),'usd',case when v_amounts then round(usd,2) end) order by d) from (
      select t.date d,count(distinct t."ideaId") ideas,sum(t.pnl/nullif(a."initialBalance"*coalesce(t."riskPercent",a."defaultRiskPercent"),0)) r,sum(t.pnl) usd
      from public.trades t join public.trading_accounts a on a.id=t."accountId"
      where t.user_id=p_friend and t.pnl is not null and t.date>=v_from and t.date<(v_from+interval '1 month')::date group by t.date) z),'[]'));
  end if;
  return v_out;
end $$;

create function public.pending_friend_requests() returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.friendships where addressee=auth.uid() and status='pending'
$$;

do $$
declare f text;
begin
  foreach f in array array['pending_friend_requests()','set_username(text)','send_friend_request(text)','respond_friend(uuid,text)','set_friend_permissions(uuid,jsonb)','friends_overview()',
    'share_trade_idea(uuid)','share_weekly_recap(date,text)','delete_post(uuid)','friend_feed(text,timestamptz,integer)','react_to_post(uuid,text,text)',
    'delete_comment(uuid)','friend_profile(uuid,date)'] loop
    execute format('revoke all on function public.%s from public,anon',f);
    execute format('grant execute on function public.%s to authenticated',f);
  end loop;
end $$;
