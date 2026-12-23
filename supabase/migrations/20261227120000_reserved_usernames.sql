-- Community foundation audit (Dec 22): reserved usernames for /@usuario.
-- Replaces only public.set_username (same signature, so its grants stay). Existing usernames are never changed:
-- a user who already holds a name keeps it and can save it again; new choices of a reserved name are refused.
-- Safe to run again (create or replace).
create or replace function public.reserved_username(p_username text) returns boolean language sql immutable set search_path = '' as $$
  select lower(btrim(coalesce(p_username,''))) = any(array[
    'admin','administrator','administrador','root','support','soporte','help','ayuda','moderator','moderador','moderation','moderacion',
    'staff','team','equipo','official','oficial','system','sistema','security','seguridad','billing','legal','privacy','privacidad',
    'terms','terminos','api','www','mail','login','register','settings','dashboard','comunidad','community','null','undefined',
    'anonymous','anonimo','everyone','todos','trader','traders'])
    or lower(btrim(coalesce(p_username,''))) like 'tradedata%' or lower(btrim(coalesce(p_username,''))) like 'tradingdata%'
$$;
revoke all on function public.reserved_username(text) from public;

create or replace function public.set_username(p_username text) returns text language plpgsql security definer set search_path = '' as $$
declare v text := lower(btrim(p_username));
begin
  if auth.uid() is null then raise sqlstate '42501' using message='Authentication required'; end if;
  if v !~ '^[a-z0-9_]{3,20}$' then raise sqlstate '22023' using message='Use 3 to 20 letters, numbers or underscores'; end if;
  if public.reserved_username(v) and not exists(select 1 from public.profiles where id=auth.uid() and username=v) then
    raise sqlstate '22023' using message='That username is reserved'; end if;
  if exists(select 1 from public.profiles where username=v and id<>auth.uid()) then raise sqlstate '23505' using message='That username is taken'; end if;
  insert into public.profiles(id,username) values(auth.uid(),v) on conflict (id) do update set username=excluded.username;
  return v;
end $$;
