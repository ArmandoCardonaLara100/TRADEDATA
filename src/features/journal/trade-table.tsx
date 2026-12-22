'use client';
import {Fragment,useState} from 'react';
import {ArrowUpRight,ChevronDown,ChevronRight,NotebookPen,Share2} from 'lucide-react';
import {classify} from '@/lib/analytics/journal';
import {executionR,ideaOutcome} from '@/lib/analytics/multi-account';
import {rSource} from '@/lib/analytics/r-multiple';
import {signedMoney,formatR,formatDate,percent} from '@/lib/format';
import {useLanguage} from '@/lib/i18n';
import type {Outcome,Trade,TradingAccount} from '@/types/trading';
import {AccountDot,AccountDots,fill} from '@/features/workspace/account-scope';
import {useWorkspace} from '@/features/workspace/context';
import {InstrumentIcon} from '@/components/instrument-icon';
import {InfoTip} from '@/components/info-tip';

const hasEvidence=(t:Trade)=>Boolean(t.evidenceUrl||t.evidencePath||(t.additionalEvidenceUrls||[]).some(Boolean)||(t.additionalEvidencePaths||[]).some(Boolean));

/** Realized R with the "est." tag when it uses the account's default risk (no stop, no recorded risk). */
export function RealizedR({r,estimated,risk}:{r:number|null;estimated:boolean;risk:string|null}){
 const {t}=useLanguage();
 if(r===null)return <span className="muted">—</span>;
 return <span className={`realized-r ${r>0?'positive':r<0?'negative':''}`}>{formatR(r)}{estimated&&<InfoTip className="r-est" label={fill(t('r.estTip'),{risk:risk??'—'})} text={fill(t('r.estTip'),{risk:risk??'—'})} trigger={t('r.est')}/>}</span>;
}

/**
 * Journal table: #, date, instrument, direction, result, net P&L, realized R, setup, notes/screenshots.
 * With `accounts` it shows the account of each execution; with `groups` (count by trade) the executions
 * of one trade sit under one row, whose R is the average of its accounts' R. `compact` (Resumen) keeps
 * the essentials.
 */
export function TradeTable({trades,band,currency,onSelect,onShare,compact=false,accounts,groups}:{trades:Trade[];band?:string;currency?:string;onSelect:(t:Trade)=>void;onShare?:(t:Trade)=>void;compact?:boolean;showContext?:boolean;accounts?:TradingAccount[];groups?:string[][]}){
 const {t}=useLanguage(),ws=useWorkspace(),[open,setOpen]=useState<Record<string,boolean>>({});
 const all=accounts?.length?accounts:ws.accounts;
 const accountOf=(trade:Trade)=>all.find(a=>a.id===trade.accountId);
 const showAccount=Boolean(accounts&&accounts.length>1);
 const outcomeLabel=(outcome:Outcome)=>t(outcome==='breakeven'?'journal.breakEven':outcome==='open'?'journal.incomplete':outcome==='win'?'journal.win':'journal.loss');
 const byId=new Map(trades.map(trade=>[trade.id,trade]));
 const rows:Trade[][]=groups?groups.map(ids=>ids.flatMap(id=>byId.has(id)?[byId.get(id)!]:[])).filter(list=>list.length):trades.map(trade=>[trade]);
 const accountMap=new Map(all.map(a=>[a.id,a]));
 const rOf=(executions:Trade[])=>{
  const closed=executions.filter(e=>e.pnl!==null),rs=closed.flatMap(e=>{const a=accountOf(e);const r=a?executionR(e,a):null;return r===null?[]:[r];});
  const estimated=closed.some(e=>{const a=accountOf(e);return a?rSource(e,a)==='default':false;});
  const a=accountOf(executions[0]),risk=a?.defaultRiskPercent?percent(Number(a.defaultRiskPercent)*100):null;
  return {r:rs.length?rs.reduce((x,y)=>x+y,0)/rs.length:null,estimated,risk};
 };
 const direction=(trade:Trade)=>trade.direction?<span className={`direction-chip ${trade.direction}`}>{t(`journal.${trade.direction}`)}</span>:<span className="muted">—</span>;
 const notes=(executions:Trade[])=>executions.some(e=>e.notes?.trim()||hasEvidence(e))
  ?<button type="button" className="icon-button notes-button" onClick={()=>onSelect(executions[0])} aria-label={fill(t('journal.notesOf'),{number:String(executions[0].sequence)})} title={t('journal.notesColumn')}><NotebookPen size={15}/></button>:null;
 const row=(trade:Trade,child=false)=>{
  const account=accountOf(trade),outcome=classify(trade.pnl,account?.breakEvenBand??band??'0'),money=account?.currency??currency??'USD',r=rOf([trade]);
  return <tr key={trade.id} className={child?'execution-row':undefined}><td className="operation-number col-num">{child?'↳ ':''}#{String(trade.sequence).padStart(3,'0')}</td>
   {showAccount&&<td><span className="table-account"><AccountDot color={account?.color||'var(--text-faint)'}/>{account?.name||'—'}</span></td>}
   {!compact&&<td className="muted nowrap col-date">{trade.date?formatDate(trade.date):t('journal.unspecified')}</td>}
   <td>{child?<span className="instrument-button static"><InstrumentIcon instrumentId={trade.instrumentId} symbol={trade.symbol} size={22}/><strong>{trade.symbol||t('journal.unspecified')}</strong></span>:<button className="instrument-button" onClick={()=>onSelect(trade)}><InstrumentIcon instrumentId={trade.instrumentId} symbol={trade.symbol}/><span className="instrument-cell"><strong>{trade.symbol||t('journal.unspecified')}</strong>{!compact&&trade.date&&<small className="mobile-date">{formatDate(trade.date)}</small>}</span></button>}</td>
   {!compact&&<td className="col-dir">{direction(trade)}</td>}
   <td><span className={`outcome-badge ${outcome}`}><i/>{outcomeLabel(outcome)}</span></td>
   <td className={`numeric table-pnl ${trade.pnl===null?'muted':Number(trade.pnl)>0?'positive':Number(trade.pnl)<0?'negative':''}`}>{trade.pnl===null?'—':signedMoney(Number(trade.pnl),money)}</td>
   <td className="numeric"><RealizedR {...r}/></td>
   {!compact&&<td className="muted col-setup">{trade.strategy||'—'}</td>}
   {!compact&&<td className="col-notes">{!child&&notes([trade])}</td>}
   <td className="col-open">{!child&&<span className="row-actions">{onShare&&<button className="icon-button" onClick={()=>onShare(trade)} aria-label={fill(t('journal.shareOperation'),{number:String(trade.sequence)})} title={t('share.title')}><Share2 size={15}/></button>}<button className="icon-button" onClick={()=>onSelect(trade)} aria-label={fill(t('journal.viewOperation'),{number:String(trade.sequence)})}><ArrowUpRight size={16}/></button></span>}</td></tr>;
 };
 return <div className="table-scroll" tabIndex={0} role="region" aria-label={t('journal.tableLabel')}><table className="journal-table"><thead><tr><th className="col-num">#</th>{showAccount&&<th>{groups?t('ideas.accountsColumn'):t('ideas.account')}</th>}{!compact&&<th className="col-date">{t('journal.dateColumn')}</th>}<th>{t('journal.instrument')}</th>{!compact&&<th className="col-dir">{t('journal.directionColumn')}</th>}<th>{t('journal.result')}</th><th className="numeric">{t('journal.netPnl')}</th><th className="numeric">{t('journal.realizedRColumn')}</th>{!compact&&<th className="col-setup">{t('journal.setupColumn')}</th>}{!compact&&<th className="col-notes"><span className="sr-only">{t('journal.notesColumn')}</span></th>}<th className="col-open"><span className="sr-only">{t('journal.details')}</span></th></tr></thead><tbody>
  {rows.map(executions=>{
   if(executions.length===1)return row(executions[0]);
   const first=executions[0],key=first.ideaId,expanded=Boolean(open[key]),closed=executions.filter(e=>e.pnl!==null);
   const outcome:Outcome=closed.length?ideaOutcome(executions,accountMap):'open',total=closed.reduce((sum,e)=>sum+Number(e.pnl),0);
   return <Fragment key={key}><tr className="idea-row">
    <td className="operation-number col-num"><button type="button" className="idea-toggle" aria-expanded={expanded} aria-label={t(expanded?'ideas.collapse':'ideas.expand')} onClick={()=>setOpen(c=>({...c,[key]:!expanded}))}>{expanded?<ChevronDown size={14}/>:<ChevronRight size={14}/>}</button></td>
    {showAccount&&<td><span className="table-account"><AccountDots ids={executions.map(e=>e.accountId)} accounts={accounts!}/>{fill(t('overview.accountsMany'),{count:executions.length})}</span></td>}
    {!compact&&<td className="muted nowrap col-date">{first.date?formatDate(first.date):t('journal.unspecified')}</td>}
    <td><button className="instrument-button" onClick={()=>onSelect(first)}><InstrumentIcon instrumentId={first.instrumentId} symbol={first.symbol}/><strong>{first.symbol||t('journal.unspecified')}</strong></button></td>
    {!compact&&<td className="col-dir">{direction(first)}</td>}
    <td><span className={`outcome-badge ${outcome}`}><i/>{outcomeLabel(outcome)}</span></td>
    <td className={`numeric table-pnl ${!closed.length?'muted':total>0?'positive':total<0?'negative':''}`}>{closed.length?signedMoney(total,accountOf(first)?.currency??'USD'):'—'}</td>
    <td className="numeric"><RealizedR {...rOf(executions)}/></td>
    {!compact&&<td className="muted col-setup">{first.strategy||'—'}</td>}
    {!compact&&<td className="col-notes">{notes(executions)}</td>}
    <td className="col-open"><button className="icon-button" onClick={()=>onSelect(first)} aria-label={fill(t('trade.openDetails'),{symbol:first.symbol||t('journal.unspecified')})}><ArrowUpRight size={16}/></button></td>
   </tr>{expanded&&executions.map(e=>row(e,true))}</Fragment>;
  })}
 </tbody></table></div>;
}

/** Placeholder rows while the first page loads (never "0 of 0" before the data is in). */
export function TradeTableSkeleton({rows=6}:{rows?:number}){
 const {t}=useLanguage();
 return <div className="table-scroll" aria-busy="true" aria-label={t('journal.loadingTrades')} role="status"><table className="journal-table skeleton-table"><tbody>
  {Array.from({length:rows},(_,i)=><tr key={i}>{[28,76,96,52,72,70,56,90,20].map((w,j)=><td key={j}><span className="skeleton" style={{width:w}}/></td>)}</tr>)}
 </tbody></table></div>;
}
