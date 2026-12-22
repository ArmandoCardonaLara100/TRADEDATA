import {afterAll,beforeAll,describe,expect,test} from 'vitest';
import {createSupabaseHarness} from './supabase-harness';

const MIGRATION='20261211120000_session_templates_guide.sql';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
const ids:Record<string,string>={};
let before:unknown[],tradesBefore:unknown[];
const q=<T=Record<string,unknown>>(sql:string,params:unknown[]=[])=>h.db.query<T>(sql,params).then(r=>r.rows);

beforeAll(async()=>{
 h=await createSupabaseHarness([a,b]);
 await h.migrate(file=>file<MIGRATION);
 await h.asUser(a,async()=>{
  ids.account=(await q<{save_trading_account:string}>('select save_trading_account($1::jsonb)',[JSON.stringify({name:'One',currency:'USD',initialBalance:'5000',breakEvenBand:'15',accountType:'demo',currentPhase:null,rules:[]})]))[0].save_trading_account;
  ids.old=(await q<{start_trading_session:string}>('select start_trading_session($1::jsonb)',[JSON.stringify({localDate:'2026-12-03',markets:['london'],rules:{},notes:'Old plan',scenarios:'If…',instruments:[{instrumentId:'xauusd',bias:'bullish'}],accounts:[{accountId:ids.account}]})]))[0].start_trading_session;
  await q(`select save_trade_idea($1::jsonb,$2::jsonb)`,[JSON.stringify({date:'2026-12-03',instrumentId:'xauusd',sessionId:ids.old,notes:'trade note'}),JSON.stringify([{accountId:ids.account,grossPnl:'50',riskPercent:'0.01'}])]);
  await q('select close_trading_session($1,$2::jsonb)',[ids.old,JSON.stringify({followedPlan:'yes',wentWell:'Waited',toImprove:''})]);
 });
 before=await q('select * from public.trading_sessions order by id');
 tradesBefore=await q('select * from public.trades order by id');
 await h.migrate(file=>file>=MIGRATION);
});
afterAll(()=>h.db.close());

describe('existing data',()=>{
 test('sessions keep every value and have no template; trades are untouched',async()=>{
  const now=await q<Record<string,unknown>>('select * from public.trading_sessions order by id');
  expect(now.map(r=>{const {template:_t,pre_answers:_p,post_answers:_o,lesson:_l,execution_rating:_e,post_completed_at:_c,plan_answers:_pa,...rest}=r;return rest;})).toEqual(before);
  expect(now[0]).toMatchObject({template:null,pre_answers:{},post_answers:{},plan_answers:{},lesson:'',execution_rating:null,post_completed_at:null});
  // Later migrations may only add the exact times, the phase and its review flag; every original column keeps its value.
  const trades=await q<Record<string,unknown>>('select * from public.trades order by id');
  expect(trades.map(r=>{const {openedAt:_op,closedAt:_cl,phaseId:_ph,phaseStatus:_ps,phaseReview:_pr,...rest}=r;return rest;})).toEqual(tradesBefore);
 });
});

describe('templates, drafts and answers',()=>{
 test('templates are private; one default per user',async()=>{
  await h.asUser(a,async()=>{
   ids.t1=(await q<{id:string}>(`insert into public.session_templates(user_id,name,pre_blocks,post_blocks,is_default) values($1,'Mi premarket NY','[{"id":"x","kind":"field","type":"short_text","label":"Q"}]','[]',true) returning id`,[a]))[0].id;
   await expect(q(`insert into public.session_templates(user_id,name,is_default) values($1,'Two',true)`,[a])).rejects.toThrow(/duplicate key/);
   await expect(q(`insert into public.session_templates(user_id,name) values($1,'Theirs')`,[b])).rejects.toThrow(/row-level/);
   await expect(q(`insert into public.session_templates(user_id,name) values($1,' ')`,[a])).rejects.toThrow(/check/);
  });
  await h.asUser(b,async()=>{expect(await q('select id from public.session_templates')).toEqual([]);expect(await q('update public.session_templates set name=$1 returning id',['x'])).toEqual([]);});
 });
 test('starting a session stores the template snapshot and answers, clears the draft and counts the use',async()=>{
  await h.asUser(a,async()=>{
   await q(`insert into public.session_drafts(user_id,template_id,data) values($1,$2,'{"preAnswers":{"x":"draft"}}')`,[a,ids.t1]);
   const template={id:ids.t1,name:'Mi premarket NY',pre:[{id:'x',kind:'field',type:'short_text',label:'Q'}],post:[{id:'y',kind:'field',type:'rating',label:'R'}]};
   ids.s=(await q<{start_trading_session:string}>('select start_trading_session($1::jsonb)',[JSON.stringify({localDate:'2026-12-07',rules:{},template,preAnswers:{x:'Liquidity above 1.2750'},instruments:[],accounts:[{accountId:ids.account}]})]))[0].start_trading_session;
   expect((await q('select template->>$2 name,pre_answers from public.trading_session_records where id=$1',[ids.s,'name']))[0]).toEqual({name:'Mi premarket NY',pre_answers:{x:'Liquidity above 1.2750'}});
   expect(await q('select * from public.session_drafts')).toEqual([]);
   expect((await q('select used_count from public.session_templates where id=$1',[ids.t1]))[0]).toEqual({used_count:1});
   // Editing the template later does not change the session's snapshot.
   await q(`update public.session_templates set name='Renamed',pre_blocks='[]' where id=$1`,[ids.t1]);
   expect((await q('select template->>$2 name,jsonb_array_length(template->$3) n from public.trading_sessions where id=$1',[ids.s,'name','pre']))[0]).toEqual({name:'Mi premarket NY',n:1});
  });
 });
 test('post-market answers are saved only after closing; completion is recorded',async()=>{
  await h.asUser(a,async()=>{
   await q('select update_trading_session($1,$2::jsonb)',[ids.s,JSON.stringify({postAnswers:{y:4},lesson:'too early'})]);
   expect((await q('select post_answers,lesson from public.trading_sessions where id=$1',[ids.s]))[0]).toEqual({post_answers:{},lesson:''});
   await q('select close_trading_session($1,$2::jsonb)',[ids.s,JSON.stringify({})]);
   await q('select update_trading_session($1,$2::jsonb)',[ids.s,JSON.stringify({postAnswers:{y:4},lesson:'No red news trades',executionRating:4,followedPlan:'partially'})]);
   let row=(await q<Record<string,unknown>>('select post_answers,lesson,execution_rating,followed_plan,post_completed_at from public.trading_sessions where id=$1',[ids.s]))[0];
   expect(row).toMatchObject({post_answers:{y:4},lesson:'No red news trades',execution_rating:4,followed_plan:'partially',post_completed_at:null});
   await q('select update_trading_session($1,$2::jsonb)',[ids.s,JSON.stringify({postCompleted:true})]);
   row=(await q<Record<string,unknown>>('select post_completed_at from public.trading_sessions where id=$1',[ids.s]))[0];
   expect(row.post_completed_at).not.toBeNull();
   await expect(q('select update_trading_session($1,$2::jsonb)',[ids.s,JSON.stringify({executionRating:9})])).rejects.toThrow(/check/);
  });
 });
 test('other users cannot read or write answers; guide state is per user',async()=>{
  await h.asUser(b,async()=>{
   await expect(q('select update_trading_session($1,$2::jsonb)',[ids.s,JSON.stringify({postAnswers:{y:1}})])).rejects.toThrow(/not found/);
   expect(await q('select id from public.trading_session_records')).toEqual([]);
   await q(`insert into public.preferences(user_id,guide) values($1,'{"welcomeSeen":true}') on conflict(user_id) do update set guide=excluded.guide`,[b]);
  });
  await h.asUser(a,async()=>{expect(await q('select guide from public.preferences where user_id=$1',[b])).toEqual([]);});
 });
});
