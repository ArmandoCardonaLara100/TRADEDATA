/**
 * December 12 import review engine: the six reported scenarios (tests/fixtures/import/dec12) go through
 * the same steps as the server, and every automatic correction, grouped decision and row suggestion
 * behaves as specified. The database part runs a brand-new user (no accounts) end to end.
 */
import {readFileSync} from 'node:fs';
import {afterAll,beforeAll,describe,expect,test} from 'vitest';
import {readCsv} from '@/lib/import/csv';
import {readXlsx,combineSheets} from '@/lib/import/xlsx';
import {readNotion} from '@/lib/import/notion';
import {suggestMapping,parseDateTime,type Mapping,type DateOrder} from '@/lib/import/fields';
import {mapRow,impossibleDate,GROUPED,type MapOptions,type MappedRow,type RowFix} from '@/lib/import/map-rows';
import {readNumber,readDirection,readOutcome,type NumberFormat} from '@/lib/import/normalize';
import {dateFormatFor,numberFormatsFor,describeFields,needsRowFix,suggestFromFile,type DateHints} from '@/lib/import/review';
import {symbolCandidates} from '@/lib/import/metatrader';
import {ALIASES,instrumentForSymbol} from '@/lib/instruments';
import {executionR} from '@/lib/analytics/multi-account';
import {plannedRewardRisk} from '@/lib/analytics/session';
import {createSupabaseHarness} from './supabase-harness';

const ACCOUNT={id:'11111111-1111-4111-8111-111111111111',name:'Mi journal de Excel',initialBalance:'10000',defaultRiskPercent:null,currency:'USD'};
/** The server's resolver (catalog first, then built-in aliases, which the trader can undo). */
const resolver=(undone:string[]=[])=>(raw:string)=>{for(const c of symbolCandidates(raw)){const e=instrumentForSymbol(c,{aliases:false});if(e)return {instrumentId:e.id,symbol:e.symbol,source:'catalog' as const};
 if(!undone.includes(c.replace(/[^A-Za-z0-9]/g,'').toUpperCase())){const a=instrumentForSymbol(c);if(a)return {instrumentId:a.id,symbol:a.symbol,source:'alias' as const};}}return null;};
const fixture=(name:string)=>new Uint8Array(readFileSync(`tests/fixtures/import/dec12/${name}`));
type Table={headers:string[];rows:string[][];typed:string[]};
const csv=(name:string):Table=>({...readCsv(fixture(name)),typed:[]});
const xlsx=(name:string):Table=>{const t=combineSheets(readXlsx(fixture(name)));return {headers:t.headers,rows:t.rows,typed:t.headers.filter((_,i)=>t.typed[i])};};
type Choices={dateOrder?:DateOrder;directionMap?:Record<string,'long'|'short'>;noAuto?:string[];fixes?:Record<number,RowFix>;hints?:DateHints;account?:typeof ACCOUNT};

/** The review the server runs (repository.reviewImportJob), without the database. */
function review(t:Table,c:Choices={}){
 const columns=suggestMapping(t.headers,t.rows),mapping:Mapping=Object.fromEntries(columns.map(x=>[x.header,x.target]));
 const numbers=numberFormatsFor(t.headers,t.rows,mapping,{},new Set(t.typed));
 const numberFormats:Record<string,NumberFormat>=Object.fromEntries(numbers.filter(n=>n.format).map(n=>[n.header,n.format!]));
 const date=dateFormatFor(t.headers,t.rows,mapping,c.dateOrder??'auto',c.hints??{language:'es',commaNumbers:numbers.some(n=>n.format==='comma')});
 const pi=t.headers.findIndex(h=>mapping[h]==='netPnl');
 const negatives=pi>=0&&t.rows.some(r=>{const v=readNumber(r[pi]??'',numberFormats[t.headers[pi]]??null);return v.status==='ok'&&v.explicitSign&&v.value<0;});
 const account=c.account??ACCOUNT;
 const options:MapOptions={mapping,accountId:account.id,accounts:[account],fromZone:'UTC',toZone:'UTC',dateOrder:date.order??'auto',numberFormats,directionMap:c.directionMap??{},resolveSymbol:resolver((c.noAuto??[]).filter(k=>k.startsWith('alias:')).map(k=>k.slice(6))),noAuto:new Set(c.noAuto??[]),resultHasNegatives:negatives};
 const rows:MappedRow[]=t.rows.map((cells,i)=>mapRow(t.headers,cells,{...options,rowKey:String(i)},c.fixes?.[i]??{}));
 suggestFromFile(rows);
 const fields=describeFields({headers:t.headers,rows:t.rows.map((cells,index)=>({index,cells})),mapping,date,numbers,directionMap:c.directionMap??{},results:rows});
 return {columns,mapping,date,numbers,rows,fields};
}
const summary=(m:MappedRow)=>({status:m.status,date:m.mapped.preview.date,time:m.mapped.preview.time?.slice(0,5)??null,symbol:m.mapped.preview.symbol,side:m.mapped.preview.side,pnl:m.mapped.preview.pnl});

describe('Excel character references and accent-insensitive matching (bug 2)',()=>{
 test('“Direcci&#243;n” reads as “Dirección”, maps to direction; cells decode hex and named references once',()=>{
  const t=xlsx('1-excel-dd-mm-stop.xlsx');
  expect(t.headers).toContain('Dirección');expect(t.headers.some(h=>h.includes('&#')||h.includes('&amp;'))).toBe(false);
  expect(review(t).mapping['Dirección']).toBe('direction');
  const notes=t.rows.map(r=>r[t.headers.indexOf('Notas')]);
  expect(notes).toContain('Ruptura & retesteo');expect(notes).toContain('Tendencia (sesión NY)');
 });
 test('Dirección, Direccion and DIRECCIÓN all match the direction field',()=>{
  for(const header of ['Dirección','Direccion','DIRECCIÓN','Operación','Compra/Venta'])
   expect(suggestMapping(['Fecha','Instrumento',header],[['2026-11-03','XAUUSD','Long']])[2].target,header).toBe('direction');
 });
});

describe('File 1 · Excel DD/MM with an initial stop (bug 4)',()=>{
 test('4 trades on 3, 15, 21 and 28 November 2026; stop kept; R from the stop is 2 on the first',()=>{
  const r=review(xlsx('1-excel-dd-mm-stop.xlsx'));
  expect(r.date.order).toBe('dmy');
  expect(r.rows.map(summary)).toEqual([
   {status:'ready',date:'2026-11-03',time:'09:30',symbol:'XAUUSD',side:'long',pnl:500},{status:'ready',date:'2026-11-15',time:'10:00',symbol:'XAUUSD',side:'short',pnl:500},
   {status:'ready',date:'2026-11-21',time:'11:00',symbol:'XAUUSD',side:'long',pnl:-150},{status:'ready',date:'2026-11-28',time:'09:45',symbol:'XAUUSD',side:'long',pnl:500}]);
  expect(r.rows.map(m=>m.mapped.shared!.stopPrice)).toEqual(['2629.1','2655','2655','2665']);
  expect(r.rows.map(m=>m.mapped.preview.r)).toEqual([2,2,-0.6,2]);
  // The risk saved with the trade gives the same R as the journal's own calculation for manual trades.
  const e=r.rows[0].mapped.executions![0];
  expect(executionR({pnl:'500',riskPercent:String(e.riskPercent)},{...ACCOUNT,id:ACCOUNT.id} as never)).toBeCloseTo(2,8);
 });
 test('with a target, the planned R:R is calculated like a session trade',()=>{
  const t:Table={headers:['Fecha','Instrumento','Dirección','Entrada','Stop','TP','Salida','Lotes','P&L'],rows:[['2026-11-03 09:30','XAUUSD','Long','2634.10','2629.10','2644.10','2644.10','0.5','500']],typed:[]};
  const m=review(t).rows[0];
  expect(Number(m.mapped.shared!.rewardRisk)).toBeCloseTo(plannedRewardRisk('long',2634.1,2629.1,2644.1)!,4);
  expect(Number(m.mapped.shared!.rewardRisk)).toBeCloseTo(2,4);
 });
});

describe('File 2 · comma decimals and dates that read two ways (6a)',()=>{
 test('DD/MM is suggested with its reasons, nothing imports until one confirmation, no row-level date problems',()=>{
  const r=review(csv('2-comma-decimals-ambiguous-dates.csv'));
  expect(r.date).toMatchObject({order:null,needsChoice:true,suggested:'dmy'});
  expect(r.date.clues).toEqual(['comma_numbers','language','sequence']);
  expect(r.rows.every(m=>m.status==='needs_fix'&&m.issues.includes('date_format'))).toBe(true);
  // Grouped in the date card: not one problem row per date.
  expect(r.rows.filter(m=>needsRowFix(m.status,m.mapped.problems))).toHaveLength(0);
  expect(r.fields.date.examples.map(e=>[e.original,e.value])).toEqual([['03/11/2026 09:31','2026-11-03 09:31'],['04/11/2026 10:02','2026-11-04 10:02']]);
  const confirmed=review(csv('2-comma-decimals-ambiguous-dates.csv'),{dateOrder:'dmy'});
  expect(confirmed.rows.map(m=>[m.status,m.mapped.preview.date,m.mapped.preview.pnl])).toEqual([['ready','2026-11-03',500],['ready','2026-11-04',500],['ready','2026-11-05',-150],['ready','2026-11-06',500]]);
  expect(confirmed.fields.date).toMatchObject({ok:4,total:4});
 });
 test('clues in priority order: the file, the previous choice, comma decimals, the language, the sequence',()=>{
  const cols=['Fecha'],map:Mapping={Fecha:'openTime'};
  const ambiguous=[['03/11/2026'],['04/11/2026']];
  // A date with 31 first settles DD/MM for the whole file (even an impossible one, which stays an error).
  expect(dateFormatFor(cols,[...ambiguous,['31/02/2026']],map,'auto',{previous:'mdy',language:'en'})).toMatchObject({order:'dmy',needsChoice:false});
  expect(dateFormatFor(cols,ambiguous,map,'auto',{previous:'mdy',commaNumbers:true,language:'es'})).toMatchObject({suggested:'mdy',clues:['previous']});
  expect(dateFormatFor(cols,ambiguous,map,'auto',{commaNumbers:true,language:'en'})).toMatchObject({suggested:'dmy',clues:['comma_numbers','sequence']});
  expect(dateFormatFor(cols,ambiguous,map,'auto',{language:'en'})).toMatchObject({suggested:'mdy',clues:['language']});
  expect(dateFormatFor(cols,ambiguous,map,'auto',{language:'es'})).toMatchObject({suggested:'dmy',clues:['language','sequence']});
  expect(dateFormatFor(cols,ambiguous,map,'auto',{})).toMatchObject({suggested:'dmy',clues:['sequence']});
  expect(dateFormatFor(cols,ambiguous,map,'dmy',{language:'en'})).toMatchObject({order:'dmy',source:'chosen',needsChoice:false});
 });
 test('dates: DD/MM, MM/DD, ISO and Excel serials',()=>{
  expect(parseDateTime('21/11/2026 11:00','dmy')).toMatchObject({date:'2026-11-21',time:'11:00:00'});
  expect(parseDateTime('11/21/2026','mdy')).toMatchObject({date:'2026-11-21'});
  expect(parseDateTime('2026-11-21T11:00:00','auto')).toMatchObject({date:'2026-11-21'});
  expect(parseDateTime('46347','auto')?.date).toBe('2026-11-21');
 });
});

describe('Numbers, directions and outcomes',()=>{
 test.each([['1.234,56','comma',1234.56],['1,234.56','dot',1234.56],['(109)',null,-109],['$ -109',null,-109],['-109 USD',null,-109]] as const)('%s → %s',(raw,format,value)=>{
  expect(readNumber(raw,format as NumberFormat|null)).toMatchObject({status:'ok',value});
 });
 test('Spanish and English sides, C/V; X stays unknown',()=>{
  for(const v of ['Long','Compra','C','Buy','largo'])expect(readDirection(v)).toEqual({status:'ok',value:'long'});
  for(const v of ['Short','Venta','V','Sell','corto'])expect(readDirection(v)).toEqual({status:'ok',value:'short'});
  expect(readDirection('X').status).toBe('unknown');expect(readDirection('X',{x:'long'})).toEqual({status:'ok',value:'long'});
 });
 test('outcome values and headers: Ganó/Perdió, Ganada/Perdida, G/P, Won/Lost, Win/Loss, W/L, Outcome',()=>{
  for(const v of ['Ganó','Ganada','G','Won','Win','W'])expect(readOutcome(v)).toEqual({status:'ok',value:'win'});
  for(const v of ['Perdió','Perdida','P','Lost','Loss','L'])expect(readOutcome(v)).toEqual({status:'ok',value:'loss'});
  for(const header of ['Ganó/Perdió','Ganada/Perdida','G/P','Won/Lost','Win/Loss','W/L','Outcome'])
   expect(suggestMapping(['Fecha','P&L',header],[['2026-11-03','250','x']])[2].target,header).toBe('outcome');
  // A column of Won/Lost words under any header is read as the outcome (never as the result).
  expect(suggestMapping(['Fecha','P&L','Estado'],[['2026-11-03','250','Ganó'],['2026-11-04','109','Perdió']])[2].target).toBe('outcome');
 });
});

describe('File 3 · losses without a minus sign (6b)',()=>{
 test('the outcome column signs the result: 250 and 109 lost become −250 and −109, automatically and visibly',()=>{
  const r=review(csv('3-losses-without-minus.csv'));
  expect(r.mapping['Ganó/Perdió']).toBe('outcome');
  expect(r.rows.map(m=>[m.status,m.mapped.preview.pnl])).toEqual([['ready',500],['ready',-250],['ready',-109],['ready',250]]);
  expect(r.rows[1].mapped.auto).toEqual([{kind:'sign_outcome',key:'sign:1',field:'netPnl',original:'250',value:'-250',reason:'Perdió'}]);
  expect(r.fields.result.signFixed).toBe(2);
 });
 test('undoing it: the row waits for a decision; keeping the file’s sign is explicit',()=>{
  const undone=review(csv('3-losses-without-minus.csv'),{noAuto:['sign:1']});
  expect(undone.rows[1]).toMatchObject({status:'needs_fix'});expect(undone.rows[1].issues).toContain('result_conflict');
  expect(undone.rows[1].mapped.problems.find(p=>p.issue==='result_conflict')?.suggestion).toBe('-250');
  const kept=review(csv('3-losses-without-minus.csv'),{noAuto:['sign:1'],fixes:{1:{keep:'sign'}}});
  expect(kept.rows[1].mapped.preview.pnl).toBe(250);
 });
 test('same amount, opposite sign and no outcome column: the prices settle the sign (undoable); any other difference waits',()=>{
  const t:Table={headers:['Fecha','Instrumento','Dirección','Entrada','Salida','Lotes','P&L'],rows:[['2026-11-04 10:00','XAUUSD','Long','2640.50','2635.50','0.5','250'],['2026-11-05 10:00','XAUUSD','Long','2640.50','2650.50','0.5','50']],typed:[]};
  const r=review(t);
  expect(r.rows[0].mapped.preview.pnl).toBe(-250);expect(r.rows[0].mapped.auto[0]).toMatchObject({kind:'sign_prices',original:'250',value:'-250'});
  expect(r.rows[1]).toMatchObject({status:'needs_fix'});expect(r.rows[1].mapped.problems[0]).toMatchObject({issue:'pnl_mismatch',original:'50',suggestion:'500'});
  expect(review(t,{fixes:{1:{netPnl:'500'}}}).rows[1].mapped.preview.pnl).toBe(500);
  expect(review(t,{fixes:{1:{keep:'pnl'}}}).rows[1]).toMatchObject({status:'ready'});
  expect(review(t,{noAuto:['sign:0']}).rows[0].issues).toContain('pnl_mismatch');
 });
});

describe('Instruments: built-in aliases and grouped questions (6c)',()=>{
 test('every built-in alias resolves to its canonical symbol; futures contracts keep their own instrument',()=>{
  const expected:Record<string,string>={ORO:'XAUUSD',GOLD:'XAUUSD',XAU:'XAUUSD',PLATA:'XAGUSD',SILVER:'XAGUSD',XAG:'XAGUSD',NAS:'US100',NAS100:'US100',USTEC:'US100',SPX:'US500',SP500:'US500',DOW:'US30'};
  for(const [alias,symbol] of Object.entries(expected))expect(instrumentForSymbol(alias)?.symbol,alias).toBe(symbol);
  for(const [alias,symbol] of Object.entries(ALIASES))expect(instrumentForSymbol(alias)?.symbol,alias).toBe(symbol);
  for(const future of ['GC','MGC','NQ','MNQ','ES','MES','YM','MYM'])expect(instrumentForSymbol(future)?.symbol,future).toBe(future);
  for(const [raw,symbol] of [['EUR/USD','EURUSD'],['eur-usd','EURUSD'],['GBP/USD','GBPUSD'],['usd/jpy','USDJPY'],['USD-CHF','USDCHF'],['usdcad','USDCAD'],['AUD/USD','AUDUSD'],['nzd usd','NZDUSD']])
   expect(instrumentForSymbol(raw)?.symbol,raw).toBe(symbol);
 });
});

describe('File 4 · Compra/Venta, ORO and an unknown X (6c, 6d)',()=>{
 test('ORO → XAUUSD automatically for every row; X asked once with Long suggested; no row-level problems',()=>{
  const r=review(csv('4-compra-venta-oro.csv'));
  expect(r.mapping['Operación']).toBe('direction');
  expect(r.rows.map(m=>m.mapped.preview.symbol)).toEqual(Array(6).fill('XAUUSD'));
  expect(r.rows.every(m=>m.mapped.auto.some(a=>a.kind==='alias'&&a.key==='alias:ORO'&&a.value==='XAUUSD'))).toBe(true);
  expect(r.rows.map(m=>m.status)).toEqual(['ready','ready','needs_fix','ready','ready','ready']);
  expect(r.rows[2].issues).toEqual(expect.arrayContaining(['unknown_direction']));
  expect(r.rows.filter(m=>needsRowFix(m.status,m.mapped.problems))).toHaveLength(0);
  expect(r.fields.direction.values.find(v=>v.raw==='X')).toMatchObject({side:null,count:1,suggested:'long'});
  // With the instrument known, prices are checked with its contract size.
  expect(r.fields.result).toMatchObject({blocked:null,check:{match:5,mismatch:0}});
  const mapped=review(csv('4-compra-venta-oro.csv'),{directionMap:{x:'long'}});
  expect(mapped.rows.every(m=>m.status==='ready')).toBe(true);expect(mapped.rows[2].mapped.preview.side).toBe('long');
 });
 test('undoing ORO asks once in the Instrumentos card, and the result card says why prices can’t be checked',()=>{
  const r=review(csv('4-compra-venta-oro.csv'),{noAuto:['alias:ORO']});
  expect(r.rows.every(m=>m.issues.includes('unknown_instrument'))).toBe(true);
  expect(r.rows.filter(m=>needsRowFix(m.status,m.mapped.problems))).toHaveLength(0);
  expect(GROUPED).toContain('unknown_instrument');
  expect(r.fields.result.blocked).toBe('contract');
 });
 test('a reliable sign lets the prices infer an unknown side for the row (undoable)',()=>{
  const t:Table={headers:['Fecha','Símbolo','Operación','Entrada','Salida','Lotes','P&L'],rows:[['2026-11-05 11:00','XAUUSD','X','2660.00','2665.00','0.5','250'],['2026-11-06 11:00','XAUUSD','Compra','2660.00','2655.00','0.5','-250']],typed:[]};
  const r=review(t);
  expect(r.rows[0]).toMatchObject({status:'ready'});expect(r.rows[0].mapped.auto[0]).toMatchObject({kind:'direction',key:'dir:0',original:'X',value:'long',reason:'up_profit'});
  expect(review(t,{noAuto:['dir:0']}).rows[0].issues).toContain('unknown_direction');
 });
});

describe('File 5 · broken rows with one-click suggestions (6e)',()=>{
 const r=review(csv('5-broken-rows.csv'));
 test('one ready row; six rows each with what is wrong and, where reliable, a suggestion',()=>{
  expect(r.rows.map(m=>m.status)).toEqual(['ready','needs_fix','needs_fix','needs_fix','needs_fix','needs_fix','needs_fix']);
  const problems=r.rows.slice(1).map(m=>m.mapped.problems.filter(p=>p.issue!=='no_stop').map(p=>({issue:p.issue,suggestion:p.suggestion??null,detail:p.detail??null})));
  expect(problems).toEqual([
   [{issue:'bad_date',suggestion:null,detail:{reason:'day_out_of_month',day:31,month:2}}],
   [{issue:'missing_instrument',suggestion:'xauusd',detail:{from:'file',symbol:'XAUUSD',entry:2640.5}}],
   [{issue:'bad_size',suggestion:'0.5',detail:{from:'prices'}}],
   [{issue:'stop_wrong_side',suggestion:'2645.5',detail:null}],
   [{issue:'pnl_mismatch',suggestion:'500',detail:{from:'prices'}}],
   [{issue:'bad_number',suggestion:'250',detail:{from:'prices'}}],
  ]);
  // Every one of them needs the trader on its own row; none is imported as it is.
  expect(r.rows.slice(1).every(m=>needsRowFix(m.status,m.mapped.problems)&&!m.mapped.shared)).toBe(true);
 });
 test('the impossible date is never invented; between two rows of the same day that day is offered',()=>{
  expect(impossibleDate('31/02/2026 09:30','dmy')).toEqual({reason:'day_out_of_month',day:31,month:2});
  const t=csv('5-broken-rows.csv'),rows=[t.rows[2],t.rows[1],t.rows[2]];
  const between=review({...t,rows});
  expect(between.rows[1].mapped.problems[0]).toMatchObject({issue:'bad_date',suggestion:'2026-02-28'});
 });
 test('accepting each suggestion makes the row ready',()=>{
  const fixes:Record<number,RowFix>={1:{date:'2026-02-27',time:'09:30'},2:{symbol:'XAUUSD'},3:{size:'0.5'},4:{target:'2645.5',stop:''},5:{netPnl:'500'},6:{netPnl:'250'}};
  const done=review(csv('5-broken-rows.csv'),{fixes});
  expect(done.rows.map(m=>m.status)).toEqual(Array(7).fill('ready'));
  expect(done.rows.map(m=>m.mapped.preview.pnl)).toEqual([750,500,250,250,500,500,250]);
 });
});

describe('File 6 · Notion ZIP still imports',()=>{
 test('2 trades, the first with its note',()=>{
  // As the server does: each page's text becomes the "Page content" column.
  const n=readNotion(fixture('6-notion-export.zip'),'export.zip'),r=review({headers:[...n.headers,'Page content'],rows:n.rows.map((row,i)=>[...row,n.pages[i].notes]),typed:[]});
  const ready=r.rows.filter(m=>m.status==='ready');
  expect(ready.length).toBeGreaterThanOrEqual(2);
  expect(String(ready[0].mapped.shared!.notes).length).toBeGreaterThan(0);
 });
});

describe('Brand-new user, zero accounts: create the account inside the import and finish it (bug 1)',()=>{
 const user='22222222-2222-4222-8222-222222222222',other='33333333-3333-4333-8333-333333333333';
 let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
 beforeAll(async()=>{h=await createSupabaseHarness([user,other]);await h.migrate(()=>true);},120_000);
 afterAll(async()=>{await h?.db.close();});
 test('upload → create first account → review → import: exactly the valid trades, with stop and R',async()=>{
  await h.asUser(user,async()=>{
   expect((await h.db.query('select id from public.trading_accounts')).rows).toEqual([]);
   const job=(await h.db.query<{id:string}>("insert into public.import_jobs(source,file_name,status) values('excel','1-excel-dd-mm-stop.xlsx','mapping') returning id")).rows[0].id;
   // The account created from the import card (same payload as the card sends).
   const accountId=(await h.db.query<{save_trading_account:string}>('select save_trading_account($1::jsonb)',[JSON.stringify({name:'Mi journal de Excel',currency:'USD',initialBalance:'10000',breakEvenBand:'15',accountType:'funded',currentPhase:null,rules:[{phaseNumber:null,profitTarget:'10',maxLossLimit:'10',dailyLossLimit:'5',drawdownType:'static'}]})])).rows[0].save_trading_account;
   const account={...ACCOUNT,id:accountId};
   const r=review(xlsx('1-excel-dd-mm-stop.xlsx'),{account}),t=xlsx('1-excel-dd-mm-stop.xlsx');
   for(const [i,m] of r.rows.entries())await h.db.query('insert into public.import_rows(job_id,row_index,raw,mapped,issues,status) values($1,$2,$3,$4,$5,$6)',[job,i,JSON.stringify({c:t.rows[i]}),JSON.stringify(m.mapped),JSON.stringify(m.issues),m.status]);
   await h.db.query("update public.import_jobs set status='ready',account_id=$2 where id=$1",[job,accountId]);
   const out=(await h.db.query<{commit_import_batch:{imported:number;remaining:number}}>('select public.commit_import_batch($1,50)',[job])).rows[0].commit_import_batch;
   expect(out).toEqual({imported:4,remaining:0});
   const trades=(await h.db.query<Record<string,string|null>>(`select t.date::text date,t."tradeTime"::text time,t.symbol,t."instrumentId" instrument,t.direction,t."entryPrice"::text entry,t."exitPrice"::text exit,t."stopPrice"::text stop,t.lots::text lots,t.pnl::text pnl,t."riskPercent"::text risk,t.notes
    from public.trade_records t where t."accountId"=$1 order by t.date`,[accountId])).rows;
   expect(trades.map(x=>[x.date,x.time?.slice(0,5),x.symbol,x.instrument,x.direction,Number(x.entry),Number(x.exit),Number(x.stop),Number(x.lots),Number(x.pnl)])).toEqual([
    ['2026-11-03','09:30','XAUUSD','xauusd','long',2634.1,2644.1,2629.1,0.5,500],['2026-11-15','10:00','XAUUSD','xauusd','short',2650,2640,2655,0.5,500],
    ['2026-11-21','11:00','XAUUSD','xauusd','long',2660,2657,2655,0.5,-150],['2026-11-28','09:45','XAUUSD','xauusd','long',2670,2680,2665,0.5,500]]);
   expect(trades[0].notes).toBe('Ruptura & retesteo');
   // R of the saved trade, with the journal's own calculation (the same as for manual trades).
   expect(executionR({pnl:trades[0].pnl,riskPercent:trades[0].risk},{...account,initialBalance:'10000'} as never)).toBeCloseTo(2,6);
  });
 });
 test('no row with an unresolved problem reaches the journal (File 5)',async()=>{
  await h.asUser(user,async()=>{
   const accountId=(await h.db.query<{id:string}>('select id from public.trading_accounts limit 1')).rows[0].id;
   const job=(await h.db.query<{id:string}>("insert into public.import_jobs(source,file_name,status,account_id) values('csv','5-broken-rows.csv','ready',$1) returning id",[accountId])).rows[0].id;
   const t=csv('5-broken-rows.csv'),r=review(t,{account:{...ACCOUNT,id:accountId}});
   for(const [i,m] of r.rows.entries())await h.db.query('insert into public.import_rows(job_id,row_index,raw,mapped,issues,status) values($1,$2,$3,$4,$5,$6)',[job,i,JSON.stringify({c:t.rows[i]}),JSON.stringify(m.mapped),JSON.stringify(m.issues),m.status]);
   expect((await h.db.query<{commit_import_batch:{imported:number}}>('select public.commit_import_batch($1,50)',[job])).rows[0].commit_import_batch.imported).toBe(1);
   expect((await h.db.query<{n:number}>('select count(*)::int n from public.import_rows where job_id=$1 and trade_id is not null',[job])).rows[0].n).toBe(1);
  });
 });
 test('a saved instrument name belongs to its user only',async()=>{
  await h.asUser(user,async()=>{await h.db.query("insert into public.user_symbol_aliases(user_id,alias,instrument_id) values($1,'MIORO','xauusd')",[user]);});
  await h.asUser(other,async()=>{expect((await h.db.query("select * from public.user_symbol_aliases where alias='MIORO'")).rows).toEqual([]);});
  await h.asUser(user,async()=>{expect((await h.db.query("select instrument_id from public.user_symbol_aliases where alias='MIORO'")).rows).toEqual([{instrument_id:'xauusd'}]);});
 });
 test('the migration adds the remembered date order and the aliases, rewriting nothing',async()=>{
  expect((await h.db.query("select public.catalog_instrument_id('ORO') a,public.catalog_instrument_id('xau') b,public.catalog_instrument_id('NQ') c,public.catalog_instrument_id('GOLD') d,public.catalog_instrument_id('eur/usd') e")).rows)
   .toEqual([{a:'xauusd',b:'xauusd',c:'nq',d:'xauusd',e:'eurusd'}]);
  await h.asUser(user,async()=>{
   await h.db.query("insert into public.import_mappings(user_id,source,header_signature,mapping,options) values($1,'csv',$2,'{}'::jsonb,'{\"dateOrder\":\"dmy\"}'::jsonb)",[user,'a'.repeat(64)]);
   expect((await h.db.query("select options from public.import_mappings where header_signature=$1",['a'.repeat(64)])).rows).toEqual([{options:{dateOrder:'dmy'}}]);
  });
 });
});
