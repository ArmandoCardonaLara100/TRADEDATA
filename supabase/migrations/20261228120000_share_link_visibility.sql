-- Part 0 (Dec 23): a public link exists only for "Público" cards.
--
-- A link is the token whose SHA-256 is trade_shares.token_hash. When a card is not "Público", its token_hash is
-- replaced with the hash of fresh random bytes nobody holds, so every earlier link stops working for good, even if
-- the card later becomes "Público" again (that issues a new link). The app does the same; this trigger makes it
-- hold for any write, including a direct update by the owner through RLS.
--
-- Safe to retry: create or replace, drop trigger if exists, and the one-time update only replaces keys of cards
-- that are not "Público" (running it twice just replaces unknown keys with other unknown keys).
-- Nothing is deleted: trades, evidence, card settings, moderation state and enabled flags are unchanged.

create or replace function public.random_share_hash() returns text language sql volatile set search_path = '' as $$
  select encode(sha256(convert_to(gen_random_uuid()::text||gen_random_uuid()::text||clock_timestamp()::text,'UTF8')),'hex')
$$;
revoke all on function public.random_share_hash() from public,anon,authenticated;

create or replace function public.trade_share_link_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.visibility<>'public' and (tg_op='INSERT' or old.visibility='public' or new.token_hash is distinct from old.token_hash) then
    new.token_hash:=public.random_share_hash();
  end if;
  return new;
end $$;
revoke all on function public.trade_share_link_guard() from public,anon,authenticated;

drop trigger if exists trade_share_link_guard_trigger on public.trade_shares;
create trigger trade_share_link_guard_trigger before insert or update on public.trade_shares
  for each row execute function public.trade_share_link_guard();

-- Cards that are already "Solo yo" or "Amigos": their old links stop working now.
update public.trade_shares set token_hash=public.random_share_hash() where visibility<>'public';
