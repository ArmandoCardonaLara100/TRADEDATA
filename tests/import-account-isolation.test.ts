/**
 * December 13 import round 2: one destination account for the whole import, duplicates checked only in
 * that account, optional preference writes that never block, and one review state for the footer and
 * the tables. Fixtures: tests/fixtures/import/dec12 (rebuilt scenarios, see their README).
 */
import {readFileSync} from 'node:fs';
import {afterAll,beforeAll,describe,expect,test,vi} from 'vitest';
vi.mock('server-only',()=>({}));
vi.mock('@/lib/supabase/server',()=>({supabaseServer:async()=>{throw new Error('not used');}}));
import {bestEffort,hasIssue,reviewLists,rowMarkers,sameImportTarget} from '@/lib/server/repository';
import {resolveImportTarget} from '@/lib/import/target';
import {markDuplicates,savedKeys,type SavedTrade} from '@/lib/import/duplicates';
import {readCsv} from '@/lib/import/csv';
import {readXlsx,combineSheets} from '@/lib/import/xlsx';
import {suggestMapping,type Mapping} from '@/lib/import/fields';
import {mapRow,type MappedRow,type RowFix} from '@/lib/import/map-rows';
import {numberFormatsFor,dateFormatFor,suggestFromFile} from '@/lib/import/review';
import {symbolCandidates} from '@/lib/import/metatrader';
import {instrumentForSymbol} from '@/lib/instruments';
import {createSupabaseHarness} from './supabase-harness';

const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',C='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const accounts=[{id:A},{id:B},{id:C}];
const resolveSymbol=(raw:string)=>{for(const c of symbolCandidates(raw)){const i=instrumentForSymbol(c);if(i)return {instrumentId:i.id,symbol:i.symbol};}return null;};
const fixture=(name:string)=>new Uint8Array(readFileSync(`tests/fixtures/import/dec12/${name}`));
type Table={headers:string[];rows:string[][]};
const csv=(name:string):Table=>readCsv(fixture(name));
const xlsx=(name:string):Table=>{const t=combineSheets(readXlsx(fixture(name)));return {headers:t.headers,rows:t.rows};};
/** Rows of a file mapped into one account, as the server's review does (before duplicates). */
function mapped(t:Table,accountId:string,fixes:Record<number,RowFix>={}){
 const mapping:Mapping=Object.fromEntries(suggestMapping(t.headers,t.rows).map(c=>[c.header,c.target]));
 const numbers=numberFormatsFor(t.headers,t.rows,mapping,{},new Set());
 const date=dateFormatFor(t.headers,t.rows,mapping,'auto',{language:'es'});
 const account={id:accountId,name:accountId===A?'1.1':accountId===B?'1.2':'6',initialBalance:'10000',defaultRiskPercent:'0.01',currency:'USD'};
 const rows=t.rows.map((cells,i)=>mapRow(t.headers,cells,{mapping,accountId,accounts:[account],fromZone:'UTC',toZone:'UTC',dateOrder:date.order??'dmy',
  numberFormats:Object.fromEntries(numbers.filter(n=>n.format).map(n=>[n.header,n.format!])),resolveSymbol,rowKey:String(i)},fixes[i]??{}));
 suggestFromFile(rows);
 return rows;
}
const saved=(accountId:string,accountName:string,rows:MappedRow[]):SavedTrade[]=>rows.filter(m=>m.status==='ready').map(m=>({accountId,accountName,symbol:String(m.mapped.shared!.symbol),
 date:m.mapped.preview.date,time:m.mapped.preview.time,lots:(m.mapped.executions![0].lots as string)??null,pnl:m.mapped.preview.pnl}));

describe('one destination account for the whole import',()=>{
 test('priority: created in this import › picked in “Importar en” › one account in the top bar › last used',()=>{
  expect(resolveImportTarget({created:A,picked:B,topBar:[C],lastUsed:C,accounts})).toEqual({id:A,source:'created'});
  expect(resolveImportTarget({picked:B,topBar:[C],lastUsed:A,accounts})).toEqual({id:B,source:'picked'});
  expect(resolveImportTarget({topBar:[C],lastUsed:A,accounts})).toEqual({id:C,source:'top_bar'});
  expect(resolveImportTarget({topBar:[A,B],lastUsed:C,accounts})).toEqual({id:C,source:'last_used'});
  expect(resolveImportTarget({topBar:[],lastUsed:null,accounts})).toBeNull();
 });
 test('the reported case: 1.1 just created (and in the top bar) wins over the previous import’s account 6',()=>{
  expect(resolveImportTarget({topBar:[A],lastUsed:C,accounts})?.id).toBe(A);
  expect(resolveImportTarget({created:A,topBar:[C],lastUsed:C,accounts})?.id).toBe(A);
 });
 test('an id that isn’t one of the trader’s accounts is never used',()=>{
  const stranger='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  expect(resolveImportTarget({created:stranger,picked:stranger,topBar:[stranger],lastUsed:B,accounts})).toEqual({id:B,source:'last_used'});
 });
 test('every mapped row carries the destination account, and the commit only proceeds into the reviewed account',()=>{
  const rows=mapped(xlsx('1-excel-dd-mm-stop.xlsx'),A);
  expect(rows.every(m=>m.mapped.preview.accountId===A&&m.mapped.executions?.[0].accountId===A)).toBe(true);
  expect(sameImportTarget({account_id:A,stats:{config:{accountId:A}}})).toBe(true);
  expect(sameImportTarget({account_id:C,stats:{config:{accountId:A}}})).toBe(false);
  expect(sameImportTarget({account_id:A,stats:{}})).toBe(false);
 });
});

describe('duplicates only in the destination account',()=>{
 const file1=xlsx('1-excel-dd-mm-stop.xlsx');
 test('a trade in account 6 is not a duplicate when importing into 1.1; the same trade in 1.1 is, with what it matches',()=>{
  const in6=saved(C,'6',mapped(file1,C));
  // The server loads only the destination account's trades: for 1.1 that is none of account 6's.
  const into11=mapped(file1,A);expect(markDuplicates(into11.map((mapped,rowIndex)=>({rowIndex,mapped})),savedKeys(in6.filter(t=>t.accountId===A)))).toBe(0);
  expect(into11.map(m=>m.status)).toEqual(['ready','ready','ready','ready']);
  const in11=saved(A,'1.1',mapped(file1,A)),again=mapped(file1,A);
  markDuplicates(again.map((mapped,rowIndex)=>({rowIndex,mapped})),savedKeys(in11));
  expect(again.map(m=>m.status)).toEqual(['duplicate','duplicate','duplicate','duplicate']);
  expect((again[0].mapped as {duplicateOf?:unknown}).duplicateOf).toEqual({accountId:A,accountName:'1.1',date:'2026-11-03',time:'09:30',symbol:'XAUUSD',pnl:500});
 });
 test('changing the destination checks again against the new account only',()=>{
  const in11=saved(A,'1.1',mapped(file1,A));
  const into12=mapped(file1,B);markDuplicates(into12.map((mapped,rowIndex)=>({rowIndex,mapped})),savedKeys(in11.filter(t=>t.accountId===B)));
  expect(into12.every(m=>m.status==='ready'&&!(m.mapped as {duplicateOf?:unknown}).duplicateOf)).toBe(true);
 });
 test('“Importar de todos modos” is explicit, keeps the match visible, and never passes an invalid row',()=>{
  const in11=saved(A,'1.1',mapped(file1,A)),again=mapped(file1,A);
  const approved=markDuplicates(again.map((mapped,rowIndex)=>({rowIndex,mapped,keep:rowIndex===0?'duplicate':''})),savedKeys(in11));
  expect(approved).toBe(1);expect(again[0]).toMatchObject({status:'ready'});expect(again[0].issues).toContain('duplicate_approved');
  expect((again[0].mapped as {duplicateOf?:{accountName:string}}).duplicateOf?.accountName).toBe('1.1');
  expect(again.slice(1).map(m=>m.status)).toEqual(['duplicate','duplicate','duplicate']);
  // A row with a problem stays out even if "duplicate" is kept.
  const broken=mapped(csv('5-broken-rows.csv'),A);markDuplicates(broken.map((mapped,rowIndex)=>({rowIndex,mapped,keep:'duplicate'})),[]);
  expect(broken.slice(1).every(m=>m.status==='needs_fix')).toBe(true);
 });
 test('two identical rows in one file: the second is the duplicate, pointing at the first',()=>{
  const t=xlsx('1-excel-dd-mm-stop.xlsx'),twice={headers:t.headers,rows:[t.rows[0],t.rows[0]]},rows=mapped(twice,A);
  markDuplicates(rows.map((mapped,rowIndex)=>({rowIndex,mapped})),[]);
  expect(rows.map(m=>m.status)).toEqual(['ready','duplicate']);expect((rows[1].mapped as {duplicateOf?:unknown}).duplicateOf).toEqual({row:2});
 });
});

describe('one review state for the footer and the tables (File 5)',()=>{
 const state=(fixes:Record<number,RowFix>={})=>{
  const rows=mapped(csv('5-broken-rows.csv'),A,fixes).map((m,row_index)=>({row_index,status:m.status,issues:[...m.issues,...rowMarkers(m,m.status)],mapped:m.mapped,raw:{c:[]}}));
  const rowFix=rows.filter(r=>r.issues.includes('row_problem')).length;
  return {rowFix,ready:rows.filter(r=>r.status==='ready').length,lists:reviewLists(rows)};
 };
 test('six rows to fix → six rows in the table, each with its suggestion; never an empty table',()=>{
  const s=state();
  expect(s.rowFix).toBe(6);expect(s.ready).toBe(1);
  expect(s.lists.total).toBe(s.rowFix);expect(s.lists.rows).toHaveLength(6);
  expect(s.lists.rows.map(r=>r.line)).toEqual([3,4,5,6,7,8]);
  expect(s.lists.rows.map(r=>r.problems[0].issue)).toEqual(['bad_date','missing_instrument','bad_size','stop_wrong_side','pnl_mismatch','bad_number']);
  expect(s.lists.rows.slice(1).every(r=>r.problems[0].suggestion)).toBe(true);
 });
 test('accepting a suggestion moves the row out of the table and the count together',()=>{
  const s=state({3:{size:'0.5'}});
  expect(s.rowFix).toBe(5);expect(s.lists.total).toBe(5);expect(s.lists.rows.map(r=>r.line)).not.toContain(5);expect(s.ready).toBe(2);
 });
});

describe('optional writes never block, required ones are never skipped',()=>{
 test('a failed preference save (error or exception) is reported and the review goes on',async()=>{
  const warnings:string[]=[];
  expect(await bestEffort(warnings,'mapping',async()=>({error:{code:'42703',message:'column does not exist'}}))).toBeNull();
  expect(await bestEffort(warnings,'aliases',async()=>{throw new Error('network');})).toBeNull();
  expect(warnings).toEqual(['mapping','aliases']);
  const ok=await bestEffort(warnings,'remembered',async()=>({error:null,data:[{options:{dateOrder:'dmy'}}]}));
  expect(ok?.data).toEqual([{options:{dateOrder:'dmy'}}]);expect(warnings).toHaveLength(2);
 });
 test('lists filter on markers with JSON (PostgREST jsonb “contains”), never an array literal',()=>{
  const calls:unknown[][]=[];const q={filter(...args:unknown[]){calls.push(args);return q;}};
  hasIssue(q as never,'row_problem');hasIssue(q as never,'auto_fixed');
  expect(calls).toEqual([['issues','cs','["row_problem"]'],['issues','cs','["auto_fixed"]']]);
 });
});

describe('database: identical trades in two accounts, imports land only where chosen',()=>{
 const user='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
 let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
 beforeAll(async()=>{h=await createSupabaseHarness([user]);await h.migrate(()=>true);},120_000);
 afterAll(async()=>{await h?.db.close();});
 const account=async(name:string)=>(await h.db.query<{save_trading_account:string}>('select save_trading_account($1::jsonb)',[JSON.stringify({name,currency:'USD',initialBalance:'10000',breakEvenBand:'15',accountType:'own_capital',currentPhase:null,rules:[]})])).rows[0].save_trading_account;
 const importInto=async(accountId:string,name:string,t:Table)=>{
  const job=(await h.db.query<{id:string}>("insert into public.import_jobs(source,file_name,status,account_id,stats) values('excel',$1,'ready',$2,$3::jsonb) returning id",[name,accountId,JSON.stringify({config:{accountId}})])).rows[0].id;
  const rows=mapped(t,accountId);
  for(const [i,m] of rows.entries())await h.db.query('insert into public.import_rows(job_id,row_index,raw,mapped,issues,status) values($1,$2,$3,$4,$5,$6)',[job,i,JSON.stringify({c:t.rows[i]}),JSON.stringify(m.mapped),JSON.stringify(m.issues),m.status]);
  return job;
 };
 test('the marker filter works on the real column type, and the array-literal form is what failed in production',async()=>{
  await h.asUser(user,async()=>{
   const job=(await h.db.query<{id:string}>("insert into public.import_jobs(source,file_name,status) values('csv','x.csv','ready') returning id")).rows[0].id;
   await h.db.query("insert into public.import_rows(job_id,row_index,raw,issues,status) values($1,0,'{\"c\":[]}','[\"bad_date\",\"row_problem\"]','needs_fix'),($1,1,'{\"c\":[]}','[]','ready')",[job]);
   expect((await h.db.query<{n:number}>("select count(*)::int n from public.import_rows where job_id=$1 and issues @> $2::jsonb",[job,'["row_problem"]'])).rows[0].n).toBe(1);
   await expect(h.db.query("select count(*) from public.import_rows where job_id=$1 and issues @> $2::jsonb",[job,'{row_problem}'])).rejects.toThrow(/json/i);
  });
 });
 test('File 1 into 1.1 and again into 1.2: every trade in its own account; a retried commit adds nothing',async()=>{
  await h.asUser(user,async()=>{
   const a11=await account('1.1'),a12=await account('1.2');
   const t=xlsx('1-excel-dd-mm-stop.xlsx');
   const j1=await importInto(a11,'file1-a',t);
   expect((await h.db.query<{commit_import_batch:{imported:number}}>('select public.commit_import_batch($1,50)',[j1])).rows[0].commit_import_batch.imported).toBe(4);
   // Same trades into another account: none of 1.1's trades count as duplicates there.
   const into12=mapped(t,a12);markDuplicates(into12.map((m,rowIndex)=>({rowIndex,mapped:m})),savedKeys([]));expect(into12.every(m=>m.status==='ready')).toBe(true);
   const j2=await importInto(a12,'file1-b',t);
   expect((await h.db.query<{commit_import_batch:{imported:number}}>('select public.commit_import_batch($1,50)',[j2])).rows[0].commit_import_batch.imported).toBe(4);
   // A retry after the job finished is refused by the database itself: nothing is added twice.
   await expect(h.db.query('select public.commit_import_batch($1,50)',[j2])).rejects.toThrow(/cannot be imported/);
   const byAccount=(await h.db.query<{account:string;n:number;pnl:string}>('select "accountId" account,count(*)::int n,sum(pnl)::text pnl from public.trades group by 1 order by 1')).rows;
   expect(byAccount.map(r=>[r.account,r.n,Number(r.pnl)]).sort()).toEqual([[a11,4,1350],[a12,4,1350]].sort());
   // Every saved trade is in the account its import job was reviewed for.
   const mismatched=(await h.db.query<{n:number}>('select count(*)::int n from public.import_rows r join public.import_jobs j on j.id=r.job_id join public.trades t on t.id=r.trade_id where t."accountId"<>j.account_id')).rows[0].n;
   expect(mismatched).toBe(0);
  });
 });
});
