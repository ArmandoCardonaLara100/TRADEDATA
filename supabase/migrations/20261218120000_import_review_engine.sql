-- December 12: import review engine. Additive only; no existing row is rewritten.

-- 1. A saved column mapping can also remember the trader's date order for that kind of file
--    (the strongest clue after the file's own dates). Null until the trader chooses one.
alter table public.import_mappings
  add column options jsonb check (options is null or (jsonb_typeof(options)='object' and octet_length(options::text) <= 2000));

-- 2. Common names for catalog instruments, the same list as the app (src/lib/instruments/index.ts).
--    A symbol that is a catalog instrument of its own (GC, NQ, ES, YM and their micros) keeps its contract.
create or replace function public.catalog_instrument_id(p_symbol text) returns text language sql stable set search_path = '' as $$
  with s as (select upper(regexp_replace(split_part(coalesce(p_symbol,''),'.',1),'[^A-Za-z0-9]','','g')) v)
  select coalesce(
    (select i.id from public.instruments i, s where i.symbol=s.v),
    (select i.id from public.instruments i, s where i.symbol=(case s.v
      when 'NAS100' then 'US100' when 'USTEC' then 'US100' when 'NAS' then 'US100'
      when 'SPX500' then 'US500' when 'SPX' then 'US500' when 'SP500' then 'US500'
      when 'DE40' then 'GER40' when 'GER30' then 'GER40' when 'DJ30' then 'US30' when 'DOW' then 'US30'
      when 'GOLD' then 'XAUUSD' when 'ORO' then 'XAUUSD' when 'XAU' then 'XAUUSD'
      when 'SILVER' then 'XAGUSD' when 'PLATA' then 'XAGUSD' when 'XAG' then 'XAGUSD'
      when 'WTI' then 'USOIL' when 'BRENT' then 'UKOIL' else null end))
  )
$$;
