/**
 * The "Download your journal as PDF" report: sections, options, page and size
 * estimates. Shared by the export window (live preview) and the server.
 */
import {z} from 'zod';

export const SECTIONS=['cover','overview','journal','details','calendar','statistics','sessions','funded','montecarlo'] as const;
export type SectionKey=typeof SECTIONS[number];
export const DEFAULT_SECTIONS:SectionKey[]=['cover','overview','journal','calendar','statistics'];
export type PeriodPreset='month'|'3months'|'year'|'custom';
export type ResultUnits='both'|'usd'|'r';
export type PageSize='letter'|'a4';
export type Look='light'|'dark';

/** Journal rows per page, and the statistics / funded pages. Used for estimates and by the renderer. */
export const JOURNAL_ROWS_PER_PAGE=26;
export const SYNC_PAGE_LIMIT=30;
export const MAX_DETAIL_TRADES=400;
export const MAX_SCREENSHOTS=160;

/** Counts the preview needs; the server returns them for the chosen period and accounts. */
export interface ReportCounts{units:number;trades:number;months:number;sessions:number;screenshots:number;fundedAccounts:number;hasSimulation:boolean}

/** Pages each section takes (a section without data still takes one page that says so). */
export function sectionPages(section:SectionKey,c:ReportCounts):number{
 switch(section){
  case 'cover':case 'overview':case 'montecarlo':return 1;
  case 'journal':return Math.max(1,Math.ceil(c.units/JOURNAL_ROWS_PER_PAGE));
  case 'details':return Math.max(1,Math.min(c.trades,MAX_DETAIL_TRADES));
  case 'calendar':return Math.max(1,c.months);
  case 'statistics':return c.units>12?2:1;
  case 'sessions':return Math.max(1,c.sessions);
  case 'funded':return Math.max(1,c.fundedAccounts);
 }
}
export function estimatePages(sections:readonly SectionKey[],c:ReportCounts){return sections.reduce((n,s)=>n+sectionPages(s,c),0);}
/** Rough file size in MB: text pages are small; screenshots dominate (about 250 KB each after downscaling). */
export function estimateMb(sections:readonly SectionKey[],c:ReportCounts,screenshots:boolean){
 const pages=estimatePages(sections,c),shots=sections.includes('details')&&screenshots?Math.min(c.screenshots,MAX_SCREENSHOTS):0;
 return Math.max(0.1,Math.round((0.05+pages*0.012+shots*0.25)*10)/10);
}
/** Small reports download right away; big ones (or with screenshots) are built in the background. */
export const runsInBackground=(pages:number,sections:readonly SectionKey[],screenshots:boolean)=>pages>SYNC_PAGE_LIMIT||(sections.includes('details')&&screenshots);

const iso=(d:Date)=>d.toISOString().slice(0,10);
/** Period for a preset, in the trader's local calendar. `today` is YYYY-MM-DD. */
export function presetRange(preset:Exclude<PeriodPreset,'custom'>,today:string):{from:string;to:string}{
 const [y,m,d]=today.split('-').map(Number);
 if(preset==='month')return {from:`${today.slice(0,7)}-01`,to:today};
 if(preset==='year')return {from:`${y}-01-01`,to:today};
 // Last 3 months: same day three months back, plus one day (Sep 9 – Dec 8).
 const back=new Date(Date.UTC(y,m-1-3,d));back.setUTCDate(back.getUTCDate()+1);
 return {from:iso(back),to:today};
}
/** Number of calendar months the period touches. */
export function monthsBetween(from:string,to:string){const [fy,fm]=from.split('-').map(Number),[ty,tm]=to.split('-').map(Number);return Math.max(1,(ty-fy)*12+(tm-fm)+1);}

/** Letter in the United States, Canada and Mexico (and a few others that use it); A4 elsewhere. */
export function defaultPageSize(locales:readonly string[]):PageSize{
 for(const l of locales){const region=/[-_]([A-Za-z]{2})\b/.exec(l)?.[1]?.toUpperCase();if(region)return ['US','CA','MX','PH','CL','CO','VE','GT','CR','PA','PR','SV','DO','NI'].includes(region)?'letter':'a4';}
 return 'a4';
}

/** TradeData_<start>-<end>_<year>.pdf, e.g. TradeData_Sep09-Dec08_2026.pdf */
export function reportFileName(from:string,to:string){
 const mon=(s:string)=>['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(s.slice(5,7))-1]+s.slice(8,10);
 return `TradeData_${mon(from)}-${mon(to)}_${to.slice(0,4)}.pdf`;
}

const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** The latest run of the old Monte Carlo page (before Dec 22), still accepted from older browser tabs. */
export const simulationSummarySchema=z.object({
 input:z.object({winProbability:z.number(),rewardRisk:z.number(),riskPercent:z.number(),target:z.number(),maxDrawdown:z.number(),accounts:z.number().int(),trades:z.number().int(),trailing:z.boolean(),initialBalance:z.number()}),
 passRate:z.number(),failRate:z.number(),unresolvedRate:z.number(),medianReturn:z.number(),meanReturn:z.number(),bestReturn:z.number(),worstReturn:z.number(),probabilityProfit:z.number(),maxDrawdown:z.number(),total:z.number().int(),
 paths:z.array(z.array(z.number().finite()).max(120)).max(40),ranAt:z.string().max(40).optional(),
});
export type SimulationSummary=z.infer<typeof simulationSummarySchema>;
/** The latest Simulador de fondeo run, as summarized by the browser (never stored on the server). No money: rates and % only. */
export const fundingSummarySchema=z.object({
 kind:z.literal('funding'),source:z.enum(['trades','manual']),sampleSize:z.number().int().min(0),
 winRate:z.number(),avgWinR:z.number(),avgLossR:z.number(),riskPct:z.number(),tradesPerDayAvg:z.number(),tradesPerDayMax:z.number(),
 phases:z.array(z.object({targetPct:z.number(),maxLossPct:z.number(),dailyLossPct:z.number().nullable(),drawdown:z.string().max(30),minDays:z.number().int(),maxDays:z.number().int().nullable()})).min(1).max(2),
 paths:z.number().int().positive(),pPass:z.number().min(0).max(1),ci:z.tuple([z.number(),z.number()]),
 reasons:z.object({daily:z.number().int(),max:z.number().int(),timeout:z.number().int(),unresolved:z.number().int()}),
 medianDaysToPass:z.number().nullable(),fan:z.array(z.object({day:z.number(),p5:z.number().finite(),p50:z.number().finite(),p95:z.number().finite()})).max(160),
 ranAt:z.string().max(40).optional(),
});
export type FundingSummary=z.infer<typeof fundingSummarySchema>;

export const reportOptionsSchema=z.object({
 scope:z.string().min(1).max(120),countBy:z.enum(['idea','execution']).default('idea'),
 from:day,to:day,
 sections:z.array(z.enum(SECTIONS)).min(1).max(SECTIONS.length).transform(list=>SECTIONS.filter(s=>list.includes(s))),
 screenshots:z.boolean().default(false),units:z.enum(['both','usd','r']).default('both'),pageSize:z.enum(['letter','a4']).default('letter'),look:z.enum(['light','dark']).default('light'),
 language:z.enum(['en','es']).default('en'),simulation:z.union([fundingSummarySchema,simulationSummarySchema]).nullable().optional(),
}).refine(o=>o.from<=o.to,'The start date must be before the end date.').refine(o=>monthsBetween(o.from,o.to)<=60,'Choose a period of up to 5 years.');
export type ReportOptions=z.infer<typeof reportOptionsSchema>;
