import {afterAll,beforeAll,describe,expect,test} from 'vitest';
import {createSupabaseHarness} from './supabase-harness';

const MIGRATION='20261212120000_session_builder_v2.sql';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
const own=`${a}/answers/33333333-3333-4333-8333-333333333333.png`,foreign=`${b}/answers/44444444-4444-4444-8444-444444444444.png`;
let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
const ids:Record<string,string>={};
let before:unknown[];
const start=(data:Record<string,unknown>)=>h.db.query<{start_trading_session:string}>('select start_trading_session($1::jsonb)',[JSON.stringify({localDate:'2026-12-08',rules:{},accounts:[{accountId:ids.account}],...data})]).then(r=>r.rows[0].start_trading_session);

beforeAll(async()=>{
 h=await createSupabaseHarness([a,b]);
 await h.migrate(file=>file<MIGRATION);
 await h.asUser(a,async()=>{
  ids.account=(await h.db.query<{save_trading_account:string}>('select save_trading_account($1::jsonb)',[JSON.stringify({name:'One',currency:'USD',initialBalance:'5000',breakEvenBand:'15',accountType:'demo',currentPhase:null,rules:[]})])).rows[0].save_trading_account;
  // A session saved before this migration, with the old bias + key levels.
  ids.old=await start({localDate:'2026-12-03',instruments:[{symbol:'XAUUSD',bias:'bullish',levels:'2,655'}]});
  await h.db.query('select close_trading_session($1,$2::jsonb)',[ids.old,JSON.stringify({followedPlan:'yes',wentWell:'',toImprove:''})]);
 });
 before=(await h.db.query('select session_id,symbol,instrument_id,bias,levels,sort_order from public.session_instruments order by session_id,sort_order')).rows;
 await h.migrate(file=>file===MIGRATION);
},120_000);
afterAll(async()=>{await h?.db.close();});

describe('session builder v2 migration',()=>{
 test('existing instruments keep bias and key levels; new fields start empty',async()=>{
  const rows=(await h.db.query('select session_id,symbol,instrument_id,bias,levels,sort_order from public.session_instruments order by session_id,sort_order')).rows;
  expect(rows).toEqual(before);
  expect((await h.db.query('select note,image_path from public.session_instruments where session_id=$1',[ids.old])).rows).toEqual([{note:'',image_path:''}]);
 });
 test('a new session saves the note and a chart photo from the caller’s own folder only',async()=>{
  await h.asUser(a,async()=>{
   const id=await start({instruments:[{instrumentId:'xauusd',symbol:'XAUUSD',bias:'bullish',note:'Waiting for the Asia low sweep',imagePath:own},{symbol:'EURUSD',bias:null,imagePath:foreign},{symbol:'US100',bias:'bearish',imagePath:'../../etc/passwd'}]});
   const rows=(await h.db.query('select symbol,bias,note,image_path,levels from public.session_instruments where session_id=$1 order by sort_order',[id])).rows;
   expect(rows).toEqual([
    {symbol:'XAUUSD',bias:'bullish',note:'Waiting for the Asia low sweep',image_path:own,levels:''},
    {symbol:'EURUSD',bias:'neutral',note:'',image_path:'',levels:''},
    {symbol:'US100',bias:'bearish',note:'',image_path:'',levels:''},
   ]);
   ids.created=id;
  });
 });
 test('editing a session keeps the note and photo it sends',async()=>{
  await h.asUser(a,async()=>{
   await h.db.query('select update_trading_session($1,$2::jsonb)',[ids.created,JSON.stringify({instruments:[{symbol:'XAUUSD',instrumentId:'xauusd',bias:'neutral',note:'Changed my mind',imagePath:own}]})]);
   expect((await h.db.query('select bias,note,image_path from public.session_instruments where session_id=$1',[ids.created])).rows).toEqual([{bias:'neutral',note:'Changed my mind',image_path:own}]);
  });
 });
 test('another user cannot read the instruments',async()=>{
  await h.asUser(b,async()=>{expect((await h.db.query('select * from public.session_instruments where session_id=$1',[ids.created])).rows).toEqual([]);});
 });
 test('session images may be up to 10 MB',async()=>{
  expect((await h.db.query("select file_size_limit from storage.buckets where id='session-evidence'")).rows).toEqual([{file_size_limit:10485760}]);
 });
});
