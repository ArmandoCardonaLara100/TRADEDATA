import {describe,expect,test,vi} from 'vitest';
vi.mock('server-only',()=>({}));
import {profileStats} from '@/lib/server/repository';
import {scopedAnalytics} from '@/lib/analytics/multi-account';
import type {Trade,TradingAccount} from '@/types/trading';

const account={id:'acc',name:'X',currency:'USD',initialBalance:'5000',breakEvenBand:'5',baselineBreakEven:false,riskMetric:'planned',defaultRiskPercent:'0.01',rules:[],accountType:'demo',currentPhase:null,color:'#000',createdAt:'',sourceSheet:null} as unknown as TradingAccount;
let seq=0;
const tr=(date:string,pnl:string|null):Trade=>({id:`t${++seq}`,ideaId:`i${seq}`,accountId:'acc',sequence:seq,date,tradeTime:'09:00',symbol:'XAUUSD',pnl,grossPnl:pnl,commission:'0',riskPercent:null,rewardRisk:null,duration:5,notes:'',feelings:'',strategy:'',direction:'long',session:'',tags:[],setupGrade:'',mindset:''} as unknown as Trade);
const trades=[tr('2026-01-10','100'),tr('2026-06-02','-50'),tr('2026-10-01','150'),tr('2026-11-15','2'),tr('2026-12-01','-50'),tr('2026-12-05',null)];

describe('verified profile statistics (spec 4.2.2)',()=>{
 test('only the enabled metrics, no money by default, same numbers as Resumen',()=>{
  const out=profileStats(trades,account,{period:'all',metrics:['trades','win_rate','avg_r'],showMoney:false},'2026-12-22');
  const a=scopedAnalytics(trades,[account],'idea');
  expect(Object.keys(out).sort()).toEqual(['averageR','closed','currency','period','trades','winRate']);
  expect(out).toMatchObject({trades:a.total,winRate:a.winRate,averageR:a.averageR});
  expect(out).not.toHaveProperty('netProfit');expect(out).not.toHaveProperty('maxDrawdownPct');
 });
 test('breakeven inside the band counts as breakeven; open trades are not counted; each trade once',()=>{
  const out=profileStats(trades,account,{period:'all',metrics:['trades','win_rate','profit_factor','max_drawdown'],showMoney:true},'2026-12-22');
  // 5 closed (one +2 is breakeven with a 5 band), 1 open.
  expect(out.trades).toBe(5);expect(out.winRate).toBeCloseTo(2/4,10);expect(out.netProfit).toBe(152);
  expect(out.profitFactor).toBeCloseTo(252/100,10);
 });
 test('period: last 3 months starts from the equity before it; R curve is cumulative',()=>{
  const out=profileStats(trades,account,{period:'3m',metrics:['trades','max_drawdown','r_curve'],showMoney:false},'2026-12-22');
  const inView=trades.filter(t=>t.date!>='2026-09-22');
  const a=scopedAnalytics(inView,[account],'idea',5000+100-50);
  expect(out.trades).toBe(a.total);expect(out.maxDrawdownPct).toBe(a.maxDrawdown);
  // R = pnl ÷ (5 000 × 1 %): +3, +0.04, −1.
  expect(out.rCurve).toEqual([0,3,3.04,2.04]);
 });
});
