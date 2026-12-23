-- public.reserved_username is internal (used by public.set_username). Supabase's default privileges grant
-- execute on new functions to anon and authenticated; revoke them explicitly. Safe to run again.
revoke all on function public.reserved_username(text) from public, anon, authenticated;
