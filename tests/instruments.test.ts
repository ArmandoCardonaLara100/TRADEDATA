import {describe,expect,test} from 'vitest';
import {CATALOG,instrumentForSymbol,resolveInstrument,searchInstruments} from '@/lib/instruments';

describe('instrument catalog',()=>{
 test('ids and symbols are unique and every instrument has an icon',()=>{
  expect(new Set(CATALOG.map(i=>i.id)).size).toBe(CATALOG.length);
  expect(new Set(CATALOG.map(i=>i.symbol)).size).toBe(CATALOG.length);
  for(const i of CATALOG)expect(i.icon.type).toBeTruthy();
 });
 test('different markets never share an icon; only contract variants of one underlying do',()=>{
  const groups=new Map<string,typeof CATALOG>();
  for(const i of CATALOG){const k=JSON.stringify(i.icon);groups.set(k,[...(groups.get(k)||[]),i]);}
  for(const list of groups.values()){
   if(list.length===1)continue;
   // Same currencies and at most one CFD: e.g. US500 / ES / MES, XAUUSD / GC, EURUSD / 6E.
   expect(new Set(list.map(i=>i.currencies.join())).size).toBe(1);
   expect(list.filter(i=>i.kind==='cfd').length).toBeLessThanOrEqual(1);
  }
  const us=['US30','US500','US100','US2000'].map(s=>JSON.stringify(CATALOG.find(i=>i.symbol===s)!.icon));
  expect(new Set(us).size).toBe(4);
 });
 test('historical symbols resolve like the SQL normalizer',()=>{
  expect(instrumentForSymbol('gbp/usd.r')?.id).toBe('gbpusd');
  expect(instrumentForSymbol('NAS100')?.symbol).toBe('US100');
  expect(instrumentForSymbol('GOLD')?.symbol).toBe('XAUUSD');
  expect(instrumentForSymbol('SOBREOPERE')).toBeNull();
  expect(resolveInstrument('eurusd','GBPUSD')?.id).toBe('eurusd');
 });
 test('search matches ticker or name and lists favorites first',()=>{
  expect(searchInstruments('xau')[0].symbol).toBe('XAUUSD');
  expect(searchInstruments('eur/usd')[0].id).toBe('eurusd');
  const gold=searchInstruments('oro').concat(searchInstruments('gold'));
  expect(gold.length).toBeGreaterThan(0);
  expect(searchInstruments('',['xauusd'])[0].id).toBe('xauusd');
  expect(searchInstruments('',[],'crypto').every(i=>i.category==='crypto')).toBe(true);
  expect(searchInstruments('zzzzzz')).toEqual([]);
 });
});

describe('catalog sources stay in step',()=>{
 test('the migration embeds exactly the generated seed',async()=>{
  const {readFileSync}=await import('node:fs');
  const seed=readFileSync('supabase/seed-data/instruments.sql','utf8').trim();
  expect(readFileSync('supabase/migrations/20261210120000_shared_trades_instruments.sql','utf8')).toContain(seed);
 });
});

describe('money formatting',()=>{
 test('PCT shows percent of starting balance instead of a currency',async()=>{
  const {money,signedMoney}=await import('@/lib/format');
  // Percentages: one decimal and a space before % (redesign step 3).
  expect(money(2.5,'PCT')).toBe('2.5\u00a0%');
  expect(signedMoney(1.2,'PCT')).toBe('+1.2\u00a0%');
  expect(money(2.5,'USD')).toBe('$2.50');
 });
});
