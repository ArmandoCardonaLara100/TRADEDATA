import {afterAll,beforeAll,describe,expect,test} from 'vitest';
import {createSupabaseHarness} from './supabase-harness';
import {mapRow} from '@/lib/import/map-rows';
import {instrumentForSymbol} from '@/lib/instruments';

const MIGRATION='20261214120000_journal_imports.sql';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
const ids:Record<string,string>={};
const headers=['Date','Pair','Side','Entry','SL','Lots','P&L','Notes'];
const mapping={Date:'openTime',Pair:'instrument',Side:'direction',Entry:'entry',SL:'stop',Lots:'size','P&L':'netPnl',Notes:'notes'} as const;
const resolveSymbol=(raw:string)=>{const i=instrumentForSymbol(raw);return i?{instrumentId:i.id,symbol:i.symbol}:null;};

beforeAll(async()=>{
 h=await createSupabaseHarness([a,b]);
 await h.migrate(file=>file<=MIGRATION);
 await h.asUser(a,async()=>{
  ids.account=(await h.db.query<{save_trading_account:string}>('select save_trading_account($1::jsonb)',[JSON.stringify({name:'FundedNext',currency:'USD',initialBalance:'5000',breakEvenBand:'5',accountType:'demo',currentPhase:null,rules:[]})])).rows[0].save_trading_account;
  // A trade that was already in the journal.
  ids.before=(await h.db.query<{save_trade_idea:{id:string}[]}>('select save_trade_idea($1::jsonb,$2::jsonb)',[JSON.stringify({date:'2026-11-20',tradeTime:'08:00:00',symbol:'EURUSD',direction:'long',notes:'Mine'}),JSON.stringify([{accountId:ids.account,grossPnl:'20',commission:'0'}])])).rows[0].save_trade_idea[0].id;
  ids.job=(await h.db.query<{id:string}>("insert into public.import_jobs(source,file_name,status) values('csv','journal.csv','ready') returning id")).rows[0].id;
  const account={id:ids.account,name:'FundedNext',initialBalance:'5000',defaultRiskPercent:'0.01',currency:'USD'};
  const cells=[['2026-11-24 09:31','GOLD','Long','2634.10','2631.90','0.50','76','Sweep of Asia low'],['2026-12-03 08:05','US100','Long','21480','','1','52.5',''],['2026-12-04 09:31','XAUUSD','Short','2650','2652','0.5','-109','CPI'],['','FOO','?','','','','','']];
  for(const [i,c] of cells.entries()){
   const m=mapRow(headers,c,{mapping,accountId:ids.account,accounts:[account],fromZone:'UTC',toZone:'UTC',dateOrder:'auto',resolveSymbol});
   await h.db.query('insert into public.import_rows(job_id,row_index,raw,mapped,issues,status) values($1,$2,$3,$4,$5,$6)',[ids.job,i,JSON.stringify({c}),JSON.stringify(m.mapped),JSON.stringify(m.issues),m.status]);
  }
 });
},120_000);
afterAll(async()=>{await h?.db.close();});

describe('journal import migration',()=>{
 test('another user cannot import or see someone else’s import',async()=>{
  await h.asUser(b,async()=>{
   await expect(h.db.query('select public.commit_import_batch($1,10)',[ids.job])).rejects.toThrow(/Import not found/);
   expect((await h.db.query('select * from public.import_rows where job_id=$1',[ids.job])).rows).toEqual([]);
  });
 });
 test('ready rows become trades through the journal’s own save path; rows with problems stay out',async()=>{
  await h.asUser(a,async()=>{
   const first=(await h.db.query<{commit_import_batch:{imported:number;remaining:number}}>('select public.commit_import_batch($1,2)',[ids.job])).rows[0].commit_import_batch;
   expect(first).toEqual({imported:2,remaining:1});
   const second=(await h.db.query<{commit_import_batch:{imported:number;remaining:number}}>('select public.commit_import_batch($1,2)',[ids.job])).rows[0].commit_import_batch;
   expect(second).toEqual({imported:1,remaining:0});
   const job=(await h.db.query<{status:string;undo_days:number}>("select status,round(extract(epoch from undo_until-imported_at)/86400)::int undo_days from public.import_jobs where id=$1",[ids.job])).rows[0];
   expect(job).toEqual({status:'imported',undo_days:7});
   const trades=(await h.db.query<Record<string,unknown>>(`select t.symbol,t."instrumentId",t.direction,t.date::text,t."tradeTime"::text,t.pnl::text,t."riskPercent"::text,t.notes,t."stopPrice"::text,t.lots::text,t."ideaId" is not null has_idea
    from public.trades t join public.import_rows r on r.trade_id=t.id where r.job_id=$1 order by r.row_index`,[ids.job])).rows;
   expect(trades).toEqual([
    {symbol:'XAUUSD',instrumentId:'xauusd',direction:'long',date:'2026-11-24',tradeTime:'09:31:00',pnl:'76.00000000',riskPercent:'0.02200000',notes:'Sweep of Asia low',stopPrice:'2631.9000000000',lots:'0.500000',has_idea:true},
    {symbol:'US100',instrumentId:'us100',direction:'long',date:'2026-12-03',tradeTime:'08:05:00',pnl:'52.50000000',riskPercent:null,notes:'',stopPrice:null,lots:'1.000000',has_idea:true},
    {symbol:'XAUUSD',instrumentId:'xauusd',direction:'short',date:'2026-12-04',tradeTime:'09:31:00',pnl:'-109.00000000',riskPercent:'0.02000000',notes:'CPI',stopPrice:'2652.0000000000',lots:'0.500000',has_idea:true},
   ]);
   expect((await h.db.query<{n:number}>("select count(*)::int n from public.import_rows where job_id=$1 and trade_id is null",[ids.job])).rows[0].n).toBe(1);
  });
 });
 test('undo removes exactly the imported trades; a trade edited after the import is kept; older trades are untouched',async()=>{
  await h.asUser(a,async()=>{
   const edited=(await h.db.query<{trade_id:string}>('select trade_id from public.import_rows where job_id=$1 and row_index=2',[ids.job])).rows[0].trade_id;
   await h.db.query("update public.trades set notes='I reviewed this one',version=version+1 where id=$1",[edited]);
   const r=(await h.db.query<{undo_import_batch:{removed:number;kept:number;remaining:number}}>('select public.undo_import_batch($1,300)',[ids.job])).rows[0].undo_import_batch;
   expect(r).toEqual({removed:2,kept:1,remaining:0});
   expect((await h.db.query('select notes from public.trades where id=$1',[edited])).rows).toEqual([{notes:'I reviewed this one'}]);
   expect((await h.db.query('select notes,pnl::text from public.trades where id=$1',[ids.before])).rows).toEqual([{notes:'Mine',pnl:'20.00000000'}]);
   expect((await h.db.query<{n:number}>('select count(*)::int n from public.trades')).rows[0].n).toBe(2);
   expect((await h.db.query<{status:string;kept:string}>("select status,stats->>'keptAfterEdit' kept from public.import_jobs where id=$1",[ids.job])).rows[0]).toEqual({status:'undone',kept:'1'});
   await expect(h.db.query('select public.undo_import_batch($1,300)',[ids.job])).rejects.toThrow(/cannot be undone/);
  });
 });
 test('undo is refused after 7 days',async()=>{
  await h.asUser(a,async()=>{
   const job=(await h.db.query<{id:string}>("insert into public.import_jobs(source,file_name,status) values('csv','old.csv','imported') returning id")).rows[0].id;
   await h.db.query("update public.import_jobs set imported_at=now()-interval '8 days',undo_until=now()-interval '1 day' where id=$1",[job]);
   await expect(h.db.query('select public.undo_import_batch($1,300)',[job])).rejects.toThrow(/7 days/);
  });
 });
 test('symbol aliases and remembered mappings are private',async()=>{
  await h.asUser(a,async()=>{await h.db.query("insert into public.user_symbol_aliases(alias,instrument_id) values('GOLD','xauusd')");});
  await h.asUser(b,async()=>{expect((await h.db.query('select * from public.user_symbol_aliases')).rows).toEqual([]);
   await expect(h.db.query("insert into public.user_symbol_aliases(user_id,alias,instrument_id) values($1,'X','xauusd')",[a])).rejects.toThrow();});
 });
 test('existing analytics events are still accepted, and the import events too',async()=>{
  await h.asUser(a,async()=>{
   await h.db.query("select public.record_analytics_event('trading_journal','strategy_saved','{}'::jsonb)");
   await h.db.query("select public.record_analytics_event('trading_journal','import_completed','{}'::jsonb)");
  });
  expect((await h.db.query<{n:number}>("select count(*)::int n from public.analytics_events where event_name in ('strategy_saved','import_completed')")).rows[0].n).toBe(2);
 });
});
