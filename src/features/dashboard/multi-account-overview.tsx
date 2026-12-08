'use client';
import Link from 'next/link';
import {InstrumentIcon} from '@/components/instrument-icon';
import {useState} from 'react';
import {TradeCurve} from './trade-curve';
import {RExplain} from './r-explain';
import {ArrowUpRight,ShieldAlert} from 'lucide-react';
import {Empty,Panel} from '@/components/ui';
import {money,percent} from '@/lib/format';
import {useLanguage} from '@/lib/i18n';
import {useWorkspace} from '@/features/workspace/context';
import {AccountDot,AccountDots,InfoTip,StageChip,fill,useUnitFormat} from '@/features/workspace/account-scope';
import {GettingStarted} from '@/features/guide/guide';

const directionKey={long:'journal.long',short:'journal.short'} as const;
export function MultiAccountOverview(){
 const {overview,scopedAccounts,countBy,units}=useWorkspace(),{t}=useLanguage(),f=useUnitFormat(),[explain,setExplain]=useState(false);
 if(!overview)return null;
 const s=overview.summary,currency=f.currency,closestAccount=overview.closest?scopedAccounts.find(a=>a.id===overview.closest!.accountId):null;
 const other=units==='usd'?(s.net.r===null?'':`${s.net.r>0?'+':''}${s.net.r.toFixed(1)}R`):`${s.net.usd>0?'+':''}${money(s.net.usd,currency)}`;
 const series=[{key:'total',name:`${t('overview.total')} (${units==='usd'?'$':units==='pct'?'%':'R'})`,color:'var(--text)',total:true},...scopedAccounts.map(a=>({key:a.id,name:a.name,color:a.color,total:false}))];
 return <>
  <div className="metric-grid">
   <div className="metric" data-tour="metric-net"><div className="metric-label">{t('overview.combined')}<button type="button" className="how-button" onClick={()=>setExplain(true)}>{t('raudit.how')}</button></div><div className={`metric-value ${(f.units==='usd'?s.net.usd:f.units==='pct'?s.net.pct??0:s.net.r??0)>=0?'positive':'negative'}`}>{f.value(s.net,1)}</div><div className="metric-detail">{fill(t('overview.combinedDetail'),{other,pct:percent(s.net.pct),capital:money(s.capital,currency)}).replace(/^ · /,'')}</div></div>
   <div className="metric"><div className="metric-label"><span>{t('overview.winRate')}<InfoTip label={t('overview.winRate')} text={t('guide.info.winRate')}/></span></div><div className="metric-value">{s.winRate===null?'—':percent(s.winRate*100,1)}</div><div className="metric-detail">{fill(t(countBy==='idea'?'overview.winRateIdeas':'overview.winRateExecutions'),{wins:s.wins,units:s.units,executions:s.executions})}</div></div>
   <div className="metric"><div className="metric-label"><span>{t(countBy==='idea'?'overview.expectancyIdea':'overview.expectancyExecution')}<InfoTip label={t('statistics.expectancy')} text={t('guide.info.expectancy')}/></span></div><div className="metric-value">{f.value(s.expectancy)}</div><div className="metric-detail">{s.averageWinR===null?'—':fill(t('overview.averageWinR'),{value:`${s.averageWinR.toFixed(2)}R`})}</div></div>
   <div className={`metric closest-card ${closestAccount?'warning':''}`}><div className="metric-label">{t('overview.closest')}<ShieldAlert size={17}/></div>{closestAccount&&overview.closest?.loss?<><div className="metric-value">{closestAccount.name}</div><div className="metric-detail">{overview.closest.loss.breached?t('overview.breached'):fill(t('overview.closestDetail'),{room:money(overview.closest.loss.room,closestAccount.currency),pct:percent(overview.closest.loss.roomPctOfSize,1)})}</div></>:<><div className="metric-value muted">{t('overview.noLimits')}</div><div className="metric-detail">{t('overview.noLimitsDetail')}</div></>}</div>
  </div>
  {overview.rAudit.missing>0&&<p className="scope-bar-note warning">{fill(t('raudit.missingNote'),{count:overview.rAudit.missing})} <Link className="text-link" href="/journal?risk=missing">{t('raudit.fix')}</Link></p>}
  <GettingStarted/>
  {explain&&<RExplain audit={overview.rAudit} accounts={scopedAccounts} currency={currency} countBy={countBy} onClose={()=>setExplain(false)}/>}
  <Panel tour="breakdown" className="section-gap" title={t('overview.breakdown')} actions={<span className="panel-note">{t('overview.breakdownNote')}</span>}>
   <div className="table-scroll"><table className="breakdown-table"><thead><tr><th>{t('overview.account')}</th><th>{t('overview.stage')}</th><th className="numeric">{t('overview.size')}</th><th className="numeric">{t('overview.ops')}</th><th className="numeric">{t('dashboard.winRate')}</th><th className="numeric">{t('overview.result')}</th><th>{t('overview.progress')}</th><th>{t('overview.room')}</th></tr></thead>
    <tbody>{overview.breakdown.map(row=>{const a=scopedAccounts.find(x=>x.id===row.accountId)!;const tone=(f.units==='usd'?row.net.usd:f.units==='pct'?row.net.pct:row.net.r??0)>=0?'positive':'negative';return <tr key={row.accountId}>
     <td><span className="breakdown-account"><AccountDot color={a.color}/>{a.name}</span></td><td><StageChip account={a}/></td>
     <td className="numeric">{money(Number(a.initialBalance),a.currency)}</td><td className="numeric">{row.ops}</td>
     <td className="numeric">{row.winRate===null?'—':percent(row.winRate*100,1)}</td>
     <td className={`numeric table-pnl ${row.ops?tone:'muted'}`}>{units==='usd'?`${row.net.usd>0?'+':''}${money(row.net.usd,a.currency)}`:f.value(row.net)}</td>
     <td>{row.target?<span className="target-progress"><span className="progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(row.target.progressPct)} aria-label={t('overview.progress')}><span style={{width:`${row.target.progressPct}%`}}/></span><small>{row.target.reachedPct.toFixed(2)}/{row.target.targetPct}%</small></span>:<span className="muted">{t('overview.noTarget')}</span>}</td>
     <td>{row.loss?<span className={row.loss.breached?'negative':row.accountId===overview.closest?.accountId&&row.loss.usedPct>=50?'warning-text':''}>{row.loss.breached?t('overview.breached'):fill(t('overview.roomFree'),{value:money(row.loss.room,a.currency)})}</span>:<span className="muted">—</span>}</td>
    </tr>;})}</tbody></table></div>
  </Panel>
  <Panel tour="curve" className="equity-panel section-gap" title={t('overview.curve')} actions={<div className="curve-legend">{series.map(item=><span key={item.key}><i style={{background:item.color}}/>{item.total?item.name:item.name.split(' ').at(-1)}</span>)}</div>}>
   {overview.curve.length>1?<TradeCurve points={overview.curve} accounts={scopedAccounts} units={units} currency={currency}/>:<Empty title={t('overview.curve')} description={t('overview.curveEmpty')}/>}
  </Panel>
  <div className="dashboard-top single">
   <Panel title={t('overview.latestIdeas')} actions={<Link className="text-link" href="/journal">{t('dashboard.viewJournal')}<ArrowUpRight size={15}/></Link>}>
    <ul className="idea-list">{overview.latestIdeas.map(idea=><li key={idea.ideaId}>
     <div><strong className="inline-instrument"><InstrumentIcon symbol={idea.symbol} size={18}/>{[idea.symbol||t('journal.unspecified'),idea.direction?t(directionKey[idea.direction]):null,idea.tradeTime?.slice(0,5)].filter(Boolean).join(' · ')}</strong>
      <small>{idea.strategy?`${idea.strategy} · `:''}<AccountDots ids={idea.accountIds} accounts={scopedAccounts}/> {idea.accountIds.length===1?t('overview.accountsOne'):fill(t('overview.accountsMany'),{count:idea.accountIds.length})}</small></div>
     <div className="idea-result">{idea.open&&idea.usd===null?<span className="outcome-badge open"><i/>{t('overview.open')}</span>:<><strong className={(idea.r??idea.usd??0)>=0?'positive':'negative'}>{idea.r===null?'—':`${idea.r>0?'+':''}${Number(idea.r.toFixed(2))}R`}</strong><small>{idea.usd===null?'—':`${idea.usd>0?'+':''}${money(idea.usd,currency)}`}</small></>}</div>
    </li>)}</ul>
   </Panel>
  </div>
 </>;
}
