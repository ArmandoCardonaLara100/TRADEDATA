-- Simulador de fondeo (Part 3). Additive; safe to run twice.
-- Saved scenarios gain the kind 'funding'. Existing 'simulation' and 'bankroll' rows stay exactly as they are:
-- the simulator reads and converts them when they are opened.
do $$
declare v_name text;
begin
  select conname into v_name from pg_constraint where conrelid='public.scenarios'::regclass and contype='c' and pg_get_constraintdef(oid) like '%kind%' and pg_get_constraintdef(oid) not like '%funding%';
  if v_name is not null then
    execute format('alter table public.scenarios drop constraint %I',v_name);
    alter table public.scenarios add constraint scenarios_kind_check check (kind in ('simulation','bankroll','funding'));
  end if;
end $$;
