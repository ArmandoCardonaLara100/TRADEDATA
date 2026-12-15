'use client';
import {fill} from '@/lib/message-format';
import {useState} from 'react';
import Link from 'next/link';
import {Plus,Upload,Download,ArrowUpRight,TrendingUp,Target,Activity,ArrowDownRight,BookOpen,Info,Shuffle} from 'lucide-react';
import {useWorkspace} from '@/features/workspace/context';
import {Button,PageHeading,Panel,Metric,Empty} from '@/components/ui';
import {ExportMenu} from '@/features/report/export-pdf';
import {EquityChart,OutcomeChart,DrawdownChart} from '@/components/charts';
import {AccountDialog} from '@/features/workspace/account-dialog';
import {ImportDialog} from '@/features/workspace/import-dialog';
import {TradeDialog,TradeDetails} from '@/features/journal/trade-dialog';
import {TradeTable} from '@/features/journal/trade-table';
import {money,percent,number,signedMoney,formatR} from '@/lib/format';
import {useLanguage} from '@/lib/i18n';
import type {Trade} from '@/types/trading';
import {AccountRulesSummary,accountTypeKey} from '@/features/workspace/account-rules-summary';
import {useAnalyticsView} from '@/lib/analytics/client';
import {ScopeBar} from '@/features/workspace/account-scope';
import {MultiAccountOverview} from './multi-account-overview';
import {ImportMenu} from '@/features/import/import-menu';
import {OverviewCard} from './overview-card';
import {FullTourBanner} from '@/features/guide/guide';

/** A new account's overview: bring a journal (recommended), or start from zero. */
function NewAccountStart({onCreate}:{onCreate:()=>void}){
 const {t}=useLanguage();
 const chips=['Notion','Excel','Google Sheets','PDF','TraderSync','Tradervue','TradeZella','MetaTrader'];
 return <div className="start-cards">
  <section className="start-card import" data-tour="start-import">
   <span className="start-badge">{t('jimport.empty.badge')}</span>
   <h2>{t('jimport.empty.title')}</h2><p>{t('jimport.empty.text')}</p>
   <ul className="start-chips">{chips.map(c=><li key={c}>{c}</li>)}</ul>
   <Link className="button primary" href="/journal/import">{t('jimport.empty.button')}</Link>
  </section>
  <section className="start-card" data-tour="start-account">
   <span className="start-icon" aria-hidden="true"><Plus size={18}/></span>
   <h2>{t('jimport.empty.newTitle')}</h2><p>{t('jimport.empty.newText')}</p>
   <div className="start-actions"><Button variant="secondary" onClick={onCreate}>{t('jimport.empty.newButton')}</Button><Link className="text-link" href="/journal/import?source=metatrader">{t('jimport.empty.broker')}</Link></div>
  </section>
 </div>;
}
export function Dashboard(){
 useAnalyticsView('overview','overview_viewed');
 const {account,accounts,analytics:a,recent,notify,scopedAccounts,overview}=useWorkspace(),multi=scopedAccounts.length>1,{t,language}=useLanguage();const [newAccount,setNewAccount]=useState(false),[importOpen,setImportOpen]=useState(false),[newTrade,setNewTrade]=useState(false),[selected,setSelected]=useState<Trade|null>(null),[growth,setGrowth]=useState(false);
 return <><PageHeading eyebrow={multi?t('overview.eyebrow'):t('page.dashboardEyebrow')} title={multi?t('overview.title'):t('page.dashboardTitle')} description={multi?t('overview.description'):t('page.dashboardDescription')} actions={<><ExportMenu/><ImportMenu label={t('dashboard.import')} tour="import-menu"/><Button onClick={()=>account?setNewTrade(true):setNewAccount(true)}><Plus size={17}/>{t(account?'action.record':'action.createAccount')}</Button></>}/><OverviewCard/><FullTourBanner/>{!accounts.length?<NewAccountStart onCreate={()=>setNewAccount(true)}/>:!account||!a?<Panel><Empty icon={<BookOpen size={28}/>} title={t('dashboard.storyTitle')} description={t('dashboard.storyText')} action={<div className="inline-actions"><Button onClick={()=>setNewAccount(true)}><Plus size={16}/>{t('action.createAccount')}</Button><ImportMenu label={t('dashboard.importWorkbook')}/></div>}/></Panel>:multi?<><ScopeBar/><MultiAccountOverview/></>:<><ScopeBar units={false}/><div className="account-context"><span className="context-label"><span className="status-dot"/>{account.name}</span><span>{t(accountTypeKey(account.accountType))}</span><span>{fill(t('dashboard.accountCurrency'),{currency:account.currency})}</span><span>{fill(t('dashboard.closedOperations'),{count:String(a.total)})}{a.open?` · ${fill(t('dashboard.incompleteOperations'),{count:String(a.open)})}`:''}</span><span className="context-period">{t(account.sourceSheet?'dashboard.importedHistory':'dashboard.allTime')}</span></div><div className="metric-grid"><Metric label={t('dashboard.netPnl')} value={signedMoney(a.netProfit,account.currency)} tone={a.netProfit>=0?'positive':'negative'} detail={fill(t('dashboard.returnCapital'),{value:percent(a.roi)})} icon={<TrendingUp size={17}/>}/><Metric label={t('dashboard.winRate')} value={percent(a.winRate*100,1)} detail={fill(t('dashboard.decisions'),{wins:String(a.wins),total:String(a.wins+a.losses)})} icon={<Target size={17}/>}/><Metric label={t('dashboard.riskReward')} value={a.riskReward===null?'—':`${formatR(a.riskReward,{signed:false})}`} detail={t(a.riskReward===null?'dashboard.riskRewardUnavailable':'dashboard.riskRewardDetail')} icon={<Activity size={17}/>}/><Metric label={t('dashboard.maxDrawdown')} value={percent(a.maxDrawdown)} detail={t('dashboard.relativeCapital')} icon={<ArrowDownRight size={17}/>}/></div><AccountRulesSummary account={account} roi={overview?.breakdown[0]?.target?.reachedPct??a.roi}/><div className="dashboard-top"><Panel className="equity-panel"><div className="equity-heading"><div><span className="metric-label">{t('dashboard.balance')}</span><h2 className="balance-value">{money(a.balance,account.currency)}</h2><span className="muted">{fill(t('dashboard.startedAt'),{value:money(Number(account.initialBalance),account.currency)})}</span></div><div className="segmented" aria-label={t('dashboard.equityMeasure')}><button aria-pressed={!growth} className={!growth?'selected':''} onClick={()=>setGrowth(false)}>{t('dashboard.balanceMeasure')}</button><button aria-pressed={growth} className={growth?'selected':''} onClick={()=>setGrowth(true)}>{t('dashboard.returnMeasure')}</button></div></div>{a.total?<EquityChart data={a.equity} currency={account.currency} growth={growth}/>:<Empty title={t('dashboard.everyRecord')} description={t('dashboard.everyRecordText')} action={<Button variant="secondary" onClick={()=>setNewTrade(true)}>{t('action.record')}</Button>}/>}<div className="chart-footnote"><span><i className="legend-line"/>{fill(t('dashboard.accountChart'),{measure:t(growth?'dashboard.return':'dashboard.equity')})}</span><span>{t('dashboard.ordered')} · {t(a.undated?'dashboard.datesMissing':'dashboard.allHistory')}</span></div></Panel><Panel title={t('dashboard.outcomes')} description={t('dashboard.outcomesText')}>{a.total?<OutcomeChart analytics={a}/>:<Empty title={t('dashboard.noClosed')} description={t('dashboard.noClosedText')}/>}<div className="outcome-note"><Info size={14}/><span>{fill(t('dashboard.breakEvenBand'),{value:money(Number(account.breakEvenBand),account.currency)})}</span></div></Panel></div><div className="dashboard-middle"><Panel className="drawdown-panel" title={t('dashboard.drawdownTitle')} description={t('dashboard.drawdownText')} actions={<span className="subtle-value">{percent(a.currentDrawdown)}<small>{t('dashboard.current')}</small></span>}><DrawdownChart data={a.equity}/></Panel><Panel title={t('dashboard.closerLook')} className="risk-summary"><dl className="stat-list"><div><dt>{t('dashboard.averageWin')}</dt><dd className="positive">{money(a.averageWin,account.currency)}</dd></div><div><dt>{t('dashboard.averageLoss')}</dt><dd className="negative">{money(a.averageLoss,account.currency)}</dd></div><div><dt>{t('dashboard.expectancy')}</dt><dd>{money(a.expectancy,account.currency)}</dd></div><div><dt>{t('dashboard.averagePlannedR')}</dt><dd>{formatR(a.averagePlannedR,{signed:false})}</dd></div></dl><Link className="text-link" href="/statistics">{t('dashboard.exploreStats')}<ArrowUpRight size={15}/></Link></Panel></div><Panel title={t('dashboard.recent')} description={t('dashboard.recentText')} actions={<Link className="text-link" href="/journal">{t('dashboard.viewJournal')}<ArrowUpRight size={15}/></Link>}>{recent.length?<TradeTable trades={recent} band={account.breakEvenBand} currency={account.currency} onSelect={setSelected} compact/>:<Empty title={t('dashboard.cleanSlate')} description={t('dashboard.cleanSlateText')}/>}</Panel><Link href="/monte-carlo" className="simulation-callout"><span className="simulation-callout-icon"><Shuffle size={22}/></span><div><h3>{t('dashboard.exploreNext')}</h3><p>{t('dashboard.exploreNextText')}</p></div><span className="text-link">{t('dashboard.openMonte')}<ArrowUpRight size={17}/></span></Link></>}<AccountDialog key={`account-${newAccount}`} open={newAccount} onOpenChange={setNewAccount}/><ImportDialog open={importOpen} onOpenChange={setImportOpen}/><TradeDialog key={`trade-${newTrade}`} open={newTrade} onOpenChange={setNewTrade}/><TradeDetails key={selected?.id} trade={selected} onClose={()=>setSelected(null)}/></>;
}
