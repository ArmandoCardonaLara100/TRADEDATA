import {D} from '../calculations/decimal';
import {chronological,ideaOutcome,summarizeScope} from './multi-account';
import type {Trade,TradingAccount} from '@/types/trading';

/** Daily rules of a trading session. Every rule can be switched off for the day. */
export interface SessionRules {
 maxTrades:{enabled:boolean;value:number};
 riskPct:{enabled:boolean;value:number};
 newsBufferMin:{enabled:boolean;value:number};
 stopAfterLosses:{enabled:boolean;value:number};
 allowedSetups:{enabled:boolean;value:string[]};
}
export const DEFAULT_RULES:SessionRules={
 maxTrades:{enabled:true,value:2},riskPct:{enabled:true,value:0.5},newsBufferMin:{enabled:true,value:15},
 stopAfterLosses:{enabled:true,value:2},allowedSetups:{enabled:false,value:[]},
};
const clamp=(value:unknown,min:number,max:number,fallback:number)=>{const n=Number(value);return Number.isFinite(n)?Math.min(max,Math.max(min,n)):fallback;};
/** Read rules stored as JSON, filling gaps with defaults and clamping values. */
export function normalizeRules(raw:unknown):SessionRules{
 const r=(raw&&typeof raw==='object'?raw:{}) as Record<string,{enabled?:unknown;value?:unknown}|undefined>;
 const flag=(key:keyof SessionRules)=>typeof r[key]?.enabled==='boolean'?Boolean(r[key]!.enabled):DEFAULT_RULES[key].enabled;
 return {
  maxTrades:{enabled:flag('maxTrades'),value:Math.round(clamp(r.maxTrades?.value,1,50,DEFAULT_RULES.maxTrades.value))},
  riskPct:{enabled:flag('riskPct'),value:clamp(r.riskPct?.value,0.01,10,DEFAULT_RULES.riskPct.value)},
  newsBufferMin:{enabled:flag('newsBufferMin'),value:Math.round(clamp(r.newsBufferMin?.value,1,240,DEFAULT_RULES.newsBufferMin.value))},
  stopAfterLosses:{enabled:flag('stopAfterLosses'),value:Math.round(clamp(r.stopAfterLosses?.value,1,20,DEFAULT_RULES.stopAfterLosses.value))},
  allowedSetups:{enabled:flag('allowedSetups'),value:Array.isArray(r.allowedSetups?.value)?(r.allowedSetups!.value as unknown[]).map(String).map(s=>s.trim()).filter(Boolean).slice(0,20):[]},
 };
}

/** Upper-case letters and digits only: "gbp/usd.r" → "GBPUSDR"; broker suffixes after a dot are dropped. */
export function normalizeSymbol(symbol:string){return symbol.split('.')[0].toUpperCase().replace(/[^A-Z0-9]/g,'');}
/**
 * Value of a 1.0 price move for 1 standard lot, in USD, when it can be known
 * without a price feed. Anything else needs the user's broker value once.
 */
export function defaultPointValue(symbol:string,entry?:number|null):number|null{
 const s=normalizeSymbol(symbol);
 if(s==='XAUUSD')return 100;
 if(s==='XAGUSD')return 5000;
 if(/^(EUR|GBP|AUD|NZD)USD$/.test(s))return 100000;
 if(/^USD(JPY|CAD|CHF)$/.test(s))return entry&&entry>0?100000/entry:null;
 return null;
}

export type Direction='long'|'short';
/** Planned reward:risk; null when the levels don't match the direction. */
export function plannedRewardRisk(direction:Direction,entry:number,stop:number,target:number|null){
 if(!(entry>0&&stop>0))return null;
 if(direction==='long'?stop>=entry:stop<=entry)return null;
 if(target===null||!(target>0))return null;
 if(direction==='long'?target<=entry:target>=entry)return null;
 return new D(target).minus(entry).abs().div(new D(entry).minus(stop).abs()).toNumber();
}

/**
 * Lots that risk at most `riskAmount` with the stop at `stop`, rounded down to
 * the lot step. Zero when even one step would risk more.
 */
export function suggestLots(riskAmount:number,entry:number,stop:number,pointValue:number,lotStep=0.01){
 const distance=new D(entry).minus(stop).abs();
 if(!(riskAmount>0)||distance.isZero()||!(pointValue>0)||!(lotStep>0))return {lots:0,risk:0};
 const raw=new D(riskAmount).div(distance.times(pointValue));
 const lots=raw.div(lotStep).floor().times(lotStep);
 return {lots:lots.toNumber(),risk:lots.times(distance).times(pointValue).toNumber()};
}
export function riskOfLots(lots:number,entry:number,stop:number,pointValue:number){
 return new D(lots).times(new D(entry).minus(stop).abs()).times(pointValue).toNumber();
}

export type SessionResult='open'|'win'|'loss'|'breakeven';
/** Gross result of one execution from the planned levels: target on a win, stop on a loss. */
export function resultAmount(result:SessionResult,lots:number,entry:number,stop:number,target:number|null,pointValue:number){
 if(result==='open')return null;
 if(result==='breakeven')return 0;
 if(result==='loss')return -riskOfLots(lots,entry,stop,pointValue);
 if(target===null)return null;
 return new D(lots).times(new D(target).minus(entry).abs()).times(pointValue).toNumber();
}

export type RuleViolation={rule:'maxTrades'|'stopAfterLosses'|'allowedSetups'|'riskPct'|'newsBuffer'|'dailyMaxLoss'|'maxLossPct';detail:string};
/** Where the session stands against its rules. Counts are by idea (one decision = one trade). */
export function sessionStatus(trades:Trade[],accounts:TradingAccount[],rules:SessionRules,riskBase:Map<string,number>){
 const byId=new Map(accounts.map(a=>[a.id,a])),own=trades.filter(t=>byId.has(t.accountId));
 const ideas=new Map<string,Trade[]>();
 for(const t of [...own].sort(chronological)){const list=ideas.get(t.ideaId)||[];list.push(t);ideas.set(t.ideaId,list);}
 const ordered=[...ideas.values()];
 let consecutiveLosses=0;
 for(const executions of ordered){
  if(executions.every(t=>t.pnl===null))continue;
  consecutiveLosses=ideaOutcome(executions,byId)==='loss'?consecutiveLosses+1:0;
 }
 const violations:RuleViolation[]=[];
 if(rules.maxTrades.enabled&&ordered.length>rules.maxTrades.value)violations.push({rule:'maxTrades',detail:`${ordered.length}/${rules.maxTrades.value}`});
 if(rules.stopAfterLosses.enabled&&consecutiveLosses>=rules.stopAfterLosses.value)violations.push({rule:'stopAfterLosses',detail:String(consecutiveLosses)});
 if(rules.allowedSetups.enabled&&rules.allowedSetups.value.length){
  const allowed=new Set(rules.allowedSetups.value.map(s=>s.toLowerCase()));
  for(const executions of ordered)if(!allowed.has(executions[0].strategy.toLowerCase()))violations.push({rule:'allowedSetups',detail:executions[0].strategy||'—'});
 }
 if(rules.riskPct.enabled)for(const t of own){
  const base=riskBase.get(t.accountId),limit=base?base*rules.riskPct.value/100:null,risk=t.riskPercent?Number(byId.get(t.accountId)!.initialBalance)*Number(t.riskPercent):null;
  if(limit!==null&&risk!==null&&risk>limit*1.001)violations.push({rule:'riskPct',detail:`${byId.get(t.accountId)!.name}: ${risk.toFixed(2)}`});
 }
 return {
  ideas:ordered.length,remaining:rules.maxTrades.enabled?Math.max(0,rules.maxTrades.value-ordered.length):null,
  consecutiveLosses,shouldStop:violations.some(v=>v.rule==='stopAfterLosses')||(rules.maxTrades.enabled&&ordered.length>=rules.maxTrades.value),
  violations,summary:summarizeScope(own,accounts.filter(a=>own.some(t=>t.accountId===a.id)),'idea'),
 };
}
