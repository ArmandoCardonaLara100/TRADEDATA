import {describe,expect,test} from 'vitest';
import {readCsv,detectDelimiter,sniffBinary,ImportFileError,MAX_ROWS} from '@/lib/import/csv';
import {suggestMapping,parseNumber,parseDirection,parseDateTime,detectDateOrder,convertWallTime,type Mapping} from '@/lib/import/fields';
import {mapRow,duplicateKey,isDuplicate,type ImportAccount,type MapOptions} from '@/lib/import/map-rows';
import {instrumentForSymbol} from '@/lib/instruments';

const enc=(s:string)=>new TextEncoder().encode(s);
const account:ImportAccount={id:'11111111-1111-4111-8111-111111111111',name:'FundedNext 146864',initialBalance:'5000',defaultRiskPercent:'0.01',currency:'USD'};
const other:ImportAccount={id:'22222222-2222-4222-8222-222222222222',name:'Maven 516908',initialBalance:'10000',defaultRiskPercent:null,currency:'USD'};
const resolveSymbol=(raw:string)=>{const i=instrumentForSymbol(raw);return i?{instrumentId:i.id,symbol:i.symbol}:null;};
const opts=(mapping:Mapping,extra:Partial<MapOptions>={}):MapOptions=>({mapping,accountId:account.id,accounts:[account,other],fromZone:'America/Mexico_City',toZone:'America/Mexico_City',dateOrder:'auto',resolveSymbol,...extra});

describe('CSV reading',()=>{
 test('commas, quotes with line breaks, BOM and blank lines',()=>{
  const t=readCsv(enc('﻿Date,Pair,Notes\r\n2026-11-24 09:31,GOLD,"Sweep, then ""FVG""\nentry"\r\n\r\n2026-11-25 10:00,EURUSD,\n'));
  expect(t.headers).toEqual(['Date','Pair','Notes']);
  expect(t.rows).toEqual([['2026-11-24 09:31','GOLD','Sweep, then "FVG"\nentry'],['2026-11-25 10:00','EURUSD','']]);
 });
 test('semicolons and tabs are detected; Windows-1252 text is read',()=>{
  expect(detectDelimiter('Fecha;Par;Resultado\n24/11/2026;GOLD;76,00\n')).toBe(';');
  expect(detectDelimiter('a\tb\tc\n1\t2\t3\n')).toBe('\t');
  const latin=new Uint8Array([...enc('Fecha;Direcci'),0xf3,...enc('n\n1;Compra\n')]);
  expect(readCsv(latin).headers).toEqual(['Fecha','Dirección']);
 });
 test('binary files are refused whatever their extension; limits are enforced',()=>{
  expect(sniffBinary(new Uint8Array([0x50,0x4b,3,4,1,2]))).toBe(true);
  expect(sniffBinary(enc('%PDF-1.7'))).toBe(true);
  expect(sniffBinary(new Uint8Array([0x4d,0x5a,0,0]))).toBe(true);
  expect(()=>readCsv(new Uint8Array([0x50,0x4b,3,4]))).toThrow(ImportFileError);
  const big='a,b\n'+'1,2\n'.repeat(MAX_ROWS+1);
  expect(()=>readCsv(enc(big))).toThrow(/up to 20,000 rows/);
 });
 test('empty and duplicate column names get usable names',()=>{
  expect(readCsv(enc('Notes,,Notes\n1,2,3\n')).headers).toEqual(['Notes','Column 2','Notes (2)']);
 });
});

describe('values',()=>{
 test('numbers as people write them',()=>{
  expect(parseNumber('$1,284.50')).toBe(1284.5);expect(parseNumber('(50.00)')).toBe(-50);expect(parseNumber('−109')).toBe(-109);
  expect(parseNumber('1.234,56')).toBe(1234.56);expect(parseNumber('76,00')).toBe(76);expect(parseNumber('+1.4R')).toBe(1.4);expect(parseNumber('-$50')).toBe(-50);
  expect(parseNumber('abc')).toBeNull();expect(parseNumber('')).toBeNull();
 });
 test('long, short, buy, sell, compra, venta',()=>{
  for(const v of ['Long','BUY','compra','b'])expect(parseDirection(v)).toBe('long');
  for(const v of ['Short','sell','Venta','S'])expect(parseDirection(v)).toBe('short');
  expect(parseDirection('maybe')).toBeNull();
 });
 test('dates in many formats; day/month order detected from the column',()=>{
  expect(parseDateTime('2026-11-24T09:31:00Z','auto')).toEqual({date:'2026-11-24',time:'09:31:00',offsetMinutes:0});
  expect(parseDateTime('11/24/2026 9:31 PM','auto')).toEqual({date:'2026-11-24',time:'21:31:00',offsetMinutes:null});
  expect(parseDateTime('24/11/2026 09:31','auto')?.date).toBe('2026-11-24');
  expect(parseDateTime('03/04/2026','dmy')?.date).toBe('2026-04-03');
  expect(parseDateTime('Nov 24, 2026 09:31','auto')?.date).toBe('2026-11-24');
  expect(parseDateTime('24 de nov de 2026','auto')?.date).toBe('2026-11-24');
  expect(parseDateTime('46350','auto')?.date).toBe('2026-11-24');
  expect(parseDateTime('2026-02-30','auto')).toBeNull();
  expect(detectDateOrder(['03/04/2026','25/04/2026'])).toEqual({order:'dmy',certain:true});
  expect(detectDateOrder(['03/04/2026','04/05/2026']).certain).toBe(false);
 });
 test('times move from the file’s time zone to the trader’s',()=>{
  expect(convertWallTime({date:'2026-11-24',time:'16:31:00',offsetMinutes:null},'Europe/London','America/Mexico_City')).toEqual({date:'2026-11-24',time:'10:31:00'});
  expect(convertWallTime({date:'2026-11-24',time:'02:00:00',offsetMinutes:0},'America/Mexico_City','America/Mexico_City')).toEqual({date:'2026-11-23',time:'20:00:00'});
 });
});

describe('column matching',()=>{
 const headers=['Date','Pair','Long/Short','Entry','SL','Lots','Result $','RR','Setup','Emotion','Page content','Files & media','Week','Cuenta'];
 const rows=[['2026-11-24 09:31','GOLD','Long','2634.10','2631.90','0.50','+76.00','1:3','London sweep','Calm','Waited for the sweep','https://i.example.com/a.png','W48','FundedNext 146864']];
 test('English and Spanish headers match automatically',()=>{
  const m=Object.fromEntries(suggestMapping(headers,rows).map(c=>[c.header,c.target]));
  expect(m).toMatchObject({Date:'openTime',Pair:'instrument','Long/Short':'direction',Entry:'entry',SL:'stop',Lots:'size','Result $':'netPnl',RR:'plannedRR',Setup:'setup',Emotion:'emotions','Page content':'notes','Files & media':'screenshots',Week:'ignore',Cuenta:'account'});
 });
 test('a "1:3" column is planned R:R and marked Check, never a result',()=>{
  const c=suggestMapping(['Fecha','Par','Resultado'],[['24/11/2026','GOLD','1:3'],['25/11/2026','EURUSD','1:2.5']]);
  expect(c[2]).toMatchObject({target:'plannedRR',status:'check',reason:'planned_rr'});
 });
 test('a remembered mapping wins over guesses',()=>{
  expect(suggestMapping(['Result $'],[['10']],{'Result $':'grossPnl'})[0]).toMatchObject({target:'grossPnl',status:'matched'});
 });
});

describe('row mapping',()=>{
 const headers=['Date','Pair','Side','Entry','SL','Lots','P&L','R','Notes','Shot','Account'];
 const mapping:Mapping={Date:'openTime',Pair:'instrument',Side:'direction',Entry:'entry',SL:'stop',Lots:'size','P&L':'netPnl',R:'rResult',Notes:'notes',Shot:'screenshots',Account:'account'};
 test('a complete row becomes a ready trade; R is recalculated from the stop, the file’s R kept only for reference',()=>{
  const r=mapRow(headers,['2026-11-24 09:31','GOLD','Long','2634.10','2631.90','0.50','+76.00','9.9','<b>Sweep</b> of Asia low','https://i.example.com/a.png',''],opts(mapping));
  expect(r.status).toBe('ready');
  expect(r.mapped.shared).toMatchObject({date:'2026-11-24',tradeTime:'09:31:00',symbol:'XAUUSD',instrumentId:'xauusd',direction:'long',entryPrice:'2634.1',stopPrice:'2631.9',notes:'Sweep of Asia low',evidenceUrl:'https://i.example.com/a.png'});
  // Risk = |2634.10 − 2631.90| × 0.50 lots × 100 = $110 → 0.022 of $5,000.
  expect(r.mapped.executions![0]).toMatchObject({accountId:account.id,riskPercent:'0.022',grossPnl:'76',commission:'0',lots:'0.5'});
  expect(r.mapped.preview).toMatchObject({pnl:76,r:0.69,rEstimated:false});
  expect(r.mapped.rImported).toBe(9.9);
 });
 test('no stop loss: R estimated with the default risk; flagged, not blocked',()=>{
  const r=mapRow(headers,['2026-11-24 09:31','EURUSD','Short','1.0841','','1','-50','','','',''],opts(mapping));
  expect(r.status).toBe('ready');expect(r.issues).toContain('no_stop');
  expect(r.mapped.preview).toMatchObject({pnl:-50,r:-1,rEstimated:true});
  expect(r.mapped.executions![0].riskPercent).toBeNull();
 });
 test('missing date, unknown instrument, missing side or result block the row',()=>{
  const r=mapRow(headers,['','FOO123','?','','','','','','','',''],opts(mapping));
  expect(r.status).toBe('needs_fix');
  expect(r.issues).toEqual(expect.arrayContaining(['missing_date','unknown_instrument','missing_direction','missing_result']));
  expect(r.mapped.shared).toBeUndefined();
 });
 test('values typed in the review fix a row',()=>{
  const r=mapRow(headers,['','FOO123','?','','','','','','','',''],opts(mapping,{resolveSymbol:s=>s==='US100'?{instrumentId:'us100',symbol:'US100'}:null}),{date:'2026-12-03',time:'08:05',symbol:'US100',direction:'long',netPnl:'52.5'});
  expect(r.status).toBe('ready');expect(r.mapped.preview).toMatchObject({date:'2026-12-03',symbol:'US100',side:'long',pnl:52.5});
 });
 test('an Account column sends the row to the matching account',()=>{
  const r=mapRow(headers,['2026-11-24 09:31','GOLD','Long','','','','10','','','','maven 516908'],opts(mapping));
  expect(r.mapped.executions![0].accountId).toBe(other.id);
 });
 test('exit price and size give the result when there is no P&L column',()=>{
  const r=mapRow(['Date','Pair','Side','Entry','Exit','Lots','Fees'],['2026-11-24 09:31','EURUSD','Long','1.0800','1.0850','1','7'],opts({Date:'openTime',Pair:'instrument',Side:'direction',Entry:'entry',Exit:'exit',Lots:'size',Fees:'commission'}));
  expect(r.mapped.preview.pnl).toBe(493);expect(r.mapped.executions![0]).toMatchObject({grossPnl:'500',commission:'7'});
 });
 test('only http(s) links are kept as screenshots; plain http is dropped',()=>{
  const r=mapRow(headers,['2026-11-24 09:31','GOLD','Long','','','','10','','','http://insecure.example/x.png https://ok.example/y.png javascript:alert(1)',''],opts(mapping));
  expect(r.mapped.shared).toMatchObject({evidenceUrl:'https://ok.example/y.png',additionalEvidenceUrls:[]});
 });
 test('duplicates: same account, instrument, size and open time within 60 seconds',()=>{
  const a=duplicateKey({accountId:'x',symbol:'XAUUSD',date:'2026-11-24',time:'09:31:00',size:'0.5'})!;
  expect(isDuplicate(a,duplicateKey({accountId:'x',symbol:'xauusd',date:'2026-11-24',time:'09:31:45',size:'0.50'})!)).toBe(true);
  expect(isDuplicate(a,duplicateKey({accountId:'x',symbol:'XAUUSD',date:'2026-11-24',time:'09:33:00',size:'0.5'})!)).toBe(false);
  expect(isDuplicate(a,duplicateKey({accountId:'y',symbol:'XAUUSD',date:'2026-11-24',time:'09:31:00',size:'0.5'})!)).toBe(false);
  expect(isDuplicate(a,duplicateKey({accountId:'x',symbol:'XAUUSD',date:'2026-11-24',time:'09:31:00',size:'1'})!)).toBe(false);
 });
});
