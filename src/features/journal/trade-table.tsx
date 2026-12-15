'use client';
import {Fragment,useState} from 'react';
import {ArrowUpRight,ChevronDown,ChevronRight} from 'lucide-react';
import {classify} from '@/lib/analytics/journal';
import {ideaOutcome} from '@/lib/analytics/multi-account';
import {signedMoney,number,formatR,formatDate} from '@/lib/format';
import {useLanguage} from '@/lib/i18n';
import type {Outcome,Trade,TradingAccount} from '@/types/trading';
import {AccountDot,AccountDots,fill} from '@/features/workspace/account-scope';
import {InstrumentIcon} from '@/components/instrument-icon';

/**
 * Journal table. With `accounts` it shows the account of each execution;
 * with `groups` (idea mode) executions of one idea are shown under one row.
 */
export function TradeTable({trades,band,currency,onSelect,compact=false,showContext=true,accounts,groups}:{trades:Trade[];band?:string;currency?:string;onSelect:(t:Trade)=>void;compact?:boolean;showContext?:boolean;accounts?:TradingAccount[];groups?:string[][]}){
 const {t}=useLanguage(),[open,setOpen]=useState<Record<string,boolean>>({});
 const accountOf=(trade:Trade)=>accounts?.find(a=>a.id===trade.accountId);
 const showAccount=Boolean(accounts&&accounts.length>1);
 const outcomeLabel=(outcome:Outcome)=>t(outcome==='breakeven'?'journal.breakEven':outcome==='open'?'journal.incomplete':outcome==='win'?'journal.win':'journal.loss');
 const byId=new Map(trades.map(trade=>[trade.id,trade]));
 const rows:Trade[][]=groups?groups.map(ids=>ids.flatMap(id=>byId.has(id)?[byId.get(id)!]:[])).filter(list=>list.length):trades.map(trade=>[trade]);
 const accountMap=new Map((accounts||[]).map(a=>[a.id,a]));
 const row=(trade:Trade,child=false)=>{
  const account=accountOf(trade),outcome=classify(trade.pnl,account?.breakEvenBand??band??'0'),money=account?.currency??currency??'USD';
  return <tr key={trade.id} className={child?'execution-row':undefined}><td className="operation-number">{child?'↳ ':''}#{String(trade.sequence).padStart(3,'0')}</td>
   {showAccount&&<td><span className="table-account"><AccountDot color={account?.color||'var(--text-faint)'}/>{account?.name||'—'}</span></td>}
   <td>{child?<span className="instrument-button static"><InstrumentIcon instrumentId={trade.instrumentId} symbol={trade.symbol} size={22}/><strong>{trade.symbol||t('journal.unspecified')}</strong></span>:<button className="instrument-button" onClick={()=>onSelect(trade)}><InstrumentIcon instrumentId={trade.instrumentId} symbol={trade.symbol}/><strong>{trade.symbol||t('journal.unspecified')}</strong></button>}</td>
   {!compact&&<td className="muted">{trade.date?formatDate(trade.date):t('journal.unspecified')}</td>}
   <td><span className={`outcome-badge ${outcome}`}><i/>{outcomeLabel(outcome)}</span></td>
   <td className={`numeric table-pnl ${trade.pnl===null?'muted':Number(trade.pnl)>=0?'positive':'negative'}`}>{trade.pnl===null?'—':signedMoney(Number(trade.pnl),money)}</td>
   <td className="numeric">{trade.rewardRisk===null?'—':`${formatR(Number(trade.rewardRisk),{signed:false})}`}</td>
   {!compact&&showContext&&<td className="muted">{trade.strategy||'—'}</td>}
   <td>{!child&&<button className="icon-button" onClick={()=>onSelect(trade)} aria-label={fill(t('journal.viewOperation'),{number:String(trade.sequence)})}><ArrowUpRight size={16}/></button>}</td></tr>;
 };
 return <div className="table-scroll" tabIndex={0} role="region" aria-label={t('journal.tableLabel')}><table><thead><tr><th>{t('journal.operation')}</th>{showAccount&&<th>{groups?t('ideas.accountsColumn'):t('ideas.account')}</th>}<th>{t('journal.instrument')}</th>{!compact&&<th>{t('journal.tradeDate')}</th>}<th>{t('journal.result')}</th><th className="numeric">{t('journal.netPnl')}</th><th className="numeric">{t('journal.plannedR')}</th>{!compact&&showContext&&<th>{t('journal.strategy')}</th>}<th><span className="sr-only">{t('journal.details')}</span></th></tr></thead><tbody>
  {rows.map(executions=>{
   if(executions.length===1)return row(executions[0]);
   const first=executions[0],key=first.ideaId,expanded=Boolean(open[key]),closed=executions.filter(e=>e.pnl!==null);
   const outcome:Outcome=closed.length?ideaOutcome(executions,accountMap):'open',total=closed.reduce((sum,e)=>sum+Number(e.pnl),0);
   return <Fragment key={key}><tr className="idea-row">
    <td className="operation-number"><button type="button" className="idea-toggle" aria-expanded={expanded} aria-label={t(expanded?'ideas.collapse':'ideas.expand')} onClick={()=>setOpen(c=>({...c,[key]:!expanded}))}>{expanded?<ChevronDown size={14}/>:<ChevronRight size={14}/>}</button></td>
    {showAccount&&<td><span className="table-account"><AccountDots ids={executions.map(e=>e.accountId)} accounts={accounts!}/>{fill(t('overview.accountsMany'),{count:executions.length})}</span></td>}
    <td><button className="instrument-button" onClick={()=>onSelect(first)}><InstrumentIcon instrumentId={first.instrumentId} symbol={first.symbol}/><strong>{first.symbol||t('journal.unspecified')}</strong></button></td>
    {!compact&&<td className="muted">{first.date?formatDate(first.date):t('journal.unspecified')}</td>}
    <td><span className={`outcome-badge ${outcome}`}><i/>{outcomeLabel(outcome)}</span></td>
    <td className={`numeric table-pnl ${!closed.length?'muted':total>=0?'positive':'negative'}`}>{closed.length?signedMoney(total,accountOf(first)?.currency??'USD'):'—'}</td>
    <td className="numeric">{first.rewardRisk===null?'—':`${formatR(Number(first.rewardRisk),{signed:false})}`}</td>
    {!compact&&showContext&&<td className="muted">{first.strategy||'—'}</td>}
    <td><button className="icon-button" onClick={()=>onSelect(first)} aria-label={fill(t('trade.openDetails'),{symbol:first.symbol||t('journal.unspecified')})}><ArrowUpRight size={16}/></button></td>
   </tr>{expanded&&executions.map(e=>row(e,true))}</Fragment>;
  })}
 </tbody></table></div>;
}
