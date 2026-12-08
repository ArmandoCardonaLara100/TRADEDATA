'use client';
import Link from 'next/link';
import {DrawdownChart,MonthlyChart,PnlChart,SymbolChart} from '@/components/charts';
import {Empty,Metric,PageHeading,Panel} from '@/components/ui';
import {money,number,percent,signedMoney} from '@/lib/format';
import {useWorkspace} from '@/features/workspace/context';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {AccountRulesSummary,accountTypeKey} from '@/features/workspace/account-rules-summary';
import {useAnalyticsView} from '@/lib/analytics/client';
import {ScopeBar,fill,useScopeLabel} from '@/features/workspace/account-scope';
import {InfoTip} from '@/features/workspace/account-scope';

function Stats({title,rows}:{title:string;rows:[string,string][]}){return <Panel title={title}><dl className="stat-list">{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><div style={{height:15}}/></Panel>;}
export function Statistics(){
 useAnalyticsView('statistics','statistics_viewed');
 const {account,analytics:a,scopedAccounts,overview}=useWorkspace(),{t}=useLanguage(),scopeLabel=useScopeLabel(),multi=scopedAccounts.length>1;
 if(!account||!a)return <><PageHeading eyebrow={t('page.statisticsEyebrow')} title={t('page.statisticsTitle')}/><Panel><Empty title={t('statistics.noData')} description={t('statistics.noDataText')} action={<Link href="/dashboard" className="button primary">{t('statistics.openOverview')}</Link>}/></Panel></>;
 const cash=(value:number|null)=>money(value,account.currency),band=Number(account.breakEvenBand),trades=(count:number)=>`${count} ${t('statistics.trades')}`;
 const reconciliation:[string,string,string][]=[
  [t('statistics.accountBalance'),cash(a.balance),t('statistics.startingPlus')],
  [t('statistics.totalGrossResult'),cash(a.totalGrossResult),t('statistics.grossBeforeCommission')],
  [t('statistics.totalCommissions'),cash(a.totalCommissions),t('statistics.commissionSum')],
  [t('statistics.totalNet'),cash(a.netProfit),t('statistics.sumResults')],
  [t('statistics.return'),percent(a.roi),t('statistics.netDivide')],
  [t('statistics.winRate'),percent(a.winRate*100),t('statistics.breakEvenExcluded')],
  [t('journal.breakEven'),String(a.worksheetBreakEvenCount),t('statistics.baselineIncluded')],
  [t('statistics.riskRate'),number(a.worksheetRisk),t('statistics.baselineIncluded')],
  [t('statistics.averageDuration'),a.averageDuration===null?'—':`${number(a.averageDuration)} ${t('journal.minutesShort')}`,t('statistics.recordedRows')],
 ];
 return <>
  <PageHeading eyebrow={t('page.statisticsEyebrow')} title={t('page.statisticsTitle')} description={`${multi?scopeLabel:account.name} · ${t('statistics.history')} · ${t('statistics.closed').replace('{count}',String(a.total))}`}/>
  <ScopeBar units={false} stage/>
  {multi?<div className="account-context"><span>{fill(t('statistics.combinedCapital'),{value:cash(overview?.summary.capital??null)})}</span><span>{t('statistics.closed').replace('{count}',String(a.total))}</span><span>{t('statistics.scopeBand')}</span></div>:<div className="account-context"><span className="context-label"><span className="status-dot"/>{account.name}</span><span>{t(accountTypeKey(account.accountType))}</span><span>{t('statistics.history')}</span><span>{t('statistics.closed').replace('{count}',String(a.total))}</span><span>{t('statistics.band').replace('{value}',cash(band))}</span></div>}
  <div className="metric-grid" data-tour="stats-metrics"><Metric label={t('statistics.netResult')} value={signedMoney(a.netProfit,account.currency)} detail={t('dashboard.returnCapital').replace('{value}',percent(a.roi))} tone={a.netProfit>=0?'positive':'negative'}/><Metric label={t('statistics.totalGrossResult')} value={signedMoney(a.totalGrossResult,account.currency)} detail={t('statistics.grossBeforeCommission')}/><Metric label={t('statistics.totalCommissions')} value={signedMoney(a.totalCommissions,account.currency)} detail={t('statistics.commissionSum')}/><Metric label={t('statistics.expectancy')} info={<InfoTip label={t('statistics.expectancy')} text={t('guide.info.expectancy')}/>} value={cash(a.expectancy)} detail={t('statistics.expectancyDetail')}/><Metric label={t('statistics.averageR')} info={<InfoTip label={t('statistics.averageR')} text={t('guide.info.averageR')}/>} value={a.averageR===null?'—':`${number(a.averageR)}R`} detail={t('statistics.averageRDetail')}/><Metric label={t('statistics.recovery')} value={number(a.recoveryFactor)} detail={t('statistics.recoveryDetail')}/></div>
  {!multi&&<AccountRulesSummary account={account} roi={overview?.breakdown[0]?.target?.reachedPct??a.roi}/>}
  <div className="stat-grid" data-tour="stats-grid">
   <Stats title={t('statistics.outcomes')} rows={[[t('statistics.closedOps'),String(a.total)],[t('statistics.incompleteOps'),String(a.open)],[t('statistics.winning'),String(a.wins)],[t('statistics.losing'),String(a.losses)],[t('statistics.breakEvenTrades'),String(a.breakEven)],[t('statistics.winRate'),percent(a.winRate*100)],[t('statistics.lossRate'),percent(a.lossRate*100)],[t('statistics.breakEvenRate'),percent(a.breakEvenRate*100)]]}/>
   <Stats title={t('statistics.returnsRisk')} rows={[[t('statistics.totalGrossResult'),cash(a.totalGrossResult)],[t('statistics.totalCommissions'),cash(a.totalCommissions)],[t('statistics.grossPositive'),cash(a.grossProfit)],[t('statistics.grossNegative'),cash(-a.grossLoss)],[t('statistics.profitFactor'),number(a.profitFactor)],[t('statistics.averageWin'),cash(a.averageWin)],[t('statistics.averageLoss'),cash(a.averageLoss)],[t('statistics.largestPositive'),cash(a.largestWin)],[t('statistics.largestNegative'),cash(a.largestLoss)],[t('statistics.totalR'),`${number(a.totalR)}R`]]}/>
   <Stats title={t('statistics.consistency')} rows={[[t('statistics.longestWin'),trades(a.maxWinStreak)],[t('statistics.longestLoss'),trades(a.maxLossStreak)],[t('statistics.averageWinStreak'),number(a.averageWinStreak)],[t('statistics.averageLossStreak'),number(a.averageLossStreak)],[t('statistics.averagePlannedR'),`${number(a.averagePlannedR)}R`],[t('statistics.averageDuration'),a.averageDuration===null?'—':`${number(a.averageDuration)} ${t('journal.minutesShort')}`],[t('statistics.maximumDrawdown'),percent(a.maxDrawdown)],[t('statistics.currentDrawdown'),percent(a.currentDrawdown)]]}/>
  </div>
  <div className="two-column"><Panel title={t('statistics.resultsChart')} description={t('statistics.resultsChartText')}><PnlChart data={a.equity} currency={account.currency}/></Panel><Panel title={t('statistics.symbolChart')} description={t('statistics.symbolChartText')}><SymbolChart data={a.bySymbol}/></Panel></div>
  <div className="two-column"><Panel title={t('statistics.drawdown')} description={t('statistics.drawdownText')}><DrawdownChart data={a.equity}/><div className="panel-body"><p className="account-cost-note">{t('statistics.drawdownNote')}</p></div></Panel><Panel title={t('statistics.monthly')} description={t('statistics.monthlyText')}>{a.monthly.length?<MonthlyChart data={a.monthly} currency={account.currency}/>:<Empty title={t('statistics.datesTitle')} description={t('statistics.datesText')}/>}</Panel></div>
  <Panel className="section-gap" title={t('statistics.reconciliation')} description={t('statistics.reconciliationText')}><div className="panel-body"><table className="statistics-table"><thead><tr><th>{t('statistics.measure')}</th><th>{t('statistics.value')}</th><th>{t('statistics.basis')}</th></tr></thead><tbody>{reconciliation.map(([label,value,basis])=><tr key={label}><td>{label}</td><td>{value}</td><td>{basis}</td></tr>)}</tbody></table>{!multi&&account.baselineBreakEven&&<p className="disclosure-note">{t('statistics.baselineNote')}</p>}</div></Panel>
  <details className="panel methodology"><summary>{t('statistics.methodology')}</summary><ul>{([['statistics.method1',multi?t('statistics.scopeBand'):t('statistics.method1').replace('{positive}',cash(band)).replace('{negative}',cash(-band))],...['statistics.method2','statistics.method3','statistics.method4','statistics.method5','statistics.method6','statistics.method7'].map(key=>[key,t(key as MessageKey)])] as [string,string][]).map(([key,text])=><li key={key}>{text}</li>)}</ul></details>
 </>;
}
