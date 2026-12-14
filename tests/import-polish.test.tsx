/**
 * December 14 import polish: the success toast, the "already imported" dialog, numbers in the app's
 * language, and the three trades checked in production (their stored values are reproduced here).
 */
import {readFileSync} from 'node:fs';
import {zipSync,strToU8} from 'fflate';
import {describe,expect,test} from 'vitest';
import {localMoney,localNumber,localPercent,localR,decimalsIn} from '@/lib/format';
import {relevantPreviousImport,resolveImportTarget} from '@/lib/import/target';
import {importMessages} from '@/lib/import-messages';
import {executionR} from '@/lib/analytics/multi-account';
import {rSource} from '@/lib/analytics/r-multiple';
import {readCsv} from '@/lib/import/csv';
import {readNotion} from '@/lib/import/notion';
import {suggestMapping,type Mapping} from '@/lib/import/fields';
import {mapRow} from '@/lib/import/map-rows';
import {instrumentForSymbol} from '@/lib/instruments';

const fill=(s:string,v:Record<string,string|number>)=>s.replace(/\{(\w+)\}/g,(_,k)=>String(v[k]??''));
const es=importMessages.es as Record<string,string>,en=importMessages.en as Record<string,string>;
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',SIX='66666666-6666-4666-8666-666666666666';

describe('success toast',()=>{
 test('“4 operaciones importadas en 2.1.” with “Deshacer”, and the English equivalent',()=>{
  expect(`${fill(es['jimport.toast.imported'],{count:localNumber(4,'es'),account:'2.1'})} ${es['jimport.toast.undo']}`).toBe('4 operaciones importadas en 2.1. Deshacer');
  expect(`${fill(en['jimport.toast.imported'],{count:localNumber(4,'en'),account:'2.1'})} ${en['jimport.toast.undo']}`).toBe('4 trades imported into 2.1. Undo');
  expect(fill(es['jimport.toast.imported1'],{account:'2.1'})).toBe('1 operación importada en 2.1.');
 });
 test('the toast and the import history undo with the same function',()=>{
  const wizard=readFileSync('src/features/import/import-wizard.tsx','utf8'),history=readFileSync('src/features/import/import-menu.tsx','utf8');
  expect(wizard).toContain('undoImportJob(id)');expect(history).toContain('undoImportJob(job.id)');
  expect(wizard).not.toMatch(/\/undo`,\{method:'POST'\}/);expect(history).not.toMatch(/\/undo`,\{method:'POST'\}/);
 });
});

describe('“Ya importaste este archivo”',()=>{
 const imports=[{accountId:SIX,accountName:'6',importedAt:'2026-12-11T22:07:43Z'},{accountId:A,accountName:'2.1',importedAt:'2026-12-14T16:00:00Z'}].sort((a,b)=>b.importedAt.localeCompare(a.importedAt));
 const text=(name:string,date:string,where:string,target:string)=>`${fill(es['jimport.alreadyWhen'],{name,date,where:where?fill(es['jimport.alreadyIn'],{account:where}):''})} ${fill(es['jimport.alreadyScope'],{account:target})}`;
 test('imported into 6, importing now into 2.1: both accounts, no same-account warning',()=>{
  const previous=relevantPreviousImport([imports[1]],A)!;
  expect(previous).toMatchObject({accountName:'6',sameAccount:false});
  expect(text('1 fechas DD-MM-AAAA.xlsx','11 dic 2026',previous.accountName,'2.1')).toBe('«1 fechas DD-MM-AAAA.xlsx» se importó el 11 dic 2026 en 6. Solo se saltan las operaciones que ya estén en la cuenta donde importas ahora (2.1).');
 });
 test('already imported into 2.1 and importing into 2.1 again: the stronger warning (by id, not by name)',()=>{
  const previous=relevantPreviousImport(imports,A)!;
  expect(previous).toMatchObject({accountId:A,sameAccount:true});
  expect(fill(es['jimport.alreadySame'],{account:'2.1'})).toBe('Ya está en 2.1: lo más probable es que todas salgan como duplicadas.');
  // Two accounts with the same name are still different accounts.
  expect(relevantPreviousImport([{accountId:SIX,accountName:'2.1',importedAt:'2026-12-11T00:00:00Z'}],A)).toMatchObject({sameAccount:false});
 });
 test('several earlier imports: the one into the destination account wins, otherwise the latest; no destination yet → no warning',()=>{
  expect(relevantPreviousImport(imports,SIX)?.accountName).toBe('6');
  expect(relevantPreviousImport(imports,'zzzz')?.accountName).toBe('2.1');
  expect(relevantPreviousImport(imports,null)).toMatchObject({accountName:'2.1',sameAccount:false});
  expect(relevantPreviousImport([],A)).toBeNull();
 });
 test('the dialog’s destination is resolved exactly as the import resolves it',()=>{
  expect(resolveImportTarget({topBar:[A],lastUsed:SIX,accounts:[{id:A},{id:SIX}]})?.id).toBe(A);
  expect(resolveImportTarget({topBar:[A,SIX],lastUsed:SIX,accounts:[{id:A},{id:SIX}]})?.id).toBe(SIX);
 });
});

describe('numbers in the app’s language',()=>{
 test.each([
  ['percentage',()=>localPercent(1.5,'es'),()=>localPercent(1.5,'en'),'1,5%','1.5%'],
  ['price',()=>localNumber(2634.1,'es',{min:decimalsIn('2.634,10'),max:2}),()=>localNumber(2634.1,'en',{min:2,max:2}),'2634,10','2,634.10'],
  ['amount',()=>localMoney(2500.5,'USD','es'),()=>localMoney(2500.5,'USD','en'),'+$2500,50','+$2,500.50'],
  ['loss',()=>localMoney(-109,'USD','es'),()=>localMoney(-109,'USD','en'),'−$109,00','−$109.00'],
  ['R',()=>localR(2,'es'),()=>localR(2,'en'),'+2,0R','+2.0R'],
  ['large count',()=>localNumber(12345,'es'),()=>localNumber(12345,'en'),'12.345','12,345'],
 ])('%s',(_,spanish,english,expectedEs,expectedEn)=>{expect(spanish()).toBe(expectedEs);expect(english()).toBe(expectedEn);});
 test('the import screens format through the shared helpers (no hard-coded separators)',()=>{
  for(const file of ['src/features/import/review-values.tsx','src/features/import/import-wizard.tsx']){
   const src=readFileSync(file,'utf8');
   expect(src,file).not.toMatch(/\.toFixed\(/);expect(src,file).not.toMatch(/toLocaleString\(\)/);expect(src,file).not.toMatch(/signedMoney\(/);
  }
  // "R estimado con tu riesgo de 1,5%": the account's 0.015 default risk.
  expect(fill(es['jimport.card.noStopRisk'],{count:2,risk:localPercent(0.015*100,'es')})).toContain('1,5%');
  expect(fill(en['jimport.card.noStopRisk'],{count:2,risk:localPercent(0.015*100,'en')})).toContain('1.5%');
 });
 test('estimated R is labelled only when it comes from the default risk',()=>{
  expect(fill(es['jimport.kpi.rEstimated'],{r:localR(6.5,'es'),risk:localPercent(1,'es')})).toBe('+6,5R · R estimado (1% de riesgo por defecto)');
  expect(fill(en['jimport.kpi.rEstimated'],{r:localR(6.5,'en'),risk:localPercent(1,'en')})).toBe('+6.5R · estimated R (1% default risk)');
  expect(fill(es['jimport.kpi.rStop'],{r:localR(2,'es')})).toBe('+2,0R · con tus stops');
 });
});

describe('the three trades checked in production (stored values)',()=>{
 const account={id:A,name:'2.1',initialBalance:'6000',breakEvenBand:'15',defaultRiskPercent:'0.015'};
 test('2.1 #001: stop 2629.10 saved with risk 0.04166667 → realized R +2 in the trade detail',()=>{
  const trade={pnl:'500',riskPercent:'0.04166667'};
  expect(executionR(trade,account)).toBeCloseTo(2,4);expect(rSource(trade,account)).toBe('trade');
  // The saved risk is what the stop gives: |2634.10 − 2629.10| × 0.5 lots × 100 ÷ 6000.
  expect(Math.abs(2634.1-2629.1)*0.5*100/6000).toBeCloseTo(0.04166667,7);
  const detail=readFileSync('src/features/journal/trade-dialog.tsx','utf8');
  expect(detail).toContain("[t('trade.realizedR'),realizedR]");expect(detail).toContain("[t('trade.stopLoss'),trade.stopPrice]");
 });
 test('2.5 #005: “Usarlo como take profit” saves the take profit and no stop',()=>{
  const t={headers:['Fecha','Instrumento','Dirección','Entrada','Stop','Salida','Lotes','P&L'],rows:[['2026-11-06 09:50','XAUUSD','Long','2600.00','2610.00','2605.00','0.5','250']]};
  const mapping:Mapping=Object.fromEntries(suggestMapping(t.headers,t.rows).map(c=>[c.header,c.target]));
  const opts={mapping,accountId:A,accounts:[{...account,currency:'USD'}],fromZone:'UTC',toZone:'UTC',dateOrder:'dmy' as const,resolveSymbol:(r:string)=>{const i=instrumentForSymbol(r);return i?{instrumentId:i.id,symbol:i.symbol}:null;}};
  const before=mapRow(t.headers,t.rows[0],opts);expect(before.issues).toContain('stop_wrong_side');
  const p=before.mapped.problems.find(x=>x.issue==='stop_wrong_side')!;
  const after=mapRow(t.headers,t.rows[0],opts,{target:p.suggestion!,stop:''});
  expect(after.status).toBe('ready');expect(after.mapped.shared).toMatchObject({targetPrice:'2610',stopPrice:null});
 });
 test('2.6 #001: a Notion page’s text becomes the note; a page id Notion never writes (6 characters) is not matched',()=>{
  const csv='Name,Date,Pair,Direction,Entry,Exit,Lots,PnL\nTrade XAUUSD 3 nov,"November 3, 2026 9:31 AM",XAUUSD,Long,2634.1,2644.1,0.5,500\n';
  const page='# Trade XAUUSD 3 nov\n\nEntré en el retest de Londres. Respeté el stop.\n';
  const real=readNotion(zipSync({'Export/Trading Journal 0123456789abcdef0123456789abcdef.csv':strToU8(csv),'Export/Trading Journal/Trade XAUUSD 3 nov 0123456789abcdef0123456789abcdef.md':strToU8(page)}),'export.zip');
  expect(real.pages[0].notes).toBe('Entré en el retest de Londres. Respeté el stop.');
  // The test export's short id ("1a2b3c") — the reason 2.6 #001 got the page's file name as its note.
  const short=readNotion(zipSync({'Export-1a2b/Trading Journal 9f8e7d.csv':strToU8(csv),'Export-1a2b/Trading Journal/Trade XAUUSD 3 nov 1a2b3c.md':strToU8(page)}),'export.zip');
  expect(short.pagesFound).toBe(0);
  expect(readCsv(strToU8(csv)).rows[0][0]).toBe('Trade XAUUSD 3 nov');
 });
});
