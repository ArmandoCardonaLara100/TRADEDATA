'use client';
import {useCallback,useEffect,useMemo,useState} from 'react';
import Link from 'next/link';
import {ArrowLeft,ChevronLeft,ChevronRight,ExternalLink,Eye,Lock} from 'lucide-react';
import {Button,Empty,ErrorMessage,Field,Metric,Modal,Panel} from '@/components/ui';
import {EquityChart,PnlChart,SymbolChart} from '@/components/charts';
import {InstrumentLabel} from '@/components/instrument-icon';
import {api,message} from '@/lib/client';
import {money,number,percent,signedMoney,formatR,formatDate} from '@/lib/format';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {aggregateCalendarDays} from '@/lib/analytics/calendar';
import {classify} from '@/lib/analytics/journal';
import {chronological,executionR,latestIdeas,scopedAnalytics,summarizeScope} from '@/lib/analytics/multi-account';
import {defaultScenario,rSample} from '@/lib/simulation/funding-input';
import {runFunding,type FailReason} from '@/lib/simulation/funding';
import {FanChart} from '@/features/simulator/funding-simulator';
import {EVIDENCE_SLOTS,evidencePathForSlot} from '@/lib/evidence';
import {useWorkspace} from '@/features/workspace/context';
import {AccountDot,fill} from '@/features/workspace/account-scope';
import {TradeTable} from '@/features/journal/trade-table';
import {EvidenceImage} from '@/features/journal/evidence-image';
import {PremarketSummary,useDayLabel} from '@/features/session/session-history';
import type {Trade,TradingAccount,TradingSession} from '@/types/trading';

export const FRIEND_MODULES=['overview','journal','statistics','calendar','monte_carlo','sessions'] as const;
export type FriendModule=typeof FRIEND_MODULES[number];
type Person={id:string;name:string;username:string|null};
type Perms=Record<string,boolean>;
type FriendEntry={id:string;user:Person;theirs:Perms;pendingRequest:{id:string;modules:string[];createdAt:string}|null};
type Dataset={user:Person;module:FriendModule;amounts:boolean;accounts:TradingAccount[];trades:Trade[];sessions?:TradingSession[]};
const moduleLabel=(m:FriendModule)=>`friendView.module.${m}` as MessageKey;

/**
 * A friend's profile, read only. Each module is fetched separately and the
 * database refuses modules the friend has not shared; locked modules offer an
 * access request instead.
 */
export function FriendProfilePage({friendId}:{friendId:string}){
 const {t}=useLanguage(),{notify}=useWorkspace();
 const [entry,setEntry]=useState<FriendEntry|null|undefined>(undefined),[module,setModule]=useState<FriendModule>('overview'),[requesting,setRequesting]=useState(false),[error,setError]=useState('');
 const load=useCallback(async()=>{try{const o=await api<{friends:FriendEntry[]}>('/api/friends');const found=o.friends.find(f=>f.user.id===friendId)??null;setEntry(found);
  if(found){const first=FRIEND_MODULES.find(m=>found.theirs[m]);const requested=new URLSearchParams(window.location.search).get('module') as FriendModule|null;setModule(requested&&FRIEND_MODULES.includes(requested)?requested:first??'overview');}}catch(e){setError(message(e));setEntry(null);}},[friendId]);
 useEffect(()=>{void load();},[load]);
 if(entry===undefined)return <p className="table-status" role="status">{t('common.loading')}</p>;
 if(!entry)return <Panel><Empty title={t('friends.selectFriend')} description={error} action={<Link className="button primary" href="/friends">{t('friendView.back')}</Link>}/></Panel>;
 const name=entry.user.name,allowed=entry.theirs[module];
 const locked=FRIEND_MODULES.filter(m=>!entry.theirs[m]);
 async function cancel(){if(!entry?.pendingRequest)return;try{await api(`/api/friends/access/${entry.pendingRequest.id}`,{method:'PATCH',body:JSON.stringify({action:'cancel'})});notify(t('friendView.cancelled'));await load();}catch(e){setError(message(e));}}
 return <>
  <div className="friend-banner">
   <Link href="/friends" className="icon-button" aria-label={t('friendView.back')}><ArrowLeft size={18}/></Link>
   <span className="avatar large">{(name||'?').split(/\s+/).map(w=>w[0]).join('').slice(0,2).toUpperCase()}</span>
   <div><span className="eyebrow">{t('friendView.readOnly').toUpperCase()}</span><h1>{fill(t('friendView.viewing'),{name})}</h1><p>{entry.user.username?`@${entry.user.username} · `:''}{fill(t('friendView.readOnlyText'),{name})}</p></div>
   <span className="read-only-chip"><Eye size={14}/>{t('friendView.readOnly')}</span>
  </div>
  <ErrorMessage error={error}/>
  <div className="friend-tabs" role="tablist" aria-label={fill(t('friendView.viewing'),{name})}>
   {FRIEND_MODULES.map(m=><button key={m} type="button" role="tab" aria-selected={module===m} className={`${module===m?'selected':''} ${entry.theirs[m]?'':'locked'}`} onClick={()=>setModule(m)}>{!entry.theirs[m]&&<Lock size={12}/>}{t(moduleLabel(m))}</button>)}
  </div>
  {entry.pendingRequest&&<div className="pending-request"><span>{fill(t('friendView.pending'),{date:formatDate(entry.pendingRequest.createdAt)})} · {entry.pendingRequest.modules.map(m=>t(moduleLabel(m as FriendModule))).join(', ')}</span><Button variant="ghost" onClick={()=>void cancel()}>{t('friendView.cancelRequest')}</Button></div>}
  {allowed?<ModuleView key={module} friendId={friendId} module={module} name={name}/>:
   <Panel><Empty icon={<Lock size={24}/>} title={fill(t('friendView.locked'),{name})} description={fill(t('friendView.lockedText'),{name})} action={!entry.pendingRequest?<Button onClick={()=>setRequesting(true)}>{t('friendView.request')}</Button>:undefined}/></Panel>}
  {requesting&&<RequestAccess friendId={friendId} name={name} locked={locked} initial={module} onClose={()=>setRequesting(false)} onSent={()=>{setRequesting(false);notify(t('friendView.sent'));void load();}}/>}
 </>;
}

function RequestAccess({friendId,name,locked,initial,onClose,onSent}:{friendId:string;name:string;locked:FriendModule[];initial:FriendModule;onClose:()=>void;onSent:()=>void}){
 const {t}=useLanguage(),[chosen,setChosen]=useState<FriendModule[]>(locked.includes(initial)?[initial]:[]),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function send(){setBusy(true);setError('');try{await api(`/api/friends/${friendId}/access`,{method:'POST',body:JSON.stringify({modules:chosen,message:note})});onSent();}catch(e){setError(message(e));}finally{setBusy(false);}}
 return <Modal open onOpenChange={v=>{if(!v)onClose();}} title={fill(t('friendView.requestTitle'),{name})} description={fill(t('friendView.requestText'),{name})}>
  <div className="form-stack"><ErrorMessage error={error}/>
   <div className="module-checks">{locked.map(m=><label key={m} className={`module-check ${chosen.includes(m)?'on':''}`}><input type="checkbox" checked={chosen.includes(m)} onChange={()=>setChosen(c=>c.includes(m)?c.filter(x=>x!==m):[...c,m])}/>{t(moduleLabel(m))}</label>)}</div>
   <Field label={t('friendView.requestMessage')}><input maxLength={300} placeholder={t('friendView.requestMessagePlaceholder')} value={note} onChange={e=>setNote(e.target.value)}/></Field>
   <div className="dialog-actions"><Button variant="secondary" onClick={onClose}>{t('app.cancel')}</Button><Button loading={busy} disabled={!chosen.length} onClick={()=>void send()}>{t('friendView.send')}</Button></div>
  </div>
 </Modal>;
}

function ModuleView({friendId,module,name}:{friendId:string;module:FriendModule;name:string}){
 const {t}=useLanguage(),[data,setData]=useState<Dataset|null>(null),[error,setError]=useState('');
 useEffect(()=>{const abort=new AbortController();api<Dataset>(`/api/friends/${friendId}/data?module=${module}`,{signal:abort.signal}).then(setData).catch(e=>{if(!abort.signal.aborted)setError(message(e)||t('friendView.loadError'));});return ()=>abort.abort();},[friendId,module,t]);
 if(error)return <ErrorMessage error={error}/>;
 if(!data)return <p className="table-status" role="status">{t('common.loading')}</p>;
 const note=!data.amounts&&module!=='sessions'?<p className="friend-amounts-note">{t('friendView.amountsHidden')}</p>:null;
 if(module!=='sessions'&&!data.trades.some(tr=>tr.pnl!==null)&&module!=='journal')return <>{note}<Panel><Empty title={t('friendView.noData')} description=""/></Panel></>;
 return <>{note}
  {module==='overview'&&<FriendOverview data={data}/>}
  {module==='journal'&&<FriendJournal data={data} friendId={friendId}/>}
  {module==='statistics'&&<FriendStatistics data={data}/>}
  {module==='calendar'&&<FriendCalendar data={data}/>}
  {module==='monte_carlo'&&<FriendFundingSim data={data} name={name}/>}
  {module==='sessions'&&<FriendSessions data={data} friendId={friendId}/>}
 </>;
}

const currencyOf=(data:Dataset)=>data.accounts[0]?.currency||'USD';

function FriendOverview({data}:{data:Dataset}){
 const {t}=useLanguage(),summary=useMemo(()=>summarizeScope(data.trades,data.accounts,'idea'),[data]);
 const analytics=useMemo(()=>data.accounts.length?scopedAnalytics(data.trades,data.accounts,'idea'):null,[data]),latest=useMemo(()=>latestIdeas(data.trades,data.accounts,8),[data]);
 const currency=currencyOf(data),byId=new Map(data.accounts.map(a=>[a.id,a]));
 return <>
  <div className="metric-grid">
   <Metric label={t('statistics.netResult')} value={signedMoney(summary.net.usd,currency)} tone={summary.net.usd>=0?'positive':'negative'} detail={summary.net.r===null?undefined:`${formatR(summary.net.r)}`}/>
   <Metric label={t('statistics.winRate')} value={summary.winRate===null?'—':percent(summary.winRate*100,1)} detail={`${summary.wins}W · ${summary.losses}L`}/>
   <Metric label={t('statistics.profitFactor')} value={summary.profitFactor===null?'—':number(summary.profitFactor)}/>
   <Metric label={t('statistics.expectancy')} value={summary.expectancy.r===null?'—':`${formatR(summary.expectancy.r)}`} detail={`${summary.units} ${t('friendView.trades').toLowerCase()}`}/>
  </div>
  {analytics&&<Panel title={t('friendView.curve')}><EquityChart data={analytics.equity} currency={currency} growth={currency==='PCT'}/></Panel>}
  <Panel className="section-gap" title={t('friendView.latest')}><ul className="idea-list">{latest.map(idea=><li key={idea.ideaId}>
   <div><strong className="inline-instrument"><InstrumentLabel symbol={idea.symbol} size={18}/></strong><small>{[idea.date,idea.strategy].filter(Boolean).join(' · ')} {idea.accountIds.map(id=><AccountDot key={id} color={byId.get(id)?.color||''}/>)}</small></div>
   <div className="idea-result"><strong className={(idea.r??idea.usd??0)>=0?'positive':'negative'}>{idea.r===null?'—':`${formatR(idea.r)}`}</strong><small>{idea.usd===null?'—':signedMoney(idea.usd,currency)}</small></div>
  </li>)}</ul></Panel>
 </>;
}

function FriendJournal({data,friendId}:{data:Dataset;friendId:string}){
 const {t}=useLanguage(),[selected,setSelected]=useState<Trade|null>(null),[page,setPage]=useState(1);
 const ordered=useMemo(()=>[...data.trades].sort((x,y)=>chronological(y,x)),[data.trades]);
 const groups=useMemo(()=>{const map=new Map<string,string[]>();for(const tr of ordered)map.set(tr.ideaId,[...(map.get(tr.ideaId)||[]),tr.id]);return [...map.values()];},[ordered]);
 const pageGroups=groups.slice((page-1)*20,page*20),ids=new Set(pageGroups.flat()),pages=Math.max(1,Math.ceil(groups.length/20));
 if(!groups.length)return <Panel><Empty title={t('friendView.noData')} description=""/></Panel>;
 return <Panel>
  <TradeTable trades={ordered.filter(tr=>ids.has(tr.id))} groups={data.accounts.length>1?pageGroups:undefined} accounts={data.accounts} band={data.accounts[0]?.breakEvenBand} currency={currencyOf(data)} onSelect={setSelected}/>
  <div className="table-footer"><span>{fill(t('ideas.ideaCount'),{count:groups.length})}</span><div className="pagination"><button className="icon-button" aria-label={t('journal.previousPage')} disabled={page===1} onClick={()=>setPage(page-1)}><ChevronLeft size={17}/></button><span>{fill(t('journal.page'),{page:String(page),pages:String(pages)})}</span><button className="icon-button" aria-label={t('journal.nextPage')} disabled={page>=pages} onClick={()=>setPage(page+1)}><ChevronRight size={17}/></button></div></div>
  {selected&&<FriendTradeDetails trade={selected} data={data} friendId={friendId} onClose={()=>setSelected(null)}/>}
 </Panel>;
}

const evidenceKeys=['journal.evidence.direction','journal.evidence.context','journal.evidence.narrative','journal.evidence.modelEntry'] as const;
const trimPrice=(v:string)=>v.includes('.')?v.replace(/0+$/,'').replace(/\.$/,''):v;

function FriendTradeDetails({trade,data,friendId,onClose}:{trade:Trade;data:Dataset;friendId:string;onClose:()=>void}){
 const {t}=useLanguage(),byId=new Map(data.accounts.map(a=>[a.id,a])),account=byId.get(trade.accountId)!;
 const executions=data.trades.filter(e=>e.ideaId===trade.ideaId),outcome=classify(trade.pnl,account.breakEvenBand);
 const links=[trade.evidenceUrl,...(trade.additionalEvidenceUrls||[])],paths=Array.from({length:EVIDENCE_SLOTS},(_,i)=>evidencePathForSlot(trade,i+1));
 const prices:[MessageKey,string|null|undefined][]=[['trade.entryPrice',trade.entryPrice],['trade.exitPrice',trade.exitPrice],['trade.stopLoss',trade.stopPrice],['trade.takeProfit',trade.targetPrice]];
 return <Modal open onOpenChange={v=>{if(!v)onClose();}} title={`${t('journal.operation')} #${trade.sequence}`} description={`${trade.date?formatDate(trade.date):t('journal.noDate')}${trade.tradeTime?` · ${trade.tradeTime.slice(0,5)}`:''} · ${t('friendView.readOnly')}`} wide>
  <div className="trade-detail-result"><div className="trade-detail-identity"><InstrumentLabel instrumentId={trade.instrumentId} symbol={trade.symbol} name size={36} fallback={t('journal.unspecified')}/><span className={`outcome-badge ${outcome}`}>{t(outcome==='breakeven'?'journal.breakEven':outcome==='open'?'journal.incomplete':outcome==='win'?'journal.win':'journal.loss')}</span>{trade.direction&&<span className={`direction-chip ${trade.direction}`}>{t(`journal.${trade.direction}`)}</span>}</div></div>
  <dl className="details-grid">{([[t('journal.strategy'),trade.strategy||'—'],[t('journal.grade'),trade.setupGrade||'—'],[t('journal.mindset'),trade.mindset?t(`journal.mindset.${trade.mindset}` as MessageKey):'—'],[t('journal.session'),trade.session||'—'],[t('journal.plannedR'),trade.rewardRisk?`${formatR(Number(trade.rewardRisk),{signed:false})}`:'—'],[t('journal.duration'),trade.duration===null?'—':`${number(trade.duration)} ${t('journal.minutesShort')}`]] as const).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
  {prices.some(([,v])=>v)&&<section className="trade-prices"><h3>{t('trade.prices')}</h3><dl>{prices.map(([k,v])=><div key={k}><dt>{t(k)}</dt><dd className="mono">{v?trimPrice(v):'—'}</dd></div>)}</dl></section>}
  <section className="idea-executions"><h3>{t('trade.byAccount')}</h3><div className="table-scroll"><table className="execution-table"><thead><tr><th>{t('trade.accountColumn')}</th><th className="numeric">{t('trade.netColumn')}</th><th className="numeric">{t('trade.rColumn')}</th></tr></thead><tbody>{executions.map(e=>{const owner=byId.get(e.accountId)!,r=executionR(e,owner);return <tr key={e.id}><td><span className="table-account"><AccountDot color={owner.color}/>{owner.name}</span></td><td className={`numeric table-pnl ${e.pnl===null?'muted':Number(e.pnl)>=0?'positive':'negative'}`}>{e.pnl===null?'—':signedMoney(Number(e.pnl),owner.currency)}</td><td className="numeric">{r===null?'—':`${formatR(r)}`}</td></tr>;})}</tbody></table></div></section>
  {trade.notes&&<div className="detail-notes"><h3>{t('journal.analysis')}</h3><p>{trade.notes}</p></div>}
  {trade.feelings&&<div className="detail-notes"><h3>{t('journal.mindsetNote')}</h3><p>{trade.feelings}</p></div>}
  {(paths.some(Boolean)||links.some(Boolean))&&<section className="trade-evidence"><h3>{t('journal.evidenceTitle')}</h3><div className="trade-evidence-grid">{paths.map((path,i)=>(path||links[i])&&<div className="trade-evidence-slot" key={i}><strong>{t(evidenceKeys[i])}</strong>{path&&<EvidenceImage src={`/api/friends/${friendId}/evidence?trade=${trade.id}&slot=${i+1}`} alt={t(evidenceKeys[i])} openLabel={`${t('journal.openPreview')}: ${t(evidenceKeys[i])}`} closeLabel={t('journal.closePreview')}/>} {links[i]&&<a href={links[i]} target="_blank" rel="noopener noreferrer" className="text-link">{t('journal.openEvidence')}<ExternalLink size={15}/></a>}</div>)}</div></section>}
 </Modal>;
}

function FriendStatistics({data}:{data:Dataset}){
 const {t}=useLanguage(),a=useMemo(()=>scopedAnalytics(data.trades,data.accounts,'idea'),[data]),currency=currencyOf(data),cash=(v:number|null)=>money(v,currency);
 const rows=(list:[string,string][])=><dl className="stat-list">{list.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
 return <>
  <div className="metric-grid"><Metric label={t('statistics.netResult')} value={signedMoney(a.netProfit,currency)} tone={a.netProfit>=0?'positive':'negative'}/><Metric label={t('statistics.winRate')} value={percent(a.winRate*100)}/><Metric label={t('statistics.profitFactor')} value={number(a.profitFactor)}/><Metric label={t('statistics.averageR')} value={a.averageR===null?'—':`${formatR(a.averageR)}`}/></div>
  <div className="stat-grid">
   <Panel title={t('statistics.outcomes')}>{rows([[t('statistics.closedOps'),String(a.total)],[t('statistics.winning'),String(a.wins)],[t('statistics.losing'),String(a.losses)],[t('statistics.breakEvenTrades'),String(a.breakEven)],[t('statistics.winRate'),percent(a.winRate*100)]])}</Panel>
   <Panel title={t('statistics.returnsRisk')}>{rows([[t('statistics.averageWin'),cash(a.averageWin)],[t('statistics.averageLoss'),cash(a.averageLoss)],[t('statistics.largestPositive'),cash(a.largestWin)],[t('statistics.largestNegative'),cash(a.largestLoss)],[t('statistics.totalR'),`${formatR(a.totalR)}`]])}</Panel>
   <Panel title={t('statistics.consistency')}>{rows([[t('statistics.longestWin'),String(a.maxWinStreak)],[t('statistics.longestLoss'),String(a.maxLossStreak)],[t('statistics.averagePlannedR'),`${formatR(a.averagePlannedR,{signed:false})}`],[t('statistics.maximumDrawdown'),percent(a.maxDrawdown)]])}</Panel>
  </div>
  <div className="two-column"><Panel title={t('statistics.resultsChart')}><PnlChart data={a.equity} currency={currency}/></Panel><Panel title={t('statistics.symbolChart')}><SymbolChart data={a.bySymbol}/></Panel></div>
 </>;
}

function FriendCalendar({data}:{data:Dataset}){
 const {t,language}=useLanguage(),currency=currencyOf(data);
 const latest=data.trades.filter(tr=>tr.date).at(-1)?.date?.slice(0,7)||new Date().toISOString().slice(0,7);
 const [month,setMonth]=useState(latest),[day,setDay]=useState<string|null>(null);
 const days=useMemo(()=>aggregateCalendarDays(data.trades.filter(tr=>tr.date?.startsWith(month))),[data,month]);
 const [y,m]=month.split('-').map(Number),first=new Date(Date.UTC(y,m-1,1)).getUTCDay(),count=new Date(Date.UTC(y,m,0)).getUTCDate();
 const cells=Array.from({length:Math.ceil((first+count)/7)*7},(_,i)=>{const d=i-first+1;return d>0&&d<=count?`${month}-${String(d).padStart(2,'0')}`:null;});
 const shift=(n:number)=>{const d=new Date(Date.UTC(y,m-1+n,1));setMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}`);};
 const title=new Intl.DateTimeFormat(language==='es'?'es-MX':'en-US',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(Date.UTC(y,m-1,1)));
 const selected=day?days.get(day):undefined;
 return <Panel className="calendar-panel">
  <div className="calendar-toolbar"><div><span className="eyebrow">{t('friendView.month').toUpperCase()}</span><h2>{title}</h2></div><div className="calendar-controls"><button className="icon-button" aria-label={t('calendar.previous')} onClick={()=>shift(-1)}><ChevronLeft size={18}/></button><button className="icon-button" aria-label={t('calendar.next')} onClick={()=>shift(1)}><ChevronRight size={18}/></button></div></div>
  <div className="calendar-weekdays">{(['calendar.sun','calendar.mon','calendar.tue','calendar.wed','calendar.thu','calendar.fri','calendar.sat'] as const).map(k=><span key={k}>{t(k)}</span>)}</div>
  <div className="calendar-grid">{cells.map((date,i)=>{if(!date)return <div className="calendar-spacer" key={i}/>;const d=days.get(date);
   return d?<button type="button" key={date} className={`calendar-day ${d.state}`} onClick={()=>setDay(date)}><span className="calendar-day-number">{Number(date.slice(-2))}</span><span className="calendar-day-result">{d.closed?signedMoney(Number(d.total),currency):t('calendar.incomplete')}</span><span className="calendar-day-count">{new Set(d.trades.map(x=>x.ideaId)).size} {t('calendar.tradesShort')}</span></button>
    :<div className="calendar-day no-trades" key={date}><span className="calendar-day-number">{Number(date.slice(-2))}</span></div>;})}</div>
  <Modal open={Boolean(selected)} onOpenChange={v=>{if(!v)setDay(null);}} title={day||''}>
   {selected&&<ul className="session-detail-trades-list">{selected.trades.map(tr=><li key={tr.id}><InstrumentLabel instrumentId={tr.instrumentId} symbol={tr.symbol} size={20}/><span className="muted">{[tr.direction?t(`journal.${tr.direction}`):null,tr.tradeTime?.slice(0,5),tr.strategy].filter(Boolean).join(' · ')}</span><strong className={tr.pnl===null?'muted':Number(tr.pnl)>=0?'positive':'negative'}>{tr.pnl===null?'—':signedMoney(Number(tr.pnl),currency)}</strong></li>)}</ul>}
  </Modal>
 </Panel>;
}

/**
 * The friend's "Simulador de fondeo" view (the stored module key stays monte_carlo): the funding simulator's engine
 * on the friend's realized R, with the default one-phase rules (target 8 %, max loss 10 %, daily 5 %, static).
 * Without shared amounts, P&L arrives as % of the account, so R comes only from each trade's recorded risk %
 * (a stop-based risk would be in money); trades without it are left out and counted.
 */
const FRIEND_SIM_PATHS=2000;
function FriendFundingSim({data,name}:{data:Dataset;name:string}){
 const {t}=useLanguage();
 const sample=useMemo(()=>{const values:number[]=[];let closed=0,withoutR=0;
  for(const account of data.accounts){const own=data.trades.filter(tr=>tr.accountId===account.id);
   const trades=data.amounts?own:own.map(tr=>({...tr,entryPrice:null,stopPrice:null,lots:null}));
   const s=rSample(trades as never,account);values.push(...s.values);closed+=s.closed;withoutR+=s.withoutR;}
  return {values,closed,withoutR};},[data]);
 const result=useMemo(()=>{if(!sample.values.length)return null;const base=defaultScenario(null);
  return runFunding({...base,source:'trades',sample:sample.values,riskPct:1,tradesPerDayAvg:2,tradesPerDayMax:4,accountSize:10000,
   phases:[{targetPct:8,maxLossPct:10,dailyLossPct:5,drawdown:'static',minDays:0,maxDays:null}],fee:0,budget:0,paths:FRIEND_SIM_PATHS,fundedMonths:0});},[sample]);
 if(!result)return <Panel><Empty title={t('friendView.noData')} description={t('friendView.simNoR')}/></Panel>;
 const reasons:FailReason[]=['daily','max','unresolved'];
 return <>
  <p className="friend-amounts-note">{fill(t('friendView.simNote'),{name,count:sample.values.length,paths:FRIEND_SIM_PATHS.toLocaleString()})}{sample.withoutR>0?` ${fill(t('sim.sampleSkipped'),{count:sample.withoutR})}`:''}</p>
  <div className="metric-grid"><Metric label={t('sim.headline')} value={percent(result.pPass*100)} detail={fill(t('sim.interval'),{lo:percent(result.ci[0]*100),hi:percent(result.ci[1]*100)})} tone="positive"/>
   {reasons.map(k=><Metric key={k} label={t(`sim.reason.${k}` as MessageKey)} value={percent(result.reasons[k]/result.paths*100)}/>)}
   <Metric label={t('friendView.simMedian')} value={result.medianDaysToPass===null?'—':number(Math.round(result.medianDaysToPass),0)}/></div>
  <Panel title={t('sim.fan')}><p className="panel-note sim-chart-note">{t('sim.fanNote')}</p><FanChart fan={result.fan}/></Panel>
 </>;
}

function FriendSessions({data,friendId}:{data:Dataset;friendId:string}){
 const {t}=useLanguage(),dayLabel=useDayLabel(),[open,setOpen]=useState<TradingSession|null>(null),currency=currencyOf(data);
 const sessions=data.sessions||[];
 if(!sessions.length)return <Panel><Empty title={t('friendView.noData')} description=""/></Panel>;
 return <Panel><ul className="session-history">{sessions.map(s=>{const own=data.trades.filter(tr=>tr.sessionId===s.id),closed=own.filter(tr=>tr.pnl!==null),net=closed.reduce((sum,tr)=>sum+Number(tr.pnl),0);return <li key={s.id}>
  <button type="button" className="session-card" onClick={()=>setOpen(s)}>
   <div className="session-card-date"><strong>{dayLabel(s.localDate)}</strong><span className={`session-status ${s.endedAt?'closed':'open'}`}>{t(s.endedAt?'sessions.closed':'sessions.open')}</span></div>
   <div className="session-card-markets">{s.markets.map(m=><span key={m} className="market-chip">{t(`session.market.${m}` as MessageKey)}</span>)}</div>
   <p className="session-card-text">{s.intention||s.scenarios||s.notes||'—'}</p>
   <div className="session-card-result"><span>{own.length?fill(t('sessions.trades'),{count:new Set(own.map(x=>x.ideaId)).size}):t('sessions.noTrades')}</span>{closed.length>0&&<strong className={net>=0?'positive':'negative'}>{signedMoney(net,currency)}</strong>}</div>
  </button></li>;})}</ul>
  {open&&<Modal open onOpenChange={v=>{if(!v)setOpen(null);}} title={fill(t('sessions.detailTitle'),{date:dayLabel(open.localDate)})} description={t('friendView.readOnly')} wide>
   <PremarketSummary session={open} screenshotSrc={`/api/friends/${friendId}/sessions/${open.id}/screenshot`}/>
   {open.endedAt&&(open.followedPlan||open.wentWell||open.toImprove)&&<section className="session-detail-review"><h3>{t('sessions.review')}</h3><dl>
    {open.followedPlan&&<div><dt>{t('sessions.followedPlan')}</dt><dd>{t(`session.followed.${open.followedPlan}` as MessageKey)}</dd></div>}
    {open.wentWell&&<div><dt>{t('sessions.wentWell')}</dt><dd>{open.wentWell}</dd></div>}
    {open.toImprove&&<div><dt>{t('sessions.toImprove')}</dt><dd>{open.toImprove}</dd></div>}
   </dl></section>}
  </Modal>}
 </Panel>;
}
