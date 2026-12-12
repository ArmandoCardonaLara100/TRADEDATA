/**
 * Dec 9 import reliability: every fixture in tests/fixtures/import goes through the same steps as
 * the server (read → match columns → formats → map each row → duplicates → field cards), and every
 * row must come out exactly as documented. Rows that still have a problem never reach the journal.
 */
import {readFileSync} from 'node:fs';
import {afterAll,beforeAll,describe,expect,test} from 'vitest';
import {readCsv} from '@/lib/import/csv';
import {readXlsx,combineSheets} from '@/lib/import/xlsx';
import {readNotion} from '@/lib/import/notion';
import {suggestMapping,REQUIRED,type Mapping,type DateOrder} from '@/lib/import/fields';
import {mapRow,duplicateKey,isDuplicate,BLOCKING,type MappedRow} from '@/lib/import/map-rows';
import {detectNumberFormat,readNumber,readDirection,readOutcome,signResult,evidence,detectDateFormat,type NumberFormat} from '@/lib/import/normalize';
import {dateFormatFor,numberFormatsFor,describeFields,reportCsv,rowState,fileRow} from '@/lib/import/review';
import {buildTemplate,TEMPLATE_COLUMNS} from '@/lib/import/template';
import {symbolCandidates} from '@/lib/import/metatrader';
import {instrumentForSymbol} from '@/lib/instruments';
import {parseDateTime} from '@/lib/import/fields';
import {createSupabaseHarness} from './supabase-harness';

const ACCOUNT={id:'11111111-1111-4111-8111-111111111111',name:'Demo',initialBalance:'10000',defaultRiskPercent:'0.01',currency:'USD'};
const resolveSymbol=(raw:string)=>{for(const c of symbolCandidates(raw)){const i=instrumentForSymbol(c);if(i)return {instrumentId:i.id,symbol:i.symbol};}return null;};
const fixture=(name:string)=>new Uint8Array(readFileSync(`tests/fixtures/import/${name}`));
type Table={headers:string[];rows:string[][];typed:string[]};
const csv=(name:string):Table=>({...readCsv(fixture(name)),typed:[]});
const xlsx=(bytes:Uint8Array):Table=>{const t=combineSheets(readXlsx(bytes));return {headers:t.headers,rows:t.rows,typed:t.headers.filter((_,i)=>t.typed[i])};};

/** The review the server runs (repository.reviewImportJob), without the database. */
function review(t:Table,choices:{dateOrder?:DateOrder;numberFormats?:Record<string,NumberFormat>;directionMap?:Record<string,'long'|'short'>}={}){
 const columns=suggestMapping(t.headers,t.rows),mapping:Mapping=Object.fromEntries(columns.map(c=>[c.header,c.target]));
 const date=dateFormatFor(t.headers,t.rows,mapping,choices.dateOrder??'auto');
 const numbers=numberFormatsFor(t.headers,t.rows,mapping,choices.numberFormats??{},new Set(t.typed));
 const numberFormats=Object.fromEntries(numbers.filter(n=>n.format).map(n=>[n.header,n.format!]));
 const directionMap=choices.directionMap??{};
 const seen:NonNullable<ReturnType<typeof duplicateKey>>[]=[],results:MappedRow[]=[];
 const rows=t.rows.map(cells=>{const m=mapRow(t.headers,cells,{mapping,accountId:ACCOUNT.id,accounts:[ACCOUNT],fromZone:'UTC',toZone:'UTC',dateOrder:date.order??'auto',numberFormats,directionMap,resolveSymbol});results.push(m);
  if(m.status==='ready'){const e=m.mapped.executions![0],k=duplicateKey({accountId:String(e.accountId),symbol:String(m.mapped.shared!.symbol),date:m.mapped.preview.date,time:m.mapped.preview.time,size:(e.lots as string|null)??null});if(k&&seen.some(x=>isDuplicate(k,x))){m.status='duplicate';m.issues.push('duplicate');}else if(k)seen.push(k);}
  return m;});
 const fields=describeFields({headers:t.headers,rows:t.rows.map((cells,index)=>({index,cells})),mapping,date,numbers,directionMap,results});
 return {columns,mapping,date,numbers,rows,fields};
}
/** What each row became: its state, problems (with the file's value) and the values that would be saved. */
const outcome=(m:MappedRow)=>({state:rowState(m.status,m.issues),problems:m.mapped.problems.filter(p=>p.issue!=='no_stop').map(p=>p.original!==undefined?`${p.issue}:${p.original}`:p.issue),
 date:m.mapped.preview.date,time:m.mapped.preview.time?.slice(0,5)??null,symbol:m.mapped.preview.symbol||null,side:m.mapped.preview.side,pnl:m.mapped.preview.pnl,
 entry:(m.mapped.shared?.entryPrice as string|undefined)??null,stop:(m.mapped.shared?.stopPrice as string|undefined)??null,lots:(m.mapped.executions?.[0]?.lots as string|undefined)??null});

describe('strict readers',()=>{
 test('numbers: formats, signs, currency; nothing ambiguous is guessed',()=>{
  const cases:[string,NumberFormat|null,number|string][]=[
   ['2.634,10',null,2634.1],['1.234,56',null,1234.56],['1,234.56',null,1234.56],['(109)',null,-109],['$ -109',null,-109],['-109 USD',null,-109],['109-',null,-109],['USD 1,234.50',null,1234.5],['€1.234,50',null,1234.5],['1 234,56',null,1234.56],
   ['1.234',null,'ambiguous'],['1,234',null,'ambiguous'],['1.234','comma',1234],['1.234','dot',1.234],['1,234','dot',1234],['1,234','comma',1.234],['0.500',null,0.5],['1,0841',null,1.0841],
   ['2.634,10','dot','invalid'],['abc',null,'invalid'],['--5',null,'invalid'],['1.2.3,4',null,'invalid'],['',null,'empty'],['—',null,'empty'],['+1.4R',null,1.4],['12%',null,12],['0',null,0],['-0,5',null,-0.5],
  ];
  for(const [raw,fmt,want] of cases){const r=readNumber(raw,fmt);expect([raw,fmt,r.status==='ok'?r.value:r.status]).toEqual([raw,fmt,want]);}
  expect(readNumber('-109',null)).toMatchObject({explicitSign:true});expect(readNumber('109',null)).toMatchObject({explicitSign:false});
  expect(evidence('2.634,10')).toBe('comma');expect(evidence('1,0841')).toBe('comma');expect(evidence('1.234')).toBe('ambiguous');
 });
 test('number columns: established by unambiguous values, never when they disagree',()=>{
  expect(detectNumberFormat(['2.634,10','1.234','5'])).toMatchObject({format:'comma',certain:true});
  expect(detectNumberFormat(['1,234','2,634.10'])).toMatchObject({format:'dot',certain:true});
  expect(detectNumberFormat(['1.250','2.500'])).toMatchObject({format:null,certain:false,ambiguous:2});
  expect(detectNumberFormat(['2.634,10','2,634.10'])).toMatchObject({format:null,conflict:true});
  expect(detectNumberFormat(['50','-20'])).toMatchObject({format:'dot',certain:true});
 });
 test('dates: DD/MM, MM/DD, ISO, Excel serials, impossible and ambiguous dates, time',()=>{
  expect(parseDateTime('07/12/2026 09:30','dmy')).toEqual({date:'2026-12-07',time:'09:30:00',offsetMinutes:null});
  expect(parseDateTime('07/12/2026 09:30','mdy')).toEqual({date:'2026-07-12',time:'09:30:00',offsetMinutes:null});
  expect(parseDateTime('2026-12-07T09:30:00Z','auto')).toEqual({date:'2026-12-07',time:'09:30:00',offsetMinutes:0});
  expect(parseDateTime('46363.3958333','auto')?.date).toBe('2026-12-07');
  expect(parseDateTime('31/02/2026','dmy')).toBeNull();expect(parseDateTime('02/31/2026','mdy')).toBeNull();
  expect(detectDateFormat(['07/12/2026','03/11/2026'])).toMatchObject({order:null,certain:false,ambiguous:2});
  expect(detectDateFormat(['07/12/2026','25/11/2026'])).toMatchObject({order:'dmy',certain:true});
  expect(detectDateFormat(['12/25/2026','07/12/2026'])).toMatchObject({order:'mdy',certain:true});
  expect(detectDateFormat(['25/11/2026','11/25/2026'])).toMatchObject({order:null,conflict:true});
  expect(detectDateFormat(['2026-12-07 09:30'])).toMatchObject({certain:true,kind:'iso'});
 });
 test('directions in Spanish and English; unknown values stay unknown',()=>{
  const want:Record<string,'long'|'short'|'unknown'>={Compra:'long',Venta:'short',Buy:'long',Sell:'short',Long:'long',Short:'short',L:'long',S:'short',C:'long',V:'short','C/V':'unknown',Hold:'unknown'};
  for(const [raw,side] of Object.entries(want)){const d=readDirection(raw);expect([raw,d.status==='ok'?d.value:d.status]).toEqual([raw,side]);}
  expect(readDirection('C/V',{'c v':'long'})).toEqual({status:'ok',value:'long'});
 });
 test('result sign: explicit sign, outcome column, conflicts',()=>{
  expect(signResult(150,false,'win')).toMatchObject({value:150,conflict:false});
  expect(signResult(109,false,'loss')).toMatchObject({value:-109,source:'outcome'});
  expect(signResult(-109,true,'loss')).toMatchObject({value:-109,conflict:false});
  expect(signResult(-80,true,'win')).toMatchObject({conflict:true});
  expect(signResult(109,false,null)).toMatchObject({value:109,source:'plain'});
  expect(readOutcome('Lost')).toEqual({status:'ok',value:'loss'});expect(readOutcome('Ganada')).toEqual({status:'ok',value:'win'});expect(readOutcome('Maybe')).toEqual({status:'unknown'});
 });
});

describe('fixtures: every row as documented',()=>{
 test('1 · Excel DD/MM/YYYY: 25/11 settles the order; 07/12/2026 is 7 December; Excel numbers are exact',()=>{
  const r=review(xlsx(fixture('1-excel-dd-mm.xlsx')));
  expect(r.date).toMatchObject({order:'dmy',source:'detected',needsChoice:false});
  expect(r.numbers.every(n=>n.source==='excel')).toBe(true);
  expect(r.rows.map(outcome)).toEqual([
   {state:'valid',problems:[],date:'2026-12-07',time:'09:30',symbol:'XAUUSD',side:'long',pnl:145.5,entry:'2634.1',stop:'2631.9',lots:'0.5'},
   {state:'valid',problems:[],date:'2026-11-25',time:'14:05',symbol:'EURUSD',side:'short',pnl:-150,entry:'1.0841',stop:'1.0856',lots:'1'},
   {state:'valid',problems:[],date:'2026-11-03',time:'08:00',symbol:'XAUUSD',side:'long',pnl:-100,entry:'2650',stop:'2645',lots:'0.2'},
   {state:'valid',problems:[],date:'2026-12-01',time:'10:15',symbol:'EURUSD',side:'long',pnl:300,entry:'1.052',stop:'1.0505',lots:'2'},
  ]);
  expect(r.fields.date).toMatchObject({ok:4,total:4,badRows:[]});
 });
 test('1b · dates that read both ways wait for the trader, then follow the choice',()=>{
  const t=csv('1b-dates-ambiguous.csv'),before=review(t);
  expect(before.date).toMatchObject({order:null,needsChoice:true});
  expect(before.rows.map(m=>[m.status,m.issues.filter(i=>i!=='no_stop')])).toEqual([['needs_fix',['date_format']],['needs_fix',['date_format']]]);
  const after=review(t,{dateOrder:'dmy'});
  expect(after.rows.map(m=>[m.status,m.mapped.preview.date])).toEqual([['ready','2026-12-07'],['ready','2026-11-03']]);
  expect(after.fields.date.examples[0]).toEqual({original:'07/12/2026 09:30',value:'2026-12-07 09:30'});
 });
 test('2 · European decimals: 2.634,10 is 2634.10; 1.234,00 is 1234; results check out against prices',()=>{
  const r=review(csv('2-european-decimals.csv'));
  expect(r.numbers.map(n=>[n.header,n.format])).toEqual([['Entrada','comma'],['Stop','comma'],['Salida','comma'],['Lotes','comma'],['Comisión','comma'],['Resultado','comma']]);
  expect(r.rows.map(outcome)).toEqual([
   {state:'valid',problems:[],date:'2026-12-07',time:'09:30',symbol:'XAUUSD',side:'long',pnl:316.5,entry:'2634.1',stop:'2631.9',lots:'0.5'},
   {state:'valid',problems:[],date:'2026-12-08',time:'09:30',symbol:'XAUUSD',side:'short',pnl:-366,entry:'2640',stop:'2642.5',lots:'1'},
   {state:'valid',problems:[],date:'2026-12-09',time:'09:30',symbol:'XAUUSD',side:'long',pnl:1234,entry:'2650',stop:'2648',lots:'1'},
   {state:'valid',problems:[],date:'2026-12-10',time:'09:30',symbol:'EURUSD',side:'long',pnl:243,entry:'1.0841',stop:'1.0829',lots:'1'},
  ]);
  expect(r.fields.result.check).toEqual({match:4,mismatch:0,unverifiable:0});
  expect(r.fields.numbers.find(n=>n.header==='Entrada')!.examples[0]).toEqual({original:'2.634,10',value:2634.1});
 });
 test('2b · a column whose values read both ways waits for the trader',()=>{
  const t=csv('2b-numbers-ambiguous.csv'),before=review(t);
  expect(before.numbers[0]).toMatchObject({header:'P&L',format:null,needsChoice:true});
  expect(before.rows.map(m=>m.mapped.problems.filter(p=>p.issue!=='no_stop').map(p=>`${p.issue}:${p.original}`))).toEqual([['number_format:1.250'],['number_format:2.500']]);
  expect(before.rows.every(m=>m.status==='needs_fix')).toBe(true);
  expect(review(t,{numberFormats:{'P&L':'comma'}}).rows.map(m=>m.mapped.preview.pnl)).toEqual([1250,2500]);
  expect(review(t,{numberFormats:{'P&L':'dot'}}).rows.map(m=>m.mapped.preview.pnl)).toEqual([1.25,2.5]);
 });
 test('3 · losses without a minus sign take it from the Won/Lost column; contradictions wait',()=>{
  const r=review(csv('3-won-lost.csv'));
  expect(r.mapping.Outcome).toBe('outcome');
  expect(r.rows.map(outcome)).toEqual([
   {state:'valid',problems:[],date:'2026-12-07',time:'09:30',symbol:'EURUSD',side:'long',pnl:150,entry:null,stop:null,lots:null},
   {state:'valid',problems:[],date:'2026-12-08',time:'09:30',symbol:'EURUSD',side:'short',pnl:-109,entry:null,stop:null,lots:null},
   {state:'error',problems:['result_conflict:-80 · Won'],date:'2026-12-09',time:'09:30',symbol:'GBPUSD',side:'long',pnl:null,entry:null,stop:null,lots:null},
   {state:'error',problems:['unknown_outcome:Maybe'],date:'2026-12-10',time:'09:30',symbol:'GBPUSD',side:'short',pnl:null,entry:null,stop:null,lots:null},
  ]);
  expect(r.fields.outcome!.values.map(v=>[v.raw,v.outcome])).toEqual([['Won',  'win'],['Lost','loss'],['Maybe',null]]);
 });
 test('4 · Compra/Venta, C/V and English: every known value mapped; C/V waits until the trader maps it',()=>{
  const t=csv('4-compra-venta.csv'),r=review(t);
  expect(r.rows.map(m=>[m.mapped.preview.side,m.status])).toEqual([['long','ready'],['short','ready'],['long','ready'],['short','ready'],[null,'needs_fix'],['long','ready'],['short','ready'],['long','ready'],['short','ready']]);
  expect(r.fields.direction.values.find(v=>v.raw==='C/V')).toMatchObject({side:null,source:null,count:1});
  const mapped=review(t,{directionMap:{'c v':'long'}});
  expect(mapped.rows[4]).toMatchObject({status:'ready'});expect(mapped.rows[4].mapped.preview.side).toBe('long');
 });
 test('5 · invalid and inconsistent rows: each flagged for what it is, none imported as is',()=>{
  const r=review(csv('5-invalid-rows.csv'));
  expect(r.date.order).toBe('dmy');
  expect(r.rows.map(m=>[rowState(m.status,m.issues),m.mapped.problems.filter(p=>p.issue!=='no_stop').map(p=>`${p.issue}:${p.original??''}${p.suggestion?`→${p.suggestion}`:''}`)])).toEqual([
   ['error',['missing_instrument:']],
   ['error',['bad_size:0→1']],
   ['error',['bad_date:31/02/2026 09:30']],
   ['error',['stop_wrong_side:1.0860→1.086']],
   ['error',['bad_size:-1→1']],
   ['error',['bad_number:abc→190']],
   ['error',['pnl_mismatch:-190→190']],
   ['error',['close_before_open:17/12/2026 09:30']],
   ['error',['unknown_direction:Hold']],
   ['valid',[]],
  ]);
  // A non-numeric result is never replaced by a calculation; a wrong-side stop is never used.
  expect(r.rows[5].mapped.preview.pnl).toBeNull();expect(r.rows[3].mapped.shared).toBeUndefined();
  // The row without an instrument can't be checked: its contract size is unknown.
  expect(r.fields.result.check).toEqual({match:4,mismatch:1,unverifiable:1});
 });
 test('6 · Notion Markdown & CSV: rows, notes, image, European result, duplicate and empty row',async()=>{
  const n=readNotion(fixture('6-notion-export.zip'),'export.zip');
  expect({rows:n.rows.length,pagesFound:n.pagesFound,withNotes:n.pagesWithNotes,images:n.images}).toEqual({rows:4,pagesFound:3,withNotes:3,images:1});
  expect(n.pages.map(p=>[p.notes,p.images.length])).toEqual([['Waited for the sweep of the Asia low, entry on the retest.',1],['Faded the London high.',0],['Faded the London high.',0],['',0]]);
  const r=review({headers:[...n.headers,'Page content'],rows:n.rows.map((row,i)=>[...row,n.pages[i].notes]),typed:[]});
  expect(r.rows.map(m=>[rowState(m.status,m.issues),m.mapped.preview.date,m.mapped.preview.symbol||null,m.mapped.preview.side,m.mapped.preview.pnl])).toEqual([
   ['valid','2026-12-07','XAUUSD','long',1234.5],['valid','2026-12-08','EURUSD','short',-50],['duplicate','2026-12-08','EURUSD','short',-50],['error',null,null,null,null],
  ]);
  expect(r.rows[0].mapped.preview.notes).toBe('Waited for the sweep of the Asia low, entry on the retest.');
 });
});

describe('the TradeData template',()=>{
 for(const lang of ['es','en'] as const)test(`${lang}: imports with no mapping questions and no value corrections`,()=>{
  const sheets=readXlsx(buildTemplate(lang));
  expect(sheets.map(s=>s.name)).toEqual(lang==='es'?['Trades','Guía']:['Trades','Guide']);
  const t=xlsx(buildTemplate(lang)),r=review({...t,...((x=>({headers:x.headers,rows:x.rows,typed:x.headers.filter((_,i)=>x.typed[i])}))(combineSheets([sheets[0]])))});
  expect(r.columns.map(c=>[c.target,c.status])).toEqual(TEMPLATE_COLUMNS.map(c=>[c.target,'matched']));
  expect(REQUIRED.every(x=>Object.values(r.mapping).includes(x))).toBe(true);
  expect(r.date.needsChoice).toBe(false);expect(r.numbers.every(n=>!n.needsChoice&&n.source==='excel')).toBe(true);
  expect(r.rows.map(outcome)).toEqual([{state:'valid',problems:[],date:'2026-12-07',time:'09:30',symbol:'XAUUSD',side:'long',pnl:316.5,entry:'2634.1',stop:'2631.9',lots:'0.5'}]);
  expect(r.fields.result.check).toEqual({match:1,mismatch:0,unverifiable:0});
  // The guide explains every column.
  expect(sheets[1].rows.filter(row=>TEMPLATE_COLUMNS.some(c=>c.header[lang]===row[0])).length).toBe(TEMPLATE_COLUMNS.length);
 });
 test('a filled template is still validated: a wrong value is flagged',()=>{
  const t=xlsx(buildTemplate('es'));t.rows[0][t.headers.indexOf('Dirección')]='Hold';
  expect(review(t).rows[0].issues).toContain('unknown_direction');
 });
});

describe('report',()=>{
 test('every row, its state, problems and corrections; formulas neutralized',()=>{
  const r=review(csv('5-invalid-rows.csv')),t=csv('5-invalid-rows.csv');
  const out=reportCsv({headers:t.headers,rows:r.rows.map((m,index)=>({index,cells:index===0?['=cmd()',...t.rows[0].slice(1)]:t.rows[index],status:m.status,issues:m.issues,problems:m.mapped.problems,fix:index===1?{size:'1'}:null,imported:false})),label:k=>k});
  const lines=out.replace('﻿','').trim().split('\r\n');
  expect(lines).toHaveLength(t.rows.length+1);
  expect(lines[0]).toBe('row,state,problems,corrections,Open time,Close time,Symbol,Side,Entry,Stop,Exit,Lots,P&L');
  expect(lines[1].startsWith(`${fileRow(0)},state.error,problem.missing_instrument,,"'=cmd()"`)).toBe(true);
  expect(lines[2]).toContain('size=1');
  expect(lines[10].startsWith('11,state.valid,,')).toBe(true);
 });
});

describe('nothing unresolved reaches the journal',()=>{
 const a='11111111-1111-4111-8111-111111111111';
 let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
 beforeAll(async()=>{h=await createSupabaseHarness([a]);await h.migrate(()=>true);},120_000);
 afterAll(async()=>{await h?.db.close();});
 test('fixture 5: only the valid row becomes a trade; a P&L that doesn’t match waits for the trader',async()=>{
  await h.asUser(a,async()=>{
   const accountId=(await h.db.query<{save_trading_account:string}>('select save_trading_account($1::jsonb)',[JSON.stringify({name:'Demo',currency:'USD',initialBalance:'10000',breakEvenBand:'5',accountType:'demo',currentPhase:null,rules:[]})])).rows[0].save_trading_account;
   const job=(await h.db.query<{id:string}>("insert into public.import_jobs(source,file_name,status) values('csv','5-invalid-rows.csv','ready') returning id")).rows[0].id;
   const t=csv('5-invalid-rows.csv'),cols=suggestMapping(t.headers,t.rows),mapping:Mapping=Object.fromEntries(cols.map(c=>[c.header,c.target]));
   for(const [i,cells] of t.rows.entries()){
    const m=mapRow(t.headers,cells,{mapping,accountId,accounts:[{...ACCOUNT,id:accountId}],fromZone:'UTC',toZone:'UTC',dateOrder:'dmy',resolveSymbol});
    await h.db.query('insert into public.import_rows(job_id,row_index,raw,mapped,issues,status) values($1,$2,$3,$4,$5,$6)',[job,i,JSON.stringify({c:cells}),JSON.stringify(m.mapped),JSON.stringify(m.issues),m.status]);
   }
   const r=(await h.db.query<{commit_import_batch:{imported:number;remaining:number}}>('select public.commit_import_batch($1,50)',[job])).rows[0].commit_import_batch;
   expect(r).toEqual({imported:1,remaining:0});
   const saved=(await h.db.query<{row_index:number;pnl:string}>('select r.row_index,t.pnl::text pnl from public.import_rows r join public.trades t on t.id=r.trade_id where r.job_id=$1 order by 1',[job])).rows;
   expect(saved).toEqual([{row_index:9,pnl:'190.00000000'}]);
   // Keeping the file's value is an explicit decision: only then does the row become a trade, with the file's -190.
   const kept=mapRow(t.headers,t.rows[6],{mapping,accountId,accounts:[{...ACCOUNT,id:accountId}],fromZone:'UTC',toZone:'UTC',dateOrder:'dmy',resolveSymbol},{keep:'pnl'});
   expect(kept.status).toBe('ready');expect(kept.mapped.preview.pnl).toBe(-190);
   // Blocked rows carry no trade payload at all.
   const blocked=(await h.db.query<{n:number}>("select count(*)::int n from public.import_rows where job_id=$1 and status='needs_fix' and (mapped ? 'shared')",[job])).rows[0].n;
   expect(blocked).toBe(0);
  });
 });
 test('every blocking issue keeps a row out',()=>{
  expect(BLOCKING).toEqual(expect.arrayContaining(['date_format','number_format','bad_number','unknown_direction','unknown_outcome','result_conflict','bad_size','stop_wrong_side','close_before_open','missing_instrument','bad_date']));
 });
});
