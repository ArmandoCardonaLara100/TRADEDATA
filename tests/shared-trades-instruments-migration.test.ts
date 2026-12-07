import {afterAll,beforeAll,describe,expect,test} from 'vitest';
import {createSupabaseHarness} from './supabase-harness';
import {CATALOG} from '@/lib/instruments/catalog.generated';

const MIGRATION='20261210120000_shared_trades_instruments.sql';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
const ids:Record<string,string>={};
let before:unknown;
const money=async()=>(await h.db.query(`select id,"accountId",pnl::text,"grossPnl"::text,commission::text,"riskPercent"::text,date,sequence from public.trades order by id`)).rows;
const save=(data:Record<string,unknown>,id?:string)=>h.db.query<{save_trade:Record<string,string|null>}>(id?'select save_trade($1::jsonb,$2)':'select save_trade($1::jsonb)',id?[JSON.stringify(data),id]:[JSON.stringify(data)]).then(r=>r.rows[0].save_trade);

beforeAll(async()=>{
 h=await createSupabaseHarness([a,b]);
 await h.migrate(file=>file<MIGRATION);
 await h.asUser(a,async()=>{
  for(const name of ['one','two'])ids[name]=(await h.db.query<{save_trading_account:string}>('select save_trading_account($1::jsonb)',[JSON.stringify({name,currency:'USD',initialBalance:'5000',breakEvenBand:'15',accountType:'demo',currentPhase:null,rules:[]})])).rows[0].save_trading_account;
  await h.db.query(`insert into public.saved_instruments(user_id,name) values($1,'EUR/USD'),($1,'DEDEFEF')`,[a]);
  // A trade on two accounts saved before notes were shared: images and notes only on one execution.
  const saved=(await h.db.query<{save_trade_idea:{id:string;ideaId:string}[]}>('select save_trade_idea($1::jsonb,$2::jsonb)',[JSON.stringify({date:'2026-12-04',symbol:'GBP/USD',direction:'short',strategy:'NY Reversal'}),
   JSON.stringify([{accountId:ids.one,grossPnl:'-49.6',riskPercent:'0.005'},{accountId:ids.two,grossPnl:'-49.6',riskPercent:'0.005'}])])).rows[0].save_trade_idea;
  ids.e1=saved[0].id;ids.e2=saved[1].id;ids.idea=saved[0].ideaId;
  await h.db.query('select save_trade($1::jsonb)',[JSON.stringify({accountId:ids.one,date:'2026-12-04',symbol:'SOBREOPERE',grossPnl:'-61.4'})]);
 });
 await h.db.query(`update public.trades set notes='Esperé el barrido.',"evidencePath"=$2||'/'||id||'/1-a.png',mindset='neutral',"setupGrade"='B+' where id=$1`,[ids.e1,a]);
 await h.db.query(`update public.trades set notes='Salí antes en esta cuenta.',"evidenceUrl"='https://tradingview.com/x/1' where id=$1`,[ids.e2]);
 before=await money();
 await h.migrate(file=>file>=MIGRATION);
});
afterAll(()=>h.db.close());

describe('catalog',()=>{
 test('the provided list is the catalog, readable but not writable by users',async()=>{
  const rows=(await h.db.query<{n:number;cats:number}>('select count(*)::int n,count(distinct category)::int cats from public.instruments')).rows[0];
  expect(rows).toEqual({n:CATALOG.length,cats:8});
  expect(CATALOG).toHaveLength(221);
  await h.asUser(a,async()=>{
   expect((await h.db.query('select symbol from public.instruments where id=$1',['xauusd'])).rows).toEqual([{symbol:'XAUUSD'}]);
   await expect(h.db.query(`insert into public.instruments(id,symbol,name,kind,category,icon) values('zz','ZZ','Fake','cfd','forex','{}')`)).rejects.toThrow(/permission denied/);
  });
 });
 test('existing trades link to the catalog by symbol without rewriting it; saved instruments become favorites',async()=>{
  const rows=(await h.db.query<{symbol:string;instrumentId:string|null}>('select symbol,"instrumentId" from public.trades order by symbol')).rows;
  expect(rows).toEqual([{symbol:'GBP/USD',instrumentId:'gbpusd'},{symbol:'GBP/USD',instrumentId:'gbpusd'},{symbol:'SOBREOPERE',instrumentId:null}]);
  expect((await h.db.query('select instrument_id from public.instrument_favorites where user_id=$1',[a])).rows).toEqual([{instrument_id:'eurusd'}]);
 });
});

describe('shared trades',()=>{
 test('money stays per account and nothing is lost',async()=>{expect(await money()).toEqual(before);});
 test('existing executions now share notes (joined), images and links (combined), grade and mindset',async()=>{
  const rows=(await h.db.query<Record<string,unknown>>(`select notes,"evidencePath","evidenceUrl","setupGrade",mindset from public.trades where "ideaId"=$1 order by sequence`,[ids.idea])).rows;
  expect(rows[0]).toEqual(rows[1]);
  expect(String(rows[0].notes).split('\n\n').sort()).toEqual(['Esperé el barrido.','Salí antes en esta cuenta.']);
  expect(rows[0]).toMatchObject({evidencePath:`${a}/${ids.e1}/1-a.png`,evidenceUrl:'https://tradingview.com/x/1',setupGrade:'B+',mindset:'neutral'});
 });
 test('editing one execution updates the shared information of the others, never their money',async()=>{
  await h.asUser(a,async()=>{
   const current=(await h.db.query<{version:number}>('select version from public.trades where id=$1',[ids.e2])).rows[0].version;
   await save({accountId:ids.two,date:'2026-12-04',instrumentId:'gbpusd',direction:'short',strategy:'NY Reversal',grossPnl:'-45',commission:'4.6',riskPercent:'0.004',notes:'Nueva nota',feelings:'Tranquilo',entryPrice:'1.2708',exitPrice:'1.2728',stopPrice:'1.2728',targetPrice:'1.2658',version:current},ids.e2);
   const rows=(await h.db.query<Record<string,unknown>>(`select notes,feelings,"entryPrice"::text,"exitPrice"::text,pnl::text,"riskPercent"::text from public.trades where "ideaId"=$1 order by "accountId"=$2 desc`,[ids.idea,ids.one])).rows;
   expect(rows.map(r=>[r.notes,r.feelings,r.entryPrice,r.exitPrice])).toEqual([['Nueva nota','Tranquilo','1.2708000000','1.2728000000'],['Nueva nota','Tranquilo','1.2708000000','1.2728000000']]);
   expect(rows.map(r=>[r.pnl,r.riskPercent])).toEqual([['-49.60000000','0.00500000'],['-49.60000000','0.00400000']]);
   // An image added on one execution appears on the other.
   await h.db.query('select set_trade_evidence_path($1,2,$2)',[ids.e2,`${a}/${ids.e2}/2-b.png`]);
   expect((await h.db.query<{p:string}>(`select "additionalEvidencePaths"[1] p from public.trades where id=$1`,[ids.e1])).rows[0].p).toBe(`${a}/${ids.e2}/2-b.png`);
  });
 });
 test('older payloads without prices keep them; the catalog sets the symbol; unknown instruments are refused',async()=>{
  await h.asUser(a,async()=>{
   const row=(await h.db.query<{version:number}>('select version from public.trades where id=$1',[ids.e1])).rows[0];
   const saved=await save({accountId:ids.one,date:'2026-12-04',symbol:'GBP/USD',grossPnl:'-49.6',notes:'Nueva nota',version:row.version},ids.e1);
   expect([saved.entryPrice,saved.instrumentId,saved.symbol]).toEqual(['1.2708000000','gbpusd','GBP/USD']);
   expect((await save({accountId:ids.one,instrumentId:'xauusd',symbol:'anything',grossPnl:'10'})).symbol).toBe('XAUUSD');
   await expect(save({accountId:ids.one,instrumentId:'notreal',grossPnl:'10'})).rejects.toThrow(/catalog/);
  });
 });
 test('image files still used by another execution are not reported for deletion',async()=>{
  await h.asUser(a,async()=>{
   const path=`${a}/${ids.e1}/1-a.png`;
   await h.db.query('delete from public.trades where id=$1',[ids.e1]);
   expect((await h.db.query<{r:string[]}>('select public.unreferenced_evidence_paths($1::text[]) r',[[path,`${a}/gone.png`]])).rows[0].r).toEqual([`${a}/gone.png`]);
  });
 });
 test('linking merges shared information from every execution',async()=>{
  await h.asUser(a,async()=>{
   const x=await save({accountId:ids.one,date:'2026-12-05',instrumentId:'eurusd',grossPnl:'20',notes:'Nota A'});
   const y=await save({accountId:ids.two,date:'2026-12-05',instrumentId:'eurusd',grossPnl:'40',notes:'Nota B',evidenceUrl:'https://tradingview.com/x/2'});
   await h.db.query('select link_trade_executions($1::uuid[])',[[x.id,y.id]]);
   const rows=(await h.db.query<Record<string,unknown>>(`select notes,"evidenceUrl",pnl::text from public.trades where id=any($1::uuid[]) order by pnl`,[[x.id,y.id]])).rows;
   expect(rows.map(r=>r.pnl)).toEqual(['20.00000000','40.00000000']);
   for(const r of rows){expect(String(r.notes).split('\n\n').sort()).toEqual(['Nota A','Nota B']);expect(r.evidenceUrl).toBe('https://tradingview.com/x/2');}
  });
 });
});

describe('favorites',()=>{
 test('users manage only their own favorites, only for catalog instruments',async()=>{
  await h.asUser(b,async()=>{
   expect((await h.db.query('select * from public.instrument_favorites')).rows).toHaveLength(0);
   await h.db.query(`insert into public.instrument_favorites(user_id,instrument_id) values($1,'xauusd')`,[b]);
   await expect(h.db.query(`insert into public.instrument_favorites(user_id,instrument_id) values($1,'xauusd')`,[a])).rejects.toThrow(/row-level/);
   await expect(h.db.query(`insert into public.instrument_favorites(user_id,instrument_id) values($1,'fake')`,[b])).rejects.toThrow(/foreign key/);
  });
 });
});
