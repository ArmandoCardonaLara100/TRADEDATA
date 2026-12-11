-- Legal acceptance on the user's profile (additive, nullable: existing users are not touched).
-- Only trusted server code (service role) records acceptance; a signed-in user can neither set,
-- change nor clear it, and once recorded it is never overwritten.
alter table public.profiles
  add column if not exists terms_accepted_at timestamptz,
  add column if not exists terms_version text check (terms_version is null or length(terms_version) between 1 and 20);

create or replace function public.protect_profile_terms()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if current_user in ('authenticated', 'anon') then
      new.terms_accepted_at := null;
      new.terms_version := null;
    end if;
  elsif current_user in ('authenticated', 'anon') or old.terms_accepted_at is not null then
    new.terms_accepted_at := old.terms_accepted_at;
    new.terms_version := old.terms_version;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_protect_terms on public.profiles;
create trigger profiles_protect_terms
  before insert or update on public.profiles
  for each row execute function public.protect_profile_terms();

comment on column public.profiles.terms_accepted_at is 'When the user accepted the Terms and the Privacy Notice at sign-up (server time, UTC). Null for accounts created before consent was required.';
comment on column public.profiles.terms_version is 'Version of the legal documents accepted at sign-up, e.g. 2026-11-19.';
