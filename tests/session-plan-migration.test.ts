import {afterAll,beforeAll,describe,expect,test} from 'vitest';
import {createSupabaseHarness} from './supabase-harness';

const MIGRATION='20261216120000_session_plan_blocks.sql';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
const ids:Record<string,string>={};
let sessionsBefore:unknown[],templatesBefore:unknown[],plansBefore:unknown[];
const start=(data:Record<string,unknown>)=>h.db.query<{start_trading_session:string}>('select start_trading_session($1::jsonb)',[JSON.stringify({localDate:'2026-12-09',rules:{maxTrades:{enabled:true,value:2}},accounts:[{accountId:ids.account}],...data})]).then(r=>r.rows[0].start_trading_session);
const SESSION_COLUMNS='id,user_id,started_at,ended_at,local_date,markets,rest,focus,emotional,intention,rules,notes,shared,followed_plan,went_well,to_improve,scenarios,template,pre_answers,post_answers,lesson,execution_rating,post_completed_at';

beforeAll(async()=>{
 h=await createSupabaseHarness([a,b]);
 await h.migrate(file=>file<MIGRATION);
 await h.asUser(a,async()=>{
  ids.account=(await h.db.query<{save_trading_account:string}>('select save_trading_account($1::jsonb)',[JSON.stringify({name:'One',currency:'USD',initialBalance:'5000',breakEvenBand:'15',accountType:'demo',currentPhase:null,rules:[]})])).rows[0].save_trading_account;
  // A customised format and the saved plan, before the plan became editable.
  ids.template=(await h.db.query<{id:string}>("insert into public.session_templates(user_id,name,pre_blocks,post_blocks,is_default) values($1,'Mine',$2::jsonb,'[]'::jsonb,true) returning id",[a,JSON.stringify([{id:'q1',kind:'field',type:'long_text',label:'Bias'}])])).rows[0].id;
  await h.db.query("insert into public.trading_plans(user_id,rules,intention) values($1,$2::jsonb,'Patience')",[a,JSON.stringify({maxTrades:{enabled:true,value:3}})]);
  // A completed session and an open one, with their answers.
  ids.closed=await start({localDate:'2026-12-08',intention:'Old intention',preAnswers:{q1:'Bullish'},template:{id:ids.template,name:'Mine',pre:[],post:[]}});
  await h.db.query('select close_trading_session($1,$2::jsonb)',[ids.closed,JSON.stringify({followedPlan:'yes',wentWell:'Patience',toImprove:''})]);
 });
 sessionsBefore=(await h.db.query(`select ${SESSION_COLUMNS} from public.trading_sessions order by id`)).rows;
 templatesBefore=(await h.db.query('select id,name,pre_blocks,post_blocks,is_default,used_count,updated_at from public.session_templates order by id')).rows;
 plansBefore=(await h.db.query('select * from public.trading_plans')).rows;
 await h.migrate(file=>file===MIGRATION);
},120_000);
afterAll(async()=>{await h?.db.close();});

describe('session plan migration',()=>{
 test('existing sessions, formats and saved plans are unchanged',async()=>{
  expect((await h.db.query(`select ${SESSION_COLUMNS} from public.trading_sessions order by id`)).rows).toEqual(sessionsBefore);
  expect((await h.db.query('select id,name,pre_blocks,post_blocks,is_default,used_count,updated_at from public.session_templates order by id')).rows).toEqual(templatesBefore);
  expect((await h.db.query('select * from public.trading_plans')).rows).toEqual(plansBefore);
 });
 test('formats start without plan blocks (the app shows the default plan) and old sessions without plan answers',async()=>{
  expect((await h.db.query('select plan_blocks from public.session_templates')).rows).toEqual([{plan_blocks:null}]);
  expect((await h.db.query('select plan_answers from public.trading_sessions where id=$1',[ids.closed])).rows).toEqual([{plan_answers:{}}]);
 });
 test('a new session keeps today’s plan answers; the record view shows them to the owner only',async()=>{
  const planAnswers={'plan-rules':[{text:'Max 2 trades',rule:{key:'maxTrades',value:2},on:true},{text:'No revenge',rule:null,on:false}],'plan-intention':'Execute the plan'};
  await h.asUser(a,async()=>{
   ids.open=await start({planAnswers,template:{id:ids.template,name:'Mine',pre:[],plan:[{id:'plan-rules',kind:'field',type:'checklist',label:'Rules',options:['Max 2 trades','No revenge']}],post:[]}});
   expect((await h.db.query('select plan_answers from public.trading_session_records where id=$1',[ids.open])).rows).toEqual([{plan_answers:planAnswers}]);
  });
  await h.asUser(b,async()=>{expect((await h.db.query('select plan_answers from public.trading_session_records where id=$1',[ids.open])).rows).toEqual([]);});
 });
 test('editing a session never rewrites its plan answers',async()=>{
  await h.asUser(a,async()=>{
   await h.db.query('select update_trading_session($1,$2::jsonb)',[ids.open,JSON.stringify({notes:'edited',planAnswers:{'plan-intention':'changed'}})]);
   const row=(await h.db.query<{plan_answers:Record<string,unknown>;notes:string}>('select plan_answers,notes from public.trading_sessions where id=$1',[ids.open])).rows[0];
   expect(row.notes).toBe('edited');expect(row.plan_answers['plan-intention']).toBe('Execute the plan');
  });
 });
 test('saving plan blocks touches only that format; bounds are enforced',async()=>{
  await h.asUser(a,async()=>{
   await h.db.query("update public.session_templates set plan_blocks='[]'::jsonb where id=$1",[ids.template]);
   await expect(h.db.query("update public.session_templates set plan_blocks='{}'::jsonb where id=$1",[ids.template])).rejects.toThrow();
  });
  await h.asUser(b,async()=>{
   const r=await h.db.query("update public.session_templates set plan_blocks='[]'::jsonb where id=$1 returning id",[ids.template]);
   expect(r.rows).toEqual([]);
  });
 });
});
