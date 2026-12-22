import {afterAll,beforeAll,describe,expect,test} from 'vitest';
import {createSupabaseHarness} from './supabase-harness';

const MIGRATION='20261205120000_trading_sessions.sql';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
const ids:Record<string,string>={};
let before:unknown;
const snapshot=async()=>(await h.db.query(`select id,"accountId","ideaId",pnl::text,version,symbol,date from public.trades order by id`)).rows;
const session=(extra:Record<string,unknown>={})=>JSON.stringify({localDate:'2026-12-03',markets:['london','new_york'],rest:4,focus:3,emotional:4,intention:'Ejecutar mi plan',
 rules:{maxTrades:{enabled:true,value:2}},notes:'Oro respetó Asia',shared:true,
 instruments:[{symbol:'XAUUSD',bias:'bullish',levels:'2,655 resistencia'},{symbol:'GBPUSD',bias:'bearish',levels:'1.2710'}],
 accounts:[{accountId:ids.one,riskPct:'0.5'},{accountId:ids.two,riskPct:'0.5'}],...extra});

beforeAll(async()=>{
 h=await createSupabaseHarness([a,b]);
 await h.migrate(file=>file<MIGRATION);
 await h.asUser(a,async()=>{
  for(const name of ['one','two'])ids[name]=(await h.db.query<{save_trading_account:string}>('select save_trading_account($1::jsonb)',[JSON.stringify({name,currency:'USD',initialBalance:'5000',breakEvenBand:'15',accountType:'demo',currentPhase:null,rules:[]})])).rows[0].save_trading_account;
  await h.db.query('select save_trade($1::jsonb)',[JSON.stringify({accountId:ids.one,date:'2026-12-01',grossPnl:'50'})]);
 });
 await h.asUser(b,async()=>{ids.other=(await h.db.query<{save_trading_account:string}>('select save_trading_account($1::jsonb)',[JSON.stringify({name:'b',currency:'USD',initialBalance:'5000',breakEvenBand:'15',accountType:'demo',currentPhase:null,rules:[]})])).rows[0].save_trading_account;});
 before=await snapshot();
 await h.migrate(file=>file>=MIGRATION);
 // Part 4: sharing a premarket needs 18+ and the community rules.
 for(const u of [a,b]){await h.db.query(`insert into public.profiles(id,name) values($1,'x') on conflict do nothing`,[u]);await h.asUser(u,async()=>{await h.db.query('select public.confirm_age()');await h.db.query(`select public.accept_community_rules(public.community_rules_version(),'es')`);});}
});
afterAll(()=>h.db.close());

describe('migration',()=>{
 test('existing trades are untouched and have no session or levels',async()=>{
  expect(await snapshot()).toEqual(before);
  expect((await h.db.query('select "sessionId","entryPrice",lots from public.trade_records')).rows).toEqual([{sessionId:null,entryPrice:null,lots:null},{sessionId:null,entryPrice:null,lots:null}].slice(0,(before as unknown[]).length));
 });
});

describe('sessions',()=>{
 test('start → trade on N accounts → close, with one open session at a time',async()=>{
  await h.asUser(a,async()=>{
   ids.session=(await h.db.query<{start_trading_session:string}>('select start_trading_session($1::jsonb)',[session({savePlan:true})])).rows[0].start_trading_session;
   await expect(h.db.query('select start_trading_session($1::jsonb)',[session()])).rejects.toThrow(/already open/);
   expect((await h.db.query('select symbol,bias,levels from public.session_instruments order by sort_order')).rows).toEqual([{symbol:'XAUUSD',bias:'bullish',levels:'2,655 resistencia'},{symbol:'GBPUSD',bias:'bearish',levels:'1.2710'}]);
   expect((await h.db.query('select risk_pct from public.session_account_records order by account_id')).rows).toHaveLength(2);
   expect((await h.db.query<{rules:unknown;intention:string}>('select rules,intention from public.trading_plans')).rows[0]).toEqual({rules:{maxTrades:{enabled:true,value:2}},intention:'Ejecutar mi plan'});
   // One idea on two accounts, linked to the session, with planned levels and lots per account.
   const shared={date:'2026-12-03',tradeTime:'08:12',symbol:'GBPUSD',direction:'short',strategy:'New York Reversal',rewardRisk:'2.5',sessionId:ids.session,entryPrice:'1.2708',stopPrice:'1.2728',targetPrice:'1.2658'};
   const saved=(await h.db.query<{save_trade_idea:{id:string;ideaId:string;sessionId:string;lots:string;entryPrice:string}[]}>('select save_trade_idea($1::jsonb,$2::jsonb)',[JSON.stringify(shared),JSON.stringify([{accountId:ids.one,grossPnl:'62.5',lots:'0.12',riskPercent:'0.005'},{accountId:ids.two,grossPnl:'62.5',lots:'0.13',riskPercent:'0.005'}])])).rows[0].save_trade_idea;
   expect(saved.map(s=>[s.sessionId,s.lots,s.entryPrice])).toEqual([[ids.session,'0.120000','1.2708000000'],[ids.session,'0.130000','1.2708000000']]);
   expect(new Set(saved.map(s=>s.ideaId)).size).toBe(1);
   // Planned levels are idea fields: editing one execution updates the sibling.
   await h.db.query('update public.trades set "stopPrice"=1.2730 where id=$1',[saved[0].id]);
   expect((await h.db.query('select "stopPrice" from public.trade_records where id=$1',[saved[1].id])).rows[0]).toEqual({stopPrice:'1.2730000000'});
   await h.db.query('select close_trading_session($1,$2::jsonb)',[ids.session,JSON.stringify({followedPlan:'yes',wentWell:'Esperé confirmación',toImprove:'Nada'})]);
   expect((await h.db.query('select followed_plan,ended_at is not null closed from public.trading_session_records')).rows[0]).toEqual({followed_plan:'yes',closed:true});
   await expect(h.db.query('select close_trading_session($1,$2::jsonb)',[ids.session,'{}'])).rejects.toThrow(/Open session not found/);
   // Closed sessions take no new trades; a new session can start.
   await expect(h.db.query('select save_trade_idea($1::jsonb,$2::jsonb)',[JSON.stringify(shared),JSON.stringify([{accountId:ids.one,grossPnl:'1'}])])).rejects.toThrow(/closed/);
   await h.db.query('select start_trading_session($1::jsonb)',[session({localDate:'2026-12-04'})]);
  });
 });
 test('deleting a session keeps its trades',async()=>{
  await h.asUser(a,async()=>{
   const count=(await h.db.query<{n:number}>('select count(*)::int n from public.trades')).rows[0].n;
   await h.db.query('delete from public.trading_sessions where id=$1',[ids.session]);
   expect((await h.db.query<{n:number}>('select count(*)::int n from public.trades')).rows[0].n).toBe(count);
   expect((await h.db.query<{n:number}>('select count(*)::int n from public.trades where "sessionId" is not null')).rows[0].n).toBe(0);
  });
 });
 test('screenshot paths must live under the owner and session',async()=>{
  await h.asUser(a,async()=>{
   const open=(await h.db.query<{id:string}>('select id from public.trading_sessions where ended_at is null')).rows[0].id;
   await expect(h.db.query('select set_session_screenshot($1,$2)',[open,`${b}/${open}/x.png`])).rejects.toThrow(/Invalid screenshot path/);
   expect((await h.db.query<{set_session_screenshot:string|null}>('select set_session_screenshot($1,$2)',[open,`${a}/${open}/one.png`])).rows[0].set_session_screenshot).toBeNull();
   expect((await h.db.query<{set_session_screenshot:string|null}>('select set_session_screenshot($1,$2)',[open,`${a}/${open}/two.png`])).rows[0].set_session_screenshot).toBe(`${a}/${open}/one.png`);
  });
 });
 test('instrument specs are validated per user',async()=>{
  await h.asUser(a,async()=>{
   await h.db.query(`insert into public.instrument_specs(user_id,symbol,point_value) values($1,'GBPJPY',640)`,[a]);
   await expect(h.db.query(`insert into public.instrument_specs(user_id,symbol,point_value) values($1,'gbp/jpy',640)`,[a])).rejects.toThrow(/check/);
  });
 });
});

describe('row-level security',()=>{
 test('another user cannot read or use sessions, plans, specs or someone else\'s accounts',async()=>{
  await h.asUser(b,async()=>{
   for(const table of ['trading_sessions','session_instruments','session_accounts','trading_plans','instrument_specs','trading_session_records'])expect((await h.db.query(`select * from public.${table}`)).rows).toHaveLength(0);
   await expect(h.db.query('select start_trading_session($1::jsonb)',[session()])).rejects.toThrow(/Account not found/);
  });
  const open=(await h.db.query<{id:string}>('select id from public.trading_sessions where ended_at is null and user_id=$1',[a])).rows[0].id;
  await h.asUser(b,async()=>{
   await expect(h.db.query('select close_trading_session($1,$2::jsonb)',[open,'{}'])).rejects.toThrow(/Open session not found/);
   await expect(h.db.query('select set_session_screenshot($1,$2)',[open,`${b}/${open}/x.png`])).rejects.toThrow(/Invalid screenshot path|Session not found/);
   await expect(h.db.query('select save_trade_idea($1::jsonb,$2::jsonb)',[JSON.stringify({symbol:'X',sessionId:open}),JSON.stringify([{accountId:ids.other,grossPnl:'1'}])])).rejects.toThrow(/closed or does not exist/);
  });
 });
});
