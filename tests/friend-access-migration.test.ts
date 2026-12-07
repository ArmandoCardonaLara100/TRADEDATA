import {afterAll,beforeAll,describe,expect,test} from 'vitest';
import {createSupabaseHarness} from './supabase-harness';

const MIGRATION='20261210140000_friend_access.sql';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222',c='33333333-3333-4333-8333-333333333333';
let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
const ids:Record<string,string>={};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json=Record<string,any>;
const call=async<T=Json>(user:string,sql:string,params:unknown[]=[])=>h.asUser(user,async()=>(await h.db.query<{r:T}>(`select ${sql} r`,params)).rows[0].r);
let permissionsBefore:unknown[];

beforeAll(async()=>{
 h=await createSupabaseHarness([a,b,c]);
 await h.migrate(file=>file<MIGRATION);
 for(const [user,name] of [[a,'Ana'],[b,'Beto'],[c,'Caro']] as const){
  await h.db.query('insert into public.profiles(id,name) values($1,$2)',[user,name]);
  await h.asUser(user,async()=>{
   ids[name]=(await h.db.query<{save_trading_account:string}>('select save_trading_account($1::jsonb)',[JSON.stringify({name:`${name} FTMO`,currency:'USD',initialBalance:'10000',breakEvenBand:'15',accountType:'demo',currentPhase:null,rules:[]})])).rows[0].save_trading_account;
   const saved=(await h.db.query<{save_trade:{id:string}}>('select save_trade($1::jsonb)',[JSON.stringify({accountId:ids[name],date:'2026-12-04',symbol:'GBPUSD',direction:'short',riskPercent:'0.005',grossPnl:'250',notes:`${name} private notes`,feelings:'calm'})])).rows[0].save_trade;
   ids[`${name}Trade`]=saved.id;
  });
  await h.db.query(`update public.trades set "evidencePath"=$1 where id=$2`,[`${user}/${ids[`${name}Trade`]}/1-a.png`,ids[`${name}Trade`]]);
 }
 // Ana and Beto are friends; Ana already shares her journal with Beto. Caro is not a friend.
 await h.db.query(`insert into public.friendships(requester,addressee,status) values($1,$2,'accepted')`,[a,b]);
 await h.db.query(`insert into public.friend_permissions(owner,friend,journal,show_amounts) values($1,$2,true,false)`,[a,b]);
 await h.asUser(a,async()=>{await h.db.query('select start_trading_session($1::jsonb)',[JSON.stringify({localDate:'2026-12-04',markets:['london'],rules:{},notes:'Ana premarket',instruments:[{symbol:'XAUUSD',bias:'bullish'}],accounts:[{accountId:ids.Ana}]})]);});
 permissionsBefore=(await h.db.query('select owner,friend,journal,statistics,accounts,calendar,premarkets,show_amounts from public.friend_permissions')).rows;
 await h.migrate(file=>file>=MIGRATION);
});
afterAll(()=>h.db.close());

describe('existing permissions',()=>{
 test('are kept; new modules start off',async()=>{
  expect((await h.db.query('select owner,friend,journal,statistics,accounts,calendar,premarkets,show_amounts from public.friend_permissions')).rows).toEqual(permissionsBefore);
  expect((await h.db.query('select overview,monte_carlo,sessions from public.friend_permissions')).rows).toEqual([{overview:false,monte_carlo:false,sessions:false}]);
 });
 test('older clients that omit the new modules do not switch them off',async()=>{
  await call(a,'public.set_friend_permissions($1,$2::jsonb)',[b,JSON.stringify({overview:true})]);
  await call(a,'public.set_friend_permissions($1,$2::jsonb)',[b,JSON.stringify({journal:true,statistics:false,accounts:false,calendar:false,premarkets:false,showAmounts:false})]);
  expect((await h.db.query('select journal,overview from public.friend_permissions where owner=$1',[a])).rows[0]).toEqual({journal:true,overview:true});
  await call(a,'public.set_friend_permissions($1,$2::jsonb)',[b,JSON.stringify({overview:false})]);
 });
});

describe('module data',()=>{
 test('only shared modules are readable, by friends only',async()=>{
  const journal=await call(b,'public.friend_dataset($1,$2)',[a,'journal']);
  expect(journal.user.name).toBe('Ana');
  expect(journal.trades).toHaveLength(1);
  await expect(call(b,'public.friend_dataset($1,$2)',[a,'statistics'])).rejects.toThrow(/not shared/);
  await expect(call(c,'public.friend_dataset($1,$2)',[a,'journal'])).rejects.toThrow(/Friend not found/);
  await expect(call(b,'public.friend_dataset($1,$2)',[a,'accounts'])).rejects.toThrow(/Unknown module/);
  // Base tables stay private.
  expect(await h.asUser(b,async()=>(await h.db.query('select id from public.trades where user_id=$1',[a])).rows)).toEqual([]);
 });
 test('amounts become % of the starting balance unless shared; storage paths never leave',async()=>{
  const hidden=await call(b,'public.friend_dataset($1,$2)',[a,'journal']);
  expect(hidden.amounts).toBe(false);
  expect(hidden.accounts[0]).toMatchObject({currency:'PCT',initialBalance:'100'});
  expect(hidden.trades[0]).toMatchObject({pnl:'2.50000000',notes:'Ana private notes',evidencePath:'shared'});
  expect(JSON.stringify(hidden)).not.toContain(a+'/');
  await call(a,'public.set_friend_permissions($1,$2::jsonb)',[b,JSON.stringify({showAmounts:true,statistics:true})]);
  const shown=await call(b,'public.friend_dataset($1,$2)',[a,'statistics']);
  expect(shown.accounts[0]).toMatchObject({currency:'USD',initialBalance:'10000.00000000'});
  // Statistics never carry notes or evidence.
  expect(shown.trades[0]).toMatchObject({pnl:'250.00000000',notes:'',feelings:'',evidencePath:''});
 });
 test('images are reachable only with journal access',async()=>{
  expect(await call(b,'public.friend_evidence_path($1,$2,1)',[a,ids.AnaTrade])).toBe(`${a}/${ids.AnaTrade}/1-a.png`);
  expect(await call(c,'public.friend_evidence_path($1,$2,1)',[a,ids.AnaTrade])).toBeNull();
  expect(await call(b,'public.friend_evidence_path($1,$2,1)',[a,ids.BetoTrade])).toBeNull(); // not Ana's trade
  await call(a,'public.set_friend_permissions($1,$2::jsonb)',[b,JSON.stringify({journal:false})]);
  expect(await call(b,'public.friend_evidence_path($1,$2,1)',[a,ids.AnaTrade])).toBeNull();
  await call(a,'public.set_friend_permissions($1,$2::jsonb)',[b,JSON.stringify({journal:true})]);
 });
});

describe('access requests',()=>{
 test('a friend requests modules; the owner approves some; access follows',async()=>{
  await expect(call(c,'public.request_friend_access($1,$2::text[],$3)',[a,['overview'],''])).rejects.toThrow(/Friend not found/);
  await expect(call(b,'public.request_friend_access($1,$2::text[],$3)',[a,['journal'],''])).rejects.toThrow(/cannot see yet/);
  ids.req=await call<string>(b,'public.request_friend_access($1,$2::text[],$3)',[a,['overview','sessions','monte_carlo','journal'],'For our review call']);
  const overview=await call(a,'public.friends_overview()');
  expect(overview.accessRequests).toEqual([expect.objectContaining({id:ids.req,modules:['monte_carlo','overview','sessions'],message:'For our review call'})]);
  expect((await h.db.query(`select payload->>'kind' k from public.notifications where user_id=$1 and payload->>'requestId'=$2`,[a,ids.req])).rows).toEqual([{k:'access_request'}]);
  // Beto cannot approve his own request; nobody can grant a module that was not asked.
  await expect(call(b,'public.respond_access_request($1,$2,$3::text[])',[ids.req,'approve',['overview']])).rejects.toThrow(/not found/);
  await expect(call(a,'public.respond_access_request($1,$2,$3::text[])',[ids.req,'approve',['calendar']])).rejects.toThrow(/at least one/);
  await call(a,'public.respond_access_request($1,$2,$3::text[])',[ids.req,'approve',['overview','sessions']]);
  expect((await h.db.query('select overview,sessions,monte_carlo,journal from public.friend_permissions where owner=$1 and friend=$2',[a,b])).rows[0]).toEqual({overview:true,sessions:true,monte_carlo:false,journal:true});
  const sessions=await call(b,'public.friend_dataset($1,$2)',[a,'sessions']);
  expect(sessions.sessions.map((s:Json)=>[s.notes,s.instruments[0].symbol])).toEqual([['Ana premarket','XAUUSD']]);
  await expect(call(b,'public.friend_dataset($1,$2)',[a,'monte_carlo'])).rejects.toThrow(/not shared/);
  expect((await h.db.query(`select payload->>'kind' k from public.notifications where user_id=$1 and payload->>'kind' like 'access%'`,[b])).rows).toEqual([{k:'access_granted'}]);
  await expect(call(a,'public.respond_access_request($1,$2)',[ids.req,'decline'])).rejects.toThrow(/already answered/);
 });
 test('requests are visible only to the two people and are rate limited',async()=>{
  expect(await h.asUser(c,async()=>(await h.db.query('select id from public.friend_access_requests')).rows)).toEqual([]);
  await expect(h.asUser(b,()=>h.db.query(`insert into public.friend_access_requests(requester,owner,modules) values($1,$2,'{journal}')`,[b,a]))).rejects.toThrow(/permission denied/);
  for(let i=0;i<4;i++)await call(b,'public.request_friend_access($1,$2::text[],$3)',[a,['calendar'],'']);
  await expect(call(b,'public.request_friend_access($1,$2::text[],$3)',[a,['calendar'],''])).rejects.toThrow(/Too many/);
 });
 test('revoking removes access immediately; removing the friend removes everything',async()=>{
  await call(a,'public.set_friend_permissions($1,$2::jsonb)',[b,JSON.stringify({overview:false})]);
  await expect(call(b,'public.friend_dataset($1,$2)',[a,'overview'])).rejects.toThrow(/not shared/);
  const friendship=(await h.db.query<{id:string}>('select id from public.friendships')).rows[0].id;
  await call(a,'public.respond_friend($1,$2)',[friendship,'remove']);
  await expect(call(b,'public.friend_dataset($1,$2)',[a,'sessions'])).rejects.toThrow(/Friend not found/);
  expect(await call(b,'public.friend_evidence_path($1,$2,1)',[a,ids.AnaTrade])).toBeNull();
 });
});
