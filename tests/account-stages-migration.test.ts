import {afterAll,beforeAll,describe,expect,test} from 'vitest';
import {createSupabaseHarness} from './supabase-harness';

const MIGRATION='20261204120000_account_stages_withdrawals.sql';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
const ids:Record<string,string>={};
let before:unknown;
const snapshot=async()=>(await h.db.query(`select t.id,t."accountId",t.pnl::text,t.date,t.version,a."initialBalance"::text,a."accountType",a."currentPhase",
 (select json_agg(r order by r.id) from public.account_rules r where r.account_id=a.id)::text rules
 from public.trades t join public.trading_accounts a on a.id=t."accountId" order by t.id`)).rows;
const rules=(target:string,max='10',daily='5',type='static')=>({profitTarget:target,maxLossLimit:max,dailyLossLimit:daily,drawdownType:type});
const stageRow=(id:string)=>h.db.query<Record<string,unknown>>('select stage,stage_order,started_at,ended_at,starting_balance,profit_target_pct,max_loss_pct,daily_loss_pct,drawdown_type,profit_split_pct from public.account_stage_records where account_id=$1 order by stage_order',[id]).then(r=>r.rows);
const stage=(extra:Record<string,unknown>)=>JSON.stringify({startingBalance:'5000',profitTargetPct:'5',maxLossPct:'10',dailyLossPct:'5',drawdownType:'static',...extra});

beforeAll(async()=>{
 h=await createSupabaseHarness([a,b]);
 await h.migrate(file=>file<MIGRATION);
 await h.asUser(a,async()=>{
  const create=async(name:string,payload:Record<string,unknown>)=>{ids[name]=(await h.db.query<{save_trading_account:string}>('select save_trading_account($1::jsonb)',[JSON.stringify({name,currency:'USD',initialBalance:'5000',breakEvenBand:'15',...payload})])).rows[0].save_trading_account;};
  await create('challenge',{accountType:'challenge',currentPhase:2,rules:[{phaseNumber:1,...rules('8')},{phaseNumber:2,...rules('5','8','4')}]});
  await create('funded',{accountType:'funded',currentPhase:null,initialBalance:'10000',rules:[{phaseNumber:null,...rules('1','10','5','trailing')}]});
  await create('own',{accountType:'own_capital',currentPhase:null,rules:[]});
  for(const [name,date,pnl] of [['challenge','2026-11-10','120'],['challenge','2026-11-12','-40'],['funded','2026-10-01','300'],['own','2026-11-01','10']] as const)
   await h.db.query('select save_trade($1::jsonb)',[JSON.stringify({accountId:ids[name],date,tradeTime:'09:00',grossPnl:pnl})]);
 });
 // A legacy account with no type at all.
 ids.legacy=(await h.db.query<{id:string}>(`insert into public.trading_accounts(user_id,name,"initialBalance") values($1,'Legacy',2000) returning id`,[a])).rows[0].id;
 before=await snapshot();
 await h.migrate(file=>file>=MIGRATION);
});
afterAll(()=>h.db.close());

describe('migration',()=>{
 test('trades, accounts and rules are unchanged',async()=>{expect(await snapshot()).toEqual(before);});
 test('challenge and funded accounts get one active stage from their current rules',async()=>{
  expect(await stageRow(ids.challenge)).toEqual([{stage:'phase_2',stage_order:1,started_at:expect.any(String),ended_at:null,starting_balance:'5000.00000000',
   profit_target_pct:'5.00000000',max_loss_pct:'8.00000000',daily_loss_pct:'4.00000000',drawdown_type:'static',profit_split_pct:null}]);
  const funded=await stageRow(ids.funded);
  expect(funded).toMatchObject([{stage:'funded',starting_balance:'10000.00000000',max_loss_pct:'10.00000000',drawdown_type:'trailing'}]);
  // The stage starts no later than the first trade, so no trade falls before it.
  expect(String(funded[0].started_at)).toMatch(/^2026-10-01/);
  expect(await stageRow(ids.own)).toEqual([]);
  expect(await stageRow(ids.legacy)).toEqual([]);
 });
 test('firm templates are readable reference data',async()=>{
  await h.asUser(a,async()=>{
   const rows=(await h.db.query<{id:string}>('select id from public.firm_templates order by sort_order')).rows;
   expect(rows.map(r=>r.id)).toEqual(['fundednext-stellar-2-step','fundednext-stellar-lite-2-step','ftmo-2-step']);
   await expect(h.db.query(`insert into public.firm_templates(id,firm,program,phases,funded) values('x','x','x','[]','{}')`)).rejects.toThrow(/permission denied|row-level/);
  });
 });
});

describe('stage transitions and withdrawals',()=>{
 test('phase 2 → funded → withdrawal → breached, with undo',async()=>{
  await h.asUser(a,async()=>{
   await expect(h.db.query('select transition_account_stage($1,$2::jsonb)',[ids.challenge,stage({stage:'phase_4',startedAt:'2026-11-20 10:00'})])).rejects.toThrow(/one at a time/);
   await expect(h.db.query('select transition_account_stage($1,$2::jsonb)',[ids.challenge,stage({stage:'funded',startedAt:'2020-01-01 00:00'})])).rejects.toThrow(/cannot start before/);
   await expect(h.db.query('select record_withdrawal($1,$2::jsonb)',[ids.challenge,JSON.stringify({withdrawnAt:'2026-11-21 10:00',grossProfitWithdrawn:'100',amountReceived:'80',balanceBefore:'5100'})])).rejects.toThrow(/funded stage/);
   await h.db.query('select transition_account_stage($1,$2::jsonb)',[ids.challenge,stage({stage:'funded',startedAt:'2026-11-20 10:00',profitTargetPct:'',profitSplitPct:'80'})]);
   const stages=await stageRow(ids.challenge);
   expect(stages.map(s=>[s.stage,s.ended_at])).toEqual([['phase_2','2026-11-20 10:00:00'],['funded',null]]);
   expect((await h.db.query('select "accountType","currentPhase" from public.trading_accounts where id=$1',[ids.challenge])).rows[0]).toEqual({accountType:'funded',currentPhase:null});
   // A reset withdrawal goes back to the stage's starting balance; otherwise the profit is subtracted.
   await h.db.query('select record_withdrawal($1,$2::jsonb)',[ids.challenge,JSON.stringify({withdrawnAt:'2026-12-01 12:00',grossProfitWithdrawn:'310',amountReceived:'248',balanceBefore:'5310',resetsBalance:true})]);
   await h.db.query('select record_withdrawal($1,$2::jsonb)',[ids.challenge,JSON.stringify({withdrawnAt:'2026-12-02 12:00',grossProfitWithdrawn:'50',amountReceived:'40',balanceBefore:'5100'})]);
   expect((await h.db.query('select balance_after,date::text from public.withdrawal_records where account_id=$1 order by withdrawn_at',[ids.challenge])).rows).toEqual([{balance_after:'5000.00000000',date:'2026-12-01'},{balance_after:'5050.00000000',date:'2026-12-02'}]);
   await expect(h.db.query('select undo_last_stage($1)',[ids.challenge])).rejects.toThrow(/withdrawals first/);
   await h.db.query('select transition_account_stage($1,$2::jsonb)',[ids.challenge,stage({stage:'breached',startedAt:'2026-12-03 09:00'})]);
   await expect(h.db.query('select transition_account_stage($1,$2::jsonb)',[ids.challenge,stage({stage:'funded',startedAt:'2026-12-04 09:00'})])).rejects.toThrow(/lost account/);
   // Undo the loss: the funded stage is active again and the type is restored.
   await h.db.query('select undo_last_stage($1)',[ids.challenge]);
   expect((await stageRow(ids.challenge)).map(s=>[s.stage,s.ended_at])).toEqual([['phase_2','2026-11-20 10:00:00'],['funded',null]]);
   expect((await h.db.query<{n:number}>('select count(*)::int n from public.trades where "accountId"=$1',[ids.challenge])).rows[0].n).toBe(2);
  });
 });
 test('only one active stage, and rules are validated',async()=>{
  await h.asUser(a,async()=>{
   await expect(h.db.query(`insert into public.account_stages(account_id,user_id,stage,stage_order,started_at,starting_balance,max_loss_pct) values($1,$2,'funded',9,'2026-12-05',1,1)`,[ids.funded,a])).rejects.toThrow(/account_stages_one_active/);
   await expect(h.db.query('select transition_account_stage($1,$2::jsonb)',[ids.funded,stage({stage:'breached',startedAt:'2026-12-05 00:00',dailyLossPct:'20',maxLossPct:'10'})])).rejects.toThrow(/Invalid stage rules/);
   await h.db.query('select update_active_stage($1,$2::jsonb)',[ids.funded,stage({startedAt:'2026-10-01 00:00',startingBalance:'10000',profitTargetPct:'',profitSplitPct:'90',drawdownType:'trailing'})]);
   expect(await stageRow(ids.funded)).toMatchObject([{profit_target_pct:null,profit_split_pct:'90.00000000'}]);
  });
 });
 test('starting stages on an account without them',async()=>{
  await h.asUser(a,async()=>{
   await h.db.query('select start_account_stages($1,$2::jsonb)',[ids.legacy,stage({stage:'phase_1',startedAt:'2026-11-01 00:00',startingBalance:'2000',profitTargetPct:'8'})]);
   expect((await h.db.query('select "accountType","currentPhase" from public.trading_accounts where id=$1',[ids.legacy])).rows[0]).toEqual({accountType:'challenge',currentPhase:1});
   await expect(h.db.query('select start_account_stages($1,$2::jsonb)',[ids.legacy,stage({stage:'phase_1',startedAt:'2026-11-01 00:00'})])).rejects.toThrow(/already exist/);
  });
 });
 test('new accounts start a stage; accounts with history only change identity',async()=>{
  await h.asUser(a,async()=>{
   const id=(await h.db.query<{save_trading_account:string}>('select save_trading_account($1::jsonb)',[JSON.stringify({name:'New',currency:'USD',initialBalance:'25000',breakEvenBand:'15',accountType:'challenge',currentPhase:1,rules:[{phaseNumber:1,...rules('8')},{phaseNumber:2,...rules('5')}]})])).rows[0].save_trading_account;
   expect(await stageRow(id)).toMatchObject([{stage:'phase_1',starting_balance:'25000.00000000',profit_target_pct:'8.00000000'}]);
   // Still on its first stage: a reconfiguration rebuilds it.
   await h.db.query('select save_trading_account($1::jsonb,$2)',[JSON.stringify({name:'New',currency:'USD',initialBalance:'25000',breakEvenBand:'15',accountType:'funded',currentPhase:null,rules:[{phaseNumber:null,...rules('1')}]}),id]);
   expect(await stageRow(id)).toMatchObject([{stage:'funded',stage_order:1}]);
   // With history: type and rules stay, identity and the first starting balance change.
   const payload={name:'Renamed',currency:'USD',initialBalance:'5500',breakEvenBand:'20',accountType:'own_capital',currentPhase:null,rules:[]};
   await h.db.query('select save_trading_account($1::jsonb,$2)',[JSON.stringify(payload),ids.challenge]);
   expect((await h.db.query('select name,"accountType","initialBalance"::text from public.trading_accounts where id=$1',[ids.challenge])).rows[0]).toEqual({name:'Renamed',accountType:'funded',initialBalance:'5500.00000000'});
   expect((await stageRow(ids.challenge))[0].starting_balance).toBe('5500.00000000');
  });
 });
});

describe('row-level security',()=>{
 test('another user cannot see or change stages and withdrawals',async()=>{
  await h.asUser(b,async()=>{
   for(const table of ['account_stages','withdrawals','account_stage_records','withdrawal_records'])expect((await h.db.query(`select * from public.${table}`)).rows).toHaveLength(0);
   for(const [fn,args] of [['transition_account_stage',stage({stage:'breached',startedAt:'2026-12-09 00:00'})],['start_account_stages',stage({stage:'phase_1',startedAt:'2026-12-09 00:00'})],['record_withdrawal',JSON.stringify({withdrawnAt:'2026-12-09 00:00',grossProfitWithdrawn:'1',amountReceived:'1',balanceBefore:'1'})]] as const)
    await expect(h.db.query(`select ${fn}($1,$2::jsonb)`,[ids.funded,args])).rejects.toThrow(/Account not found/);
   await expect(h.db.query('select undo_last_stage($1)',[ids.challenge])).rejects.toThrow(/Account not found/);
   expect((await h.db.query('select update_active_stage($1,$2::jsonb)',[ids.funded,stage({startedAt:'2026-12-09 00:00'})]).catch(e=>e)).message).toMatch(/Active stage not found/);
  });
 });
});
