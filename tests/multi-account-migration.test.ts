import {afterAll,beforeAll,describe,expect,test} from 'vitest';
import {createSupabaseHarness} from './supabase-harness';

const MIGRATION='20261203120000_multi_account_trade_ideas.sql';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
const accounts:Record<string,string>={};
type Snapshot={trades:Record<string,unknown>[];balances:Record<string,unknown>[];accounts:Record<string,unknown>[]};
let before:Snapshot;

const snapshot=async():Promise<Snapshot>=>({
 trades:(await h.db.query<Record<string,unknown>>(`select id,user_id,"accountId",sequence,date,"tradeTime",symbol,"riskPercent"::text,"rewardRisk"::text,duration::text,
  "grossPnl"::text,commission::text,pnl::text,notes,feelings,strategy,direction,session,tags,"setupGrade",mindset,version,"evidencePath","additionalEvidencePaths"
  from public.trades order by id`)).rows,
 balances:(await h.db.query<Record<string,unknown>>(`select a.id,(a."initialBalance"+coalesce(sum(t.pnl),0))::text balance,count(t.id)::int trades
  from public.trading_accounts a left join public.trades t on t."accountId"=a.id group by a.id order by a.id`)).rows,
 accounts:(await h.db.query<Record<string,unknown>>(`select id,user_id,name,currency,"initialBalance"::text,"breakEvenBand"::text,"accountType","currentPhase",last_sequence from public.trading_accounts order by id`)).rows,
});

beforeAll(async()=>{
 h=await createSupabaseHarness([a,b]);
 await h.migrate(file=>file<MIGRATION);
 // Seed production-like data through the real write paths before the migration exists.
 for(const [owner,name,size,type] of [[a,'FundedNext 146864','5000','challenge'],[a,'FTMO 2201784','10000','funded'],[a,'Personal','20000','own_capital'],[b,'Other user','50000','demo']] as const){
  await h.asUser(owner,async()=>{
   const rules=type==='challenge'?[{phaseNumber:1,profitTarget:'8',maxLossLimit:'8',dailyLossLimit:'4',drawdownType:'static'}]:type==='funded'?[{phaseNumber:null,profitTarget:'1',maxLossLimit:'10',dailyLossLimit:'5',drawdownType:'trailing'}]:[];
   const result=await h.db.query<{save_trading_account:string}>('select save_trading_account($1::jsonb)',[JSON.stringify({name,currency:'USD',initialBalance:size,breakEvenBand:'15',accountType:type,currentPhase:type==='challenge'?1:null,rules})]);
   accounts[name]=result.rows[0].save_trading_account;
  });
 }
 await h.asUser(a,async()=>{
  let n=0;
  for(const account of ['FundedNext 146864','FTMO 2201784','Personal']){
   for(const pnl of ['125.5','-50','10','0.12345678',null]){
    n++;
    await h.db.query('select save_trade($1::jsonb)',[JSON.stringify({accountId:accounts[account],date:`2026-11-${String(n).padStart(2,'0')}`,tradeTime:'08:12',symbol:'GBPUSD',riskPercent:'0.005',rewardRisk:'2.5',grossPnl:pnl,commission:pnl?'-3.5':'0',notes:`note ${n}`,strategy:'New York Reversal',direction:'short'})]);
   }
  }
 });
 await h.asUser(b,async()=>{await h.db.query('select save_trade($1::jsonb)',[JSON.stringify({accountId:accounts['Other user'],pnl:'42'})]);});
 // Workbook import path (inserts trades directly with only pnl).
 await h.asUser(a,async()=>{
  await h.db.query('select import_workbook($1::jsonb)',[JSON.stringify([{name:'Imported',sourceHash:'h1',sourceSheet:'S1',initialBalance:'6000',breakEvenBand:'25',baselineBreakEven:true,riskMetric:'planned',rows:[{sequence:1,date:'2026-10-01',symbol:'XAUUSD',riskPercent:'0.01',rewardRisk:'2',duration:'30',pnl:'60',sourceRow:5},{sequence:2,date:'2026-10-02',symbol:'XAUUSD',riskPercent:'0.01',rewardRisk:'2',duration:'30',pnl:'-60',sourceRow:6}]}])]);
 });
 before=await snapshot();
 await h.migrate(file=>file>=MIGRATION);
});
afterAll(()=>h.db.close());

describe('migration on existing data',()=>{
 test('every trade, account and balance survives unchanged',async()=>{
  const after=await snapshot();
  expect(before.trades.length).toBe(18);
  expect(after).toEqual(before);
 });
 test('each existing trade becomes one idea with exactly one execution',async()=>{
  const rows=(await h.db.query<{ideas:number;trades:number;max:number;orphans:number;crossOwner:number}>(`select
   (select count(*)::int from public.trade_ideas) ideas,(select count(*)::int from public.trades) trades,
   (select coalesce(max(c),0)::int from (select count(*) c from public.trades group by "ideaId") x) max,
   (select count(*)::int from public.trade_ideas i where not exists(select 1 from public.trades t where t."ideaId"=i.id)) orphans,
   (select count(*)::int from public.trades t join public.trade_ideas i on i.id=t."ideaId" where i.user_id<>t.user_id) "crossOwner"`)).rows[0];
  expect(rows).toEqual({ideas:18,trades:18,max:1,orphans:0,crossOwner:0});
 });
 test('accounts receive stable, distinct colors per user',async()=>{
  const colors=(await h.db.query<{color:string}>('select color from public.account_records where user_id=$1 order by "createdAt",id',[a])).rows.map(r=>r.color); // the migration's own order: accounts can share a millisecond
  expect(colors).toEqual(['#4c8dff','#36b88f','#f5a524','#a78bfa']);
 });
});

describe('ideas and executions after migration',()=>{
 test('legacy save_trade still works and creates its own idea',async()=>{
  await h.asUser(a,async()=>{
   const saved=(await h.db.query<{save_trade:{id:string;ideaId:string;pnl:string}}>('select save_trade($1::jsonb)',[JSON.stringify({accountId:accounts['Personal'],grossPnl:'20',commission:'1'})])).rows[0].save_trade;
   expect(saved.ideaId).toMatch(/^[0-9a-f-]{36}$/);
   expect(saved.pnl).toBe('19.00000000');
  });
 });
 test('save_trade_idea creates one idea with N executions and syncs decision fields',async()=>{
  await h.asUser(a,async()=>{
   const shared={date:'2026-12-03',tradeTime:'08:12',symbol:'GBPUSD',direction:'short',strategy:'New York Reversal',rewardRisk:'2.5'};
   const executions=[{accountId:accounts['FundedNext 146864'],riskPercent:'0.005',grossPnl:'70'},{accountId:accounts['FTMO 2201784'],riskPercent:'0.005',grossPnl:'140'},{accountId:accounts['Personal'],riskPercent:'0.005',grossPnl:'280',notes:'Only here'}];
   const saved=(await h.db.query<{save_trade_idea:{id:string;ideaId:string;version:number}[]}>('select save_trade_idea($1::jsonb,$2::jsonb)',[JSON.stringify(shared),JSON.stringify(executions)])).rows[0].save_trade_idea;
   expect(saved).toHaveLength(3);
   expect(new Set(saved.map(s=>s.ideaId)).size).toBe(1);
   const rows=(await h.db.query<{notes:string;pnl:string}>('select t.notes,t.pnl::text from public.trades t where t."ideaId"=$1 order by t.pnl',[saved[0].ideaId])).rows;
   // Notes belong to the idea: a per-account note is ignored, the shared one applies to all.
   expect(rows).toEqual([{notes:'',pnl:'70.00000000'},{notes:'',pnl:'140.00000000'},{notes:'',pnl:'280.00000000'}]);
   // No orphan ideas from the per-execution inserts.
   expect((await h.db.query<{n:number}>('select count(*)::int n from public.trade_ideas i where not exists(select 1 from public.trades t where t."ideaId"=i.id)')).rows[0].n).toBe(0);
   // Editing the symbol of one execution updates its siblings; money stays per execution.
   const first=(await h.db.query<{id:string;version:number;accountId:string}>('select id,version,"accountId" from public.trades where "ideaId"=$1 order by pnl limit 1',[saved[0].ideaId])).rows[0];
   await h.db.query('select save_trade($1::jsonb,$2)',[JSON.stringify({...shared,accountId:first.accountId,symbol:'EURUSD',grossPnl:'75',riskPercent:'0.005',version:first.version}),first.id]);
   const synced=(await h.db.query<{symbol:string;pnl:string}>('select t.symbol,t.pnl::text from public.trades t where t."ideaId"=$1 order by t.pnl',[saved[0].ideaId])).rows;
   expect(synced).toEqual([{symbol:'EURUSD',pnl:'75.00000000'},{symbol:'EURUSD',pnl:'140.00000000'},{symbol:'EURUSD',pnl:'280.00000000'}]);
  });
 });
 test('an idea cannot hold two executions on the same account',async()=>{
  await h.asUser(a,async()=>{
   const execution={accountId:accounts['Personal'],grossPnl:'1'};
   await expect(h.db.query('select save_trade_idea($1::jsonb,$2::jsonb)',[JSON.stringify({symbol:'X'}),JSON.stringify([execution,execution])])).rejects.toThrow(/trades_one_execution_per_account/);
  });
 });
 test('link merges executions into one idea, unlink splits one back out',async()=>{
  await h.asUser(a,async()=>{
   const ids=(await h.db.query<{id:string}>(`select id from public.trades where user_id=$1 and date='2026-11-01' or (user_id=$1 and date='2026-11-06') order by date`,[a])).rows.map(r=>r.id);
   expect(ids).toHaveLength(2);
   const idea=(await h.db.query<{link_trade_executions:string}>('select link_trade_executions($1::uuid[])',[ids])).rows[0].link_trade_executions;
   expect((await h.db.query('select id from public.trades where "ideaId"=$1',[idea])).rows).toHaveLength(2);
   const ideasBefore=(await h.db.query<{n:number}>('select count(*)::int n from public.trade_ideas')).rows[0].n;
   await h.db.query('select unlink_trade_execution($1)',[ids[1]]);
   expect((await h.db.query('select id from public.trades where "ideaId"=$1',[idea])).rows).toHaveLength(1);
   expect((await h.db.query<{n:number}>('select count(*)::int n from public.trade_ideas')).rows[0].n).toBe(ideasBefore+1);
   // Two executions on the same account can never be linked.
   const sameAccount=(await h.db.query<{id:string}>('select id from public.trades where "accountId"=$1 order by sequence limit 2',[accounts['Personal']])).rows.map(r=>r.id);
   await expect(h.db.query('select link_trade_executions($1::uuid[])',[sameAccount])).rejects.toThrow(/one execution per account/);
  });
 });
 test('deleting the last execution or the account removes the idea',async()=>{
  await h.asUser(a,async()=>{
   const importedId=(await h.db.query<{id:string}>(`select id from public.trading_accounts where name='Imported'`)).rows[0].id;
   const trade=(await h.db.query<{id:string;ideaId:string}>('select id,"ideaId" from public.trades where "accountId"=$1 order by sequence desc limit 1',[importedId])).rows[0];
   await h.db.query('delete from public.trades where id=$1',[trade.id]);
   expect((await h.db.query('select 1 from public.trade_ideas where id=$1',[trade.ideaId])).rows).toHaveLength(0);
   await h.db.query('delete from public.trading_accounts where id=$1',[importedId]);
   expect((await h.db.query<{n:number}>('select count(*)::int n from public.trade_ideas i where not exists(select 1 from public.trades t where t."ideaId"=i.id)')).rows[0].n).toBe(0);
  });
 });
});

describe('row-level security for ideas and groups',()=>{
 test('groups are private and cannot contain another user\'s account',async()=>{
  let group='';
  const aTrade=(await h.db.query<{id:string}>('select id from public.trades where user_id=$1 limit 1',[a])).rows[0].id;
  await h.asUser(a,async()=>{
   group=(await h.db.query<{save_account_group:string}>('select save_account_group($1,$2::uuid[])',['New York Reversal',[accounts['FundedNext 146864'],accounts['FTMO 2201784']]])).rows[0].save_account_group;
   await expect(h.db.query('select save_account_group($1,$2::uuid[])',['Forged',[accounts['Other user']]])).rejects.toThrow(/Account not found/);
   await h.db.query('select save_account_group($1,$2::uuid[],$3)',['NY Reversal',[accounts['Personal']],group]);
   expect((await h.db.query<{account_id:string}>('select account_id from public.account_group_members where group_id=$1',[group])).rows.map(r=>r.account_id)).toEqual([accounts['Personal']]);
  });
  await h.asUser(b,async()=>{
   for(const table of ['account_groups','account_group_members','trade_ideas'])expect((await h.db.query(`select * from public.${table} where user_id=$1`,[a])).rows).toHaveLength(0);
   await expect(h.db.query('select save_account_group($1,$2::uuid[],$3)',['Hijack',[accounts['Other user']],group])).rejects.toThrow(/Group not found/);
   await expect(h.db.query('insert into public.account_group_members(group_id,account_id,user_id) values($1,$2,$3)',[group,accounts['Other user'],b])).rejects.toThrow(/foreign key|row-level/);
   const own=(await h.db.query<{id:string}>('select id from public.trades limit 1')).rows[0].id;
   const foreign=(await h.db.query<{id:string}>('select id from public.trade_ideas where user_id=$1 limit 1',[b])).rows[0].id;
   expect(foreign).toBeTruthy();
   await expect(h.db.query('select link_trade_executions($1::uuid[])',[[own,aTrade]])).rejects.toThrow(/Operation not found/);
   await expect(h.db.query('select unlink_trade_execution($1)',[aTrade])).rejects.toThrow(/Operation not found/);
  });
 });
});
