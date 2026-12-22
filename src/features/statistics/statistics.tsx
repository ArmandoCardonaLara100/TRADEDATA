'use client';
import Link from 'next/link';
import {useEffect,useMemo,useRef,useState,type KeyboardEvent} from 'react';
import {DrawdownChart,MonthlyChart,PnlChart,RCurveChart} from '@/components/charts';
import {Empty,PageHeading,Panel} from '@/components/ui';
import {InfoTip} from '@/components/info-tip';
import {money,number,percent,signedMoney,formatR} from '@/lib/format';
import {useWorkspace} from '@/features/workspace/context';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {AccountRulesSummary,accountTypeKey} from '@/features/workspace/account-rules-summary';
import {useAnalyticsView} from '@/lib/analytics/client';
import {ScopeBar,fill,useScopeLabel} from '@/features/workspace/account-scope';
import {useGuide} from '@/features/guide/guide';
import {api,message} from '@/lib/client';
import {localTradeDate} from '@/lib/trade-date';
import type {InsightUnit} from '@/lib/analytics/what-works';
import {weekday} from '@/lib/analytics/what-works';
import {WEEKDAY_KEYS,breakdown,heatmap,hourOf,insights,marketSession,rCurve,type BreakdownRow,type MarketSession} from '@/lib/analytics/breakdown';

type Tab='summary'|'instrument'|'time'|'setup'|'risk';
const TABS:Tab[]=['summary','instrument','time','setup','risk'];

/** A metric's name with its (i): one definition and one example, from metric-messages (same text everywhere). */
function MetricName({id}:{id:string}){
 const {t}=useLanguage(),k=(s:string)=>`${id}.${s}` as MessageKey;
 return <>{t(k('label'))}<InfoTip label={t(k('label'))} text={t(k('tip'))} example={t(k('example'))}/></>;
}
function StatList({title,rows}:{title:string;rows:[string,string,string?][]}){
 return <Panel title={title}><dl className="stat-list">{rows.map(([id,value,tone])=><div key={id}><dt><MetricName id={id}/></dt><dd className={tone}>{value}</dd></div>)}</dl><div style={{height:12}}/></Panel>;
}
const tone=(v:number|null|undefined)=>v===null||v===undefined?undefined:v>0?'positive':v<0?'negative':undefined;

type SortKey='key'|'trades'|'winRate'|'pnl'|'averageR'|'totalR'|'profitFactor';
/** Sortable breakdown (instrument, setup, direction, session): same columns and definitions everywhere. */
function BreakdownTable({rows,keyLabel,currency,label}:{rows:BreakdownRow[];keyLabel:string;currency:string;label?:(key:string)=>string}){
 const {t}=useLanguage(),[sort,setSort]=useState<{key:SortKey;desc:boolean}>({key:'trades',desc:true});
 if(!rows.length)return <p className="table-status">{t('stats.noData')}</p>;
 const value=(r:BreakdownRow,k:SortKey)=>k==='key'?(label?label(r.key):r.key):r[k];
 const sorted=[...rows].sort((a,b)=>{const x=value(a,sort.key),y=value(b,sort.key);const n=typeof x==='string'||typeof y==='string'?String(x??'').localeCompare(String(y??'')):(x as number??-Infinity)-(y as number??-Infinity);return sort.desc?-n:n;});
 const maxPnl=Math.max(...rows.map(r=>Math.abs(r.pnl)),1);
 const cols:[SortKey,string|null][]=[['key',null],['trades','col.trades'],['winRate','col.winRate'],['pnl','col.pnl'],['averageR','col.averageR'],['totalR','col.totalR'],['profitFactor','col.profitFactor']];
 const head=(k:SortKey,id:string|null)=>{const name=id?t(`${id}.label` as MessageKey):keyLabel,active=sort.key===k;
  return <th key={k} className={k==='key'?undefined:'numeric'} aria-sort={active?(sort.desc?'descending':'ascending'):'none'}>
   <button type="button" className="sort-button" aria-label={fill(t('stats.sort'),{column:name})} onClick={()=>setSort(s=>({key:k,desc:s.key===k?!s.desc:k!=='key'}))}>{name}{active?(sort.desc?' ↓':' ↑'):''}</button>
   {id&&<InfoTip label={name} text={t(`${id}.tip` as MessageKey)} example={t(`${id}.example` as MessageKey)}/>}</th>;};
 return <div className="table-scroll" tabIndex={0} role="region" aria-label={keyLabel}><table className="breakdown-table"><thead><tr>{cols.map(([k,id])=>head(k,id))}</tr></thead><tbody>
  {sorted.map(r=><tr key={r.key}><th scope="row">{label?label(r.key):r.key}</th><td className="numeric">{r.trades}</td><td className="numeric">{r.winRate===null?'—':percent(r.winRate*100)}</td>
   <td className="numeric"><span className="pnl-cell"><span className={`pnl-bar ${r.pnl>=0?'up':'down'}`} style={{width:`${Math.round(Math.abs(r.pnl)/maxPnl*100)}%`}} aria-hidden="true"/><span className={tone(r.pnl)}>{signedMoney(r.pnl,currency)}</span></span></td>
   <td className={`numeric ${tone(r.averageR)??''}`}>{formatR(r.averageR)}</td><td className={`numeric ${tone(r.totalR)??''}`}>{formatR(r.totalR)}</td><td className="numeric">{r.profitFactor===null?'—':number(r.profitFactor,2,2)}</td></tr>)}
 </tbody></table></div>;
}

export function Statistics(){
 useAnalyticsView('statistics','statistics_viewed');
 const {account,analytics:a,scopedAccounts,overview,scopeQuery,period,countBy,stage,timezone}=useWorkspace() as ReturnType<typeof useWorkspace>&{timezone?:string},{t}=useLanguage(),scopeLabel=useScopeLabel(),multi=scopedAccounts.length>1;
 const guide=useGuide(),[tab,setTab]=useState<Tab>(guide?.guide.statsTab??'summary'),tabRefs=useRef<(HTMLButtonElement|null)[]>([]);
 const choose=(next:Tab)=>{setTab(next);guide?.update({statsTab:next});};
 const onTabKey=(e:KeyboardEvent,index:number)=>{const dir=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;if(!dir)return;e.preventDefault();const next=(index+dir+TABS.length)%TABS.length;choose(TABS[next]);tabRefs.current[next]?.focus();};
 // The trades behind every tab: same scope, period and phase as the account selector and the period control.
 const [units,setUnits]=useState<InsightUnit[]|null>(null),[error,setError]=useState('');
 useEffect(()=>{if(!account)return;const abort=new AbortController();setUnits(null);setError('');
  api<{units:InsightUnit[]}>(`/api/insights?${scopeQuery}&period=${period}&countBy=${countBy}&today=${localTradeDate()}${stage?`&stage=${stage}`:''}`,{signal:abort.signal}).then(r=>setUnits(r.units)).catch(e=>{if(!abort.signal.aborted)setError(message(e));});
  return ()=>abort.abort();},[account,scopeQuery,period,countBy,stage]);
 const list=useMemo(()=>units??[],[units]);
 const zone=timezone||Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';
 if(!account||!a)return <><PageHeading eyebrow={t('page.statisticsEyebrow')} title={t('page.statisticsTitle')}/><Panel tour="page-empty"><Empty title={t('statistics.noData')} description={t('statistics.noDataText')} action={<Link href="/dashboard" className="button primary">{t('statistics.openOverview')}</Link>}/></Panel></>;
 const cur=account.currency,cash=(v:number|null)=>money(v,cur),band=Number(account.breakEvenBand);
 const dayName=(k:string)=>t(`works.day.${k}` as MessageKey),sessionName=(k:string)=>t(`stats.session.${k}` as MessageKey),dirName=(k:string)=>t(`journal.${k}` as MessageKey);
 const loading=<p className="table-status" role="status">{t('common.loading')}</p>;

 const summary=<>
  <Panel title={t('stats.works')} className="works-panel">{units===null?loading:<WorksList units={list}/>}</Panel>
  <div className="stat-grid two">
   <StatList title={t('stats.results')} rows={[
    ['metric.net',signedMoney(a.netProfit,cur),tone(a.netProfit)],['metric.grossProfit',cash(a.grossProfit),'positive'],['metric.grossLoss',cash(-a.grossLoss),a.grossLoss?'negative':undefined],
    ['metric.profitFactor',a.profitFactor===null?'—':number(a.profitFactor,2,2)],['metric.expectancy',a.expectancy===null?'—':signedMoney(a.expectancy,cur),tone(a.expectancy)],['metric.averageR',formatR(a.averageR),tone(a.averageR)],
    ['metric.averageWin',cash(a.averageWin),'positive'],['metric.averageLoss',cash(a.averageLoss),'negative'],['metric.payoff',a.payoffRatio===null?'—':number(a.payoffRatio,2,2)],
    ['metric.bestTrade',a.largestWin===null?'—':signedMoney(a.largestWin,cur),'positive'],['metric.worstTrade',a.largestLoss===null?'—':signedMoney(a.largestLoss,cur),'negative']]}/>
   <StatList title={t('stats.consistency')} rows={[
    ['metric.winRate',percent(a.winRate*100)],['metric.longestWin',number(a.maxWinStreak,0)],['metric.longestLoss',number(a.maxLossStreak,0)],
    ['metric.averageWinStreak',a.averageWinStreak===null?'—':number(a.averageWinStreak,1,1)],['metric.averageLossStreak',a.averageLossStreak===null?'—':number(a.averageLossStreak,1,1)],
    ['metric.totalR',formatR(a.totalR),tone(a.totalR)],['metric.maxDrawdown',percent(a.maxDrawdown),tone(a.maxDrawdown)],['metric.recovery',a.recoveryFactor===null?'—':number(a.recoveryFactor,2,2)],
    ...(a.averageDuration!==null?[['metric.duration',`${number(a.averageDuration,0)} ${t('journal.minutesShort')}`] as [string,string]]:[])]}/>
  </div>
  {!multi&&<AccountRulesSummary account={account} roi={overview?.breakdown[0]?.target?.reachedPct??a.roi}/>}
  <Panel title={t('statistics.monthly')} description={t('statistics.monthlyText')}>{a.monthly.length?<MonthlyChart data={a.monthly} currency={cur}/>:<Empty title={t('statistics.datesTitle')} description={t('statistics.datesText')}/>}</Panel>
  <Reconciliation/>
 </>;

 // Monday–Friday always; Saturday and Sunday only when they have trades (never hidden).
 const weekdayRows=breakdown(list,u=>weekday(u.date)).sort((x,y)=>WEEKDAY_KEYS.indexOf(x.key as never)-WEEKDAY_KEYS.indexOf(y.key as never));
 const maxDay=Math.max(...weekdayRows.map(r=>Math.abs(r.pnl)),1);
 const sessionRows=breakdown(list,u=>marketSession(u,zone)).sort((x,y)=>['asia','london','new_york'].indexOf(x.key)-['asia','london','new_york'].indexOf(y.key));
 const cells=heatmap(list),hours=[...new Set(list.map(hourOf).filter((h):h is number=>h!==null))].sort((x,y)=>x-y);
 const hourRange=hours.length?Array.from({length:hours[hours.length-1]-hours[0]+1},(_,i)=>hours[0]+i):[];
 const days=WEEKDAY_KEYS.filter(d=>['mon','tue','wed','thu','fri'].includes(d)||[...cells.keys()].some(k=>k.startsWith(`${d}:`)));
 const untimed=list.filter(u=>!u.time).length;

 const time=<>
  <Panel title={<MetricName id="metric.weekday"/> as unknown as string}>{units===null?loading:<ul className="weekday-bars">{WEEKDAY_KEYS.filter(d=>!['sat','sun'].includes(d)||weekdayRows.some(r=>r.key===d)).map(d=>{const r=weekdayRows.find(x=>x.key===d);
   return <li key={d}><span className="weekday-name">{dayName(d)}</span><span className="weekday-track">{r&&<span className={`weekday-bar ${r.pnl>=0?'up':'down'}`} style={{width:`${Math.round(Math.abs(r.pnl)/maxDay*100)}%`}}/>}</span><span className={`weekday-value ${tone(r?.pnl)??''}`}>{r?`${signedMoney(r.pnl,cur)} · ${fill(t('insight.sample'),{count:r.trades})}`:'—'}</span></li>;})}</ul>}</Panel>
  <Panel title={t('stats.sessions')} description={t('stats.sessionRule')}>{units===null?loading:<BreakdownTable rows={sessionRows} keyLabel={t('col.key.session')} currency={cur} label={sessionName}/>}</Panel>
  <Panel title={<MetricName id="metric.heatmap"/> as unknown as string} description={t('stats.heatmapLegend')}>{units===null?loading:!hourRange.length?<p className="table-status">{t('stats.noData')}</p>:
   <div className="table-scroll" tabIndex={0} role="region" aria-label={t('stats.heatmap')}><table className="heatmap"><thead><tr><th/>{hourRange.map(h=><th key={h} scope="col">{String(h).padStart(2,'0')}</th>)}</tr></thead><tbody>
    {days.map(d=><tr key={d}><th scope="row">{dayName(d)}</th>{hourRange.map(h=>{const c=cells.get(`${d}:${h}`);
     if(!c)return <td key={h} className="empty"/>;
     const text=fill(t('stats.heatmapCell'),{day:dayName(d),hour:String(h).padStart(2,'0'),r:formatR(c.averageR),count:c.trades});
     return <td key={h} className={c.averageR===null?'neutral':c.averageR>0?'up':c.averageR<0?'down':'neutral'} title={text} aria-label={text}>{c.averageR===null?'—':formatR(c.averageR)}</td>;})}</tr>)}
   </tbody></table></div>}</Panel>
  {untimed>0&&<p className="table-status">{t('stats.noTime')}</p>}
 </>;

 const curve=rCurve(list);
 const risk=<>
  <Panel title={<MetricName id="metric.rCurve"/> as unknown as string}>{units===null?loading:curve.length?<RCurveChart points={curve} label={t('stats.rCurve')}/>:<p className="table-status">{t('stats.noData')}</p>}</Panel>
  <div className="two-column">
   <Panel title={<MetricName id="metric.maxDrawdown"/> as unknown as string} description={t('statistics.drawdownText')}><DrawdownChart data={a.equity}/></Panel>
   <Panel title={t('statistics.resultsChart')} description={t('statistics.resultsChartText')}><PnlChart data={a.equity} currency={cur}/></Panel>
  </div>
  <Panel title={<MetricName id="metric.streak"/> as unknown as string}>{units===null?loading:<ol className="streak-dots">{list.map((u,i)=>{const result=t(u.outcome==='win'?'journal.win':u.outcome==='loss'?'journal.loss':'journal.breakEven');
   return <li key={u.key} className={u.outcome} title={fill(t('stats.streakDot'),{n:String(i+1),result})}><span className="sr-only">{fill(t('stats.streakDot'),{n:String(i+1),result})}</span><span aria-hidden="true">{u.outcome==='win'?'+':u.outcome==='loss'?'−':'='}</span></li>;})}</ol>}</Panel>
 </>;

 const panels:Record<Tab,React.ReactNode>={summary,
  instrument:<><Panel title={t('stats.tab.instrument')}>{units===null?loading:<BreakdownTable rows={breakdown(list,u=>u.symbol||null)} keyLabel={t('col.key.instrument')} currency={cur}/>}</Panel>
   <Panel title={t('stats.byDirection')}>{units===null?loading:<BreakdownTable rows={breakdown(list,u=>u.direction||null)} keyLabel={t('col.key.direction')} currency={cur} label={dirName}/>}</Panel></>,
  time,
  setup:<Panel title={t('stats.tab.setup')}>{units===null?loading:<BreakdownTable rows={breakdown(list,u=>u.setup||null,'—')} keyLabel={t('col.key.setup')} currency={cur} label={k=>k==='—'?t('stats.unclassified'):k}/>}</Panel>,
  risk};

 return <>
  <PageHeading eyebrow={t('page.statisticsEyebrow')} title={t('page.statisticsTitle')} description={`${multi?scopeLabel:account.name} · ${fill(t('statistics.closed'),{count:a.total})}`}/>
  <ScopeBar units={false} stage/>
  {multi?<div className="account-context"><span>{fill(t('statistics.combinedCapital'),{value:cash(overview?.summary.capital??null)})}</span><span>{fill(t('statistics.closed'),{count:a.total})}</span><span>{t('statistics.scopeBand')}</span></div>:<div className="account-context"><span className="context-label"><span className="status-dot"/>{account.name}</span><span>{t(accountTypeKey(account.accountType))}</span><span>{fill(t('statistics.closed'),{count:a.total})}</span><span>{fill(t('statistics.band'),{value:cash(band)})}</span></div>}
  <div className="stats-tabs" role="tablist" aria-label={t('stats.tabs')} data-tour="stats-metrics">{TABS.map((k,i)=><button key={k} ref={el=>{tabRefs.current[i]=el;}} type="button" role="tab" id={`stats-tab-${k}`} aria-selected={tab===k} aria-controls={`stats-panel-${k}`} tabIndex={tab===k?0:-1} className={tab===k?'selected':''} onClick={()=>choose(k)} onKeyDown={e=>onTabKey(e,i)}>{t(`stats.tab.${k}` as MessageKey)}</button>)}</div>
  {error&&<p className="error-message" role="alert">{error}</p>}
  <div role="tabpanel" id={`stats-panel-${tab}`} aria-labelledby={`stats-tab-${tab}`} className="stats-panel" data-tour="stats-grid">{panels[tab]}</div>
 </>;
}

/** "Lo que te funciona": up to three facts from the trades in view, each with its sample. */
function WorksList({units}:{units:InsightUnit[]}){
 const {t}=useLanguage(),items=insights(units);
 if(!items.length)return <p className="table-status">{t('insight.none')}</p>;
 return <ul className="works-list">{items.map(i=>{
  const text=i.kind==='direction'?fill(t(i.direction==='short'?'insight.short':'insight.long'),{subject:i.subject,wins:i.wins,losses:i.losses})
   :fill(t(i.kind==='bestInstrument'?'insight.bestInstrument':'insight.bestSetup'),{subject:i.subject,r:formatR(i.averageR)});
  return <li key={`${i.kind}-${i.subject}`}><p>{text}</p><span className="works-sample">{fill(t('insight.sample'),{count:i.trades})}</span>{i.small&&<span className="works-small">{t('insight.small')}</span>}</li>;})}</ul>;
}

/** The existing reconciliation table and methodology notes, kept on the Resumen tab. */
function Reconciliation(){
 const {account,analytics:a,scopedAccounts}=useWorkspace(),{t}=useLanguage(),multi=scopedAccounts.length>1;
 if(!account||!a)return null;
 const cash=(v:number|null)=>money(v,account.currency),band=Number(account.breakEvenBand);
 const rows:[string,string,string][]=[
  [t('statistics.accountBalance'),cash(a.balance),t('statistics.startingPlus')],[t('statistics.totalGrossResult'),cash(a.totalGrossResult),t('statistics.grossBeforeCommission')],
  [t('statistics.totalCommissions'),cash(a.totalCommissions),t('statistics.commissionSum')],[t('statistics.totalNet'),cash(a.netProfit),t('statistics.sumResults')],
  [t('statistics.return'),percent(a.roi),t('statistics.netDivide')],[t('statistics.winRate'),percent(a.winRate*100),t('statistics.breakEvenExcluded')],
  [t('journal.breakEven'),String(a.worksheetBreakEvenCount),t('statistics.baselineIncluded')],
 ];
 return <><Panel className="section-gap" title={t('statistics.reconciliation')} description={t('statistics.reconciliationText')}><div className="panel-body"><table className="statistics-table"><thead><tr><th>{t('statistics.measure')}</th><th>{t('statistics.value')}</th><th>{t('statistics.basis')}</th></tr></thead><tbody>{rows.map(([l,v,b])=><tr key={l}><td>{l}</td><td>{v}</td><td>{b}</td></tr>)}</tbody></table>{!multi&&account.baselineBreakEven&&<p className="disclosure-note">{t('statistics.baselineNote')}</p>}</div></Panel>
  <details className="panel methodology"><summary>{t('statistics.methodology')}</summary><ul>{([['statistics.method1',multi?t('statistics.scopeBand'):fill(t('statistics.method1'),{positive:cash(band),negative:cash(-band)})],...['statistics.method2','statistics.method3','statistics.method4','statistics.method5','statistics.method6','statistics.method7'].map(key=>[key,t(key as MessageKey)])] as [string,string][]).map(([key,text])=><li key={key}>{text}</li>)}</ul></details></>;
}
export type {MarketSession};
