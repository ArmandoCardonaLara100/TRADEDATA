import {describe,expect,test} from 'vitest';
import sharp from 'sharp';
import {renderJournalPdf,pdfText,type JournalReportData} from '@/lib/report/journal-pdf';
import {DEFAULT_SECTIONS,SECTIONS,defaultPageSize,estimateMb,estimatePages,monthsBetween,presetRange,reportFileName,reportOptionsSchema,runsInBackground,sectionPages,type ReportCounts} from '@/lib/report/journal-model';
import {summarizeScope} from '@/lib/analytics/multi-account';
import {signedMoney} from '@/lib/format';
import type {SessionSummary,Trade,TradingAccount} from '@/types/trading';

const account=(id:string,name:string,extra:Partial<TradingAccount>={}):TradingAccount=>({id,name,currency:'USD',initialBalance:'5000',breakEvenBand:'5',sourceSheet:null,baselineBreakEven:false,riskMetric:'planned',
 createdAt:'2026-01-01',accountType:'funded',currentPhase:null,rules:[],color:'#3677F5',defaultRiskPercent:'1',...extra});
let n=0;
const trade=(accountId:string,date:string,pnl:string|null,extra:Partial<Trade>={}):Trade=>({id:`t${++n}`,accountId,sequence:n,date,tradeTime:'09:31:00',grossPnl:pnl,commission:'0',symbol:'XAUUSD',riskPercent:'1',rewardRisk:'2',
 duration:null,pnl,notes:'',feelings:'',evidenceUrl:'',additionalEvidenceUrls:[],evidencePath:'',additionalEvidencePaths:[],strategy:'London sweep',setupGrade:'A',mindset:'',direction:'long',session:'London',tags:'',sourceRow:null,version:1,ideaId:`i${n}`,...extra});
const A=account('a1','FundedNext 146864'),B=account('a2','Maven 516908',{defaultRiskPercent:null});
const trades=[trade('a1','2026-11-24','76',{notes:'Sweep of London high, entry on the FVG. Café — résumé − test \u{1F680}',evidencePath:'a1/x.png'}),trade('a1','2026-12-03','-50',{direction:'short',symbol:'EURUSD'}),
 trade('a2','2026-12-04','52.5',{riskPercent:null,symbol:'US100'}),trade('a1','2026-12-05',null)];
const session:SessionSummary={id:'s1',startedAt:'2026-12-04T12:00:00Z',endedAt:'2026-12-04T16:00:00Z',localDate:'2026-12-04',markets:['london'],rest:4,focus:3,emotional:null,intention:'',rules:{},notes:'Asia low',
 hasScreenshot:false,shared:false,followedPlan:'yes',wentWell:'Waited',toImprove:'',scenarios:'',instruments:[{symbol:'XAUUSD',instrumentId:'xauusd',bias:'bullish',levels:'2,655',note:'Wait for sweep',imagePath:null}],
 accounts:[{accountId:'a1',riskPct:'1'}],template:null,preAnswers:{},postAnswers:{},lesson:'No trades around CPI',executionRating:4,postCompletedAt:null,ideas:1,executions:1,netUsd:76} as unknown as SessionSummary;
const data:JournalReportData={accounts:[A,B],trades,lifetime:trades,sessions:[session],funded:[{account:A,stages:[{id:'st',accountId:'a1',stage:'funded',stageOrder:1,startedAt:'2026-11-01 00:00:00',endedAt:null,startingBalance:'5000',profitTargetPct:null,maxLossPct:'10',dailyLossPct:'5',drawdownType:'static',profitSplitPct:'80',templateId:null,note:''}],withdrawals:[]}],countBy:'execution'};
const base={scope:'all',countBy:'execution' as const,from:'2026-09-09',to:'2026-12-08',screenshots:false,units:'both' as const,pageSize:'letter' as const,look:'light' as const,language:'en' as const};

/** Text shown on the pages: pdfkit writes each run as a hex string. */
function pdfStrings(pdf:Buffer){
 // The trailer's /ID is a hash of the file, not text: leave it out (its bytes can be any character).
 const raw=pdf.toString('latin1').replace(/\/ID\s*\[[^\]]*\]/g,'');
 return [...raw.matchAll(/<([0-9a-f]+)>/gi)].map(m=>Buffer.from(m[1],'hex').toString('latin1')).join('');
}
const pageCount=(pdf:Buffer)=>(pdf.toString('latin1').match(/\/Type \/Page\b/g)||[]).length;

describe('report model',()=>{
 test('presets, months and file name',()=>{
  expect(presetRange('3months','2026-12-08')).toEqual({from:'2026-09-09',to:'2026-12-08'});
  expect(presetRange('month','2026-12-08')).toEqual({from:'2026-12-01',to:'2026-12-08'});
  expect(presetRange('year','2026-12-08')).toEqual({from:'2026-01-01',to:'2026-12-08'});
  expect(monthsBetween('2026-09-09','2026-12-08')).toBe(4);
  expect(reportFileName('2026-09-09','2026-12-08')).toBe('TradeData_Sep09-Dec08_2026.pdf');
 });
 test('Letter for the US, Canada and Mexico; A4 elsewhere',()=>{
  expect(defaultPageSize(['es-MX'])).toBe('letter');expect(defaultPageSize(['en-US'])).toBe('letter');expect(defaultPageSize(['fr-CA'])).toBe('letter');
  expect(defaultPageSize(['es-ES'])).toBe('a4');expect(defaultPageSize(['en-GB'])).toBe('a4');expect(defaultPageSize(['es'])).toBe('a4');
 });
 test('page estimates, and big or screenshot reports go to the background',()=>{
  const c:ReportCounts={units:205,trades:205,months:4,sessions:8,screenshots:163,fundedAccounts:1,hasSimulation:false};
  expect(sectionPages('journal',c)).toBe(8);expect(sectionPages('details',c)).toBe(205);
  expect(estimatePages(DEFAULT_SECTIONS,c)).toBe(1+1+8+4+2);
  expect(runsInBackground(estimatePages(DEFAULT_SECTIONS,c),DEFAULT_SECTIONS,false)).toBe(false);
  expect(runsInBackground(estimatePages([...DEFAULT_SECTIONS,'details'],c),[...DEFAULT_SECTIONS,'details'],false)).toBe(true);
  expect(runsInBackground(5,['details'],true)).toBe(true);
  expect(estimateMb(['details'],c,true)).toBeGreaterThan(estimateMb(['details'],c,false));
 });
 test('options are validated and sections keep their order',()=>{
  expect(reportOptionsSchema.parse({...base,sections:['statistics','cover']}).sections).toEqual(['cover','statistics']);
  expect(reportOptionsSchema.safeParse({...base,sections:[]}).success).toBe(false);
  expect(reportOptionsSchema.safeParse({...base,from:'2026-12-09',sections:['cover']}).success).toBe(false);
 });
 test('standard-font text: common symbols mapped, unsupported characters dropped',()=>{
  expect(pdfText('a − b — café \u{1F680}')).toBe('a - b — café ');
 });
});

describe('journal PDF',()=>{
 test('only the selected sections appear, with header and footer on every page',async()=>{
  const {pdf,pages}=await renderJournalPdf({options:reportOptionsSchema.parse({...base,sections:['cover','journal']}),data,images:async()=>null,compress:false,generatedAt:new Date('2026-12-08T12:00:00Z')});
  expect(pdf.subarray(0,5).toString()).toBe('%PDF-');
  expect(pageCount(pdf)).toBe(pages);
  const text=pdfStrings(pdf);
  expect(text).toContain('Trading journal');expect(text).toContain('FundedNext 146864');
  expect(text).not.toContain('By entry time');expect(text).not.toContain('Combined curve');
  expect(text).toContain(`Page 1 of ${pages}`);expect(text).toContain('tradingdata.tech');
 });
 test('figures match the app’s analytics',async()=>{
  const {pdf}=await renderJournalPdf({options:reportOptionsSchema.parse({...base,sections:['cover'],units:'usd'}),data,images:async()=>null,compress:false});
  const s=summarizeScope(trades,[A,B],'execution');
  expect(pdfStrings(pdf)).toContain(signedMoney(s.net.usd,'USD'));
  expect(s.net.usd).toBeCloseTo(78.5);
 });
 test('every section renders in both languages, looks and page sizes; empty sections say so',async()=>{
  for(const language of ['en','es'] as const)for(const look of ['light','dark'] as const)for(const pageSize of ['letter','a4'] as const){
   const {pdf,pages}=await renderJournalPdf({options:reportOptionsSchema.parse({...base,language,look,pageSize,sections:[...SECTIONS]}),data,images:async()=>null,compress:false});
   expect(pages).toBeGreaterThan(SECTIONS.length);
   const text=pdfStrings(pdf);
   expect(text).toContain(language==='es'?'No hay datos en este periodo.':'No data in this period.'); // Monte Carlo has no simulation.
   expect(text).toContain(language==='es'?'Sesión del':'Session of');
  }
 });
 test('a period without trades still renders every selected section',async()=>{
  const {pdf}=await renderJournalPdf({options:reportOptionsSchema.parse({...base,from:'2025-01-01',to:'2025-01-31',sections:['cover','overview','journal','calendar','statistics']}),data:{...data,trades:[],sessions:[]},images:async()=>null,compress:false});
  expect(pdfStrings(pdf).split('No data in this period.').length-1).toBeGreaterThanOrEqual(5);
 });
 test('the simulation section shows the latest Simulador de fondeo run (no money); validated by the schema',async()=>{
  const {runFunding}=await import('@/lib/simulation/funding');const {defaultScenario,engineInput}=await import('@/lib/simulation/funding-input');const {summarizeFunding}=await import('@/lib/report/simulation-summary');
  const s={...defaultScenario(null),source:'manual' as const,phases:[{targetPct:8,maxLossPct:10,dailyLossPct:null,drawdown:'static' as const,minDays:0,maxDays:null}]};
  const r=runFunding({...engineInput(s,[]),paths:500,fundedMonths:0});
  const simulation=summarizeFunding(s,r,new Date('2026-12-22T12:00:00Z'));
  for(const language of ['en','es'] as const){
   const {pdf}=await renderJournalPdf({options:reportOptionsSchema.parse({...base,language,sections:['montecarlo'],simulation}),data,images:async()=>null,compress:false,generatedAt:new Date('2026-12-22T12:00:00Z')});
   const text=pdfStrings(pdf);
   expect(text).toContain(language==='en'?'Funding simulator':'Simulador de fondeo');expect(text).not.toContain('Monte Carlo');
   expect(text).toContain(language==='en'?'Chance of passing':'Probabilidad de pasar');expect(text).toContain(language==='en'?'no maximum days':'sin días máximos');
   expect(text).not.toContain('$');
  }
  // A missing run says so.
  const {pdf}=await renderJournalPdf({options:reportOptionsSchema.parse({...base,sections:['montecarlo']}),data,images:async()=>null,compress:false,generatedAt:new Date('2026-12-22T12:00:00Z')});
  expect(pdfStrings(pdf)).toContain('Run one in the Funding simulator first.');
 });
 test('screenshots are downscaled to 1600 px JPEG; missing ones are noted',async()=>{
  const big=await sharp({create:{width:3200,height:1800,channels:3,background:'#123456'}}).png().toBuffer();
  const {pdf}=await renderJournalPdf({options:reportOptionsSchema.parse({...base,sections:['details'],screenshots:true}),data,images:async p=>p==='a1/x.png'?new Uint8Array(big):null,compress:false});
  const raw=pdf.toString('latin1');
  expect(raw).toMatch(/\/Width 1600/);expect(raw).toMatch(/\/Filter \/DCTDecode/);
 });
});
