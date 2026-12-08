import {afterAll,beforeAll,describe,expect,test} from 'vitest';
import {createSupabaseHarness} from './supabase-harness';

const MIGRATION='20261210130000_session_history.sql';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
const ids:Record<string,string>={};
let before:unknown[];

beforeAll(async()=>{
 h=await createSupabaseHarness([a,b]);
 await h.migrate(file=>file<MIGRATION);
 await h.asUser(a,async()=>{
  ids.account=(await h.db.query<{save_trading_account:string}>('select save_trading_account($1::jsonb)',[JSON.stringify({name:'One',currency:'USD',initialBalance:'5000',breakEvenBand:'15',accountType:'demo',currentPhase:null,rules:[]})])).rows[0].save_trading_account;
  // A session saved before this migration, with a free-text instrument.
  ids.old=(await h.db.query<{start_trading_session:string}>('select start_trading_session($1::jsonb)',[JSON.stringify({localDate:'2026-12-03',markets:['london'],intention:'Patience',rules:{},notes:'Old plan',instruments:[{symbol:'NAS100',bias:'bullish',levels:'21,000'}],accounts:[{accountId:ids.account}]})])).rows[0].start_trading_session;
  await h.db.query(`select save_trade_idea($1::jsonb,$2::jsonb)`,[JSON.stringify({date:'2026-12-03',symbol:'NAS100',sessionId:ids.old}),JSON.stringify([{accountId:ids.account,grossPnl:'50'}])]);
  await h.db.query('select close_trading_session($1,$2::jsonb)',[ids.old,JSON.stringify({followedPlan:'yes',wentWell:'Waited',toImprove:''})]);
 });
 before=(await h.db.query('select * from public.trading_sessions order by id')).rows;
 await h.migrate(file=>file>=MIGRATION);
});
afterAll(()=>h.db.close());

describe('session history',()=>{
 test('existing sessions are untouched and readable with scenarios',async()=>{
  const rows=(await h.db.query<Record<string,unknown>>('select * from public.trading_sessions order by id')).rows;
  // Compare the columns that existed before (later migrations add more).
  const keys=Object.keys(before[0] as object).filter(k=>k!=='scenarios'),pick=(r:Record<string,unknown>)=>Object.fromEntries(keys.map(k=>[k,r[k]]));
  expect(rows.map(pick)).toEqual((before as Record<string,unknown>[]).map(pick));
  await h.asUser(a,async()=>{
   expect((await h.db.query('select notes,scenarios from public.trading_session_records where id=$1',[ids.old])).rows).toEqual([{notes:'Old plan',scenarios:''}]);
   expect((await h.db.query('select symbol,instrument_id from public.session_instruments where session_id=$1',[ids.old])).rows).toEqual([{symbol:'NAS100',instrument_id:'us100'}]);
  });
 });
 test('new sessions store scenarios and catalog instruments; unknown ones are refused',async()=>{
  await h.asUser(a,async()=>{
   const start=(instruments:unknown[])=>h.db.query<{start_trading_session:string}>('select start_trading_session($1::jsonb)',[JSON.stringify({localDate:'2026-12-04',markets:['new_york'],rules:{},scenarios:'If London sweeps the high, short to 1.2650.',instruments,accounts:[{accountId:ids.account}]})]);
   await expect(start([{instrumentId:'fake'}])).rejects.toThrow(/catalog/);
   ids.open=(await start([{instrumentId:'xauusd',symbol:'whatever',bias:'bullish'},{instrumentId:'gbpusd',bias:'bearish',levels:'1.2700'}])).rows[0].start_trading_session;
   expect((await h.db.query('select scenarios from public.trading_session_records where id=$1',[ids.open])).rows[0]).toEqual({scenarios:'If London sweeps the high, short to 1.2650.'});
   expect((await h.db.query('select symbol,instrument_id,bias from public.session_instruments where session_id=$1 order by sort_order',[ids.open])).rows).toEqual([{symbol:'XAUUSD',instrument_id:'xauusd',bias:'bullish'},{symbol:'GBPUSD',instrument_id:'gbpusd',bias:'bearish'}]);
  });
 });
 test('editing changes only the fields sent; review fields only once closed',async()=>{
  await h.asUser(a,async()=>{
   await h.db.query('select update_trading_session($1,$2::jsonb)',[ids.open,JSON.stringify({notes:'Edited',instruments:[{instrumentId:'us500',bias:'neutral'}],wentWell:'too early'})]);
   const row=(await h.db.query<Record<string,unknown>>('select notes,scenarios,intention,went_well from public.trading_session_records where id=$1',[ids.open])).rows[0];
   expect(row).toEqual({notes:'Edited',scenarios:'If London sweeps the high, short to 1.2650.',intention:'',went_well:''});
   expect((await h.db.query('select symbol from public.session_instruments where session_id=$1',[ids.open])).rows).toEqual([{symbol:'US500'}]);
   await h.db.query('select update_trading_session($1,$2::jsonb)',[ids.old,JSON.stringify({toImprove:'Size down after a win'})]);
   expect((await h.db.query('select to_improve,went_well from public.trading_session_records where id=$1',[ids.old])).rows[0]).toEqual({to_improve:'Size down after a win',went_well:'Waited'});
  });
 });
 test('other users can neither read nor edit a session',async()=>{
  await h.asUser(b,async()=>{
   expect((await h.db.query('select id from public.trading_session_records')).rows).toEqual([]);
   await expect(h.db.query('select update_trading_session($1,$2::jsonb)',[ids.old,JSON.stringify({notes:'hijack'})])).rejects.toThrow(/not found/);
   expect((await h.db.query('delete from public.trading_sessions where id=$1 returning id',[ids.old])).rows).toEqual([]);
  });
  expect((await h.db.query('select notes from public.trading_sessions where id=$1',[ids.old])).rows[0]).toEqual({notes:'Old plan'});
 });
 test('deleting a closed session keeps its trades in the journal',async()=>{
  await h.asUser(a,async()=>{
   await h.db.query('delete from public.trading_sessions where id=$1',[ids.old]);
   expect((await h.db.query('select pnl::text,"sessionId" from public.trades where symbol=$1',['NAS100'])).rows).toEqual([{pnl:'50.00000000',sessionId:null}]);
  });
 });
});
