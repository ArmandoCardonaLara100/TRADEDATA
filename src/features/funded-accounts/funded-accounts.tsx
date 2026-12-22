'use client';
import {fill} from '@/lib/message-format';
import {useState} from 'react';
import Link from 'next/link';
import {Info,ArrowUpRight} from 'lucide-react';
import {PageHeading,Panel,Field,Button} from '@/components/ui';
import {calculateBankroll} from '@/lib/calculations/bankroll';
import {bankrollSchema} from '@/lib/validation/schemas';
import {money,percent,number} from '@/lib/format';
import {ScenarioActions} from '@/features/workspace/scenarios';
import {useWorkspace} from '@/features/workspace/context';
import {useLanguage} from '@/lib/i18n';
import type {BankrollInput} from '@/types/trading';
import {NumericInput} from '@/components/numeric-input';
import {useAnalyticsView} from '@/lib/analytics/client';
import {AccountStagesView} from './account-stages';
const defaults:BankrollInput={accountSize:6000,accounts:5,accountCost:27.2,withdrawals:1,withdrawalAmount:120,passRate:.33};
export function FundedAccounts(){
 useAnalyticsView('funded_accounts','funded_accounts_viewed');const {t}=useLanguage();
 const [tab,setTab]=useState<'stages'|'bankroll'>('stages');
 return <><div className="segmented page-tabs" role="tablist" aria-label={t('app.funded')} data-tour="funded-tabs">{(['stages','bankroll'] as const).map(value=><button key={value} type="button" role="tab" aria-selected={tab===value} className={tab===value?'selected':''} onClick={()=>setTab(value)}>{t(value==='stages'?'stages.tabStages':'stages.tabBankroll')}</button>)}</div>{tab==='stages'?<AccountStagesView/>:<BankrollPlanner/>}</>;
}
function BankrollPlanner(){const {lastSimulation}=useWorkspace(),{t}=useLanguage();const [input,setInput]=useState(defaults);const validated=bankrollSchema.safeParse(input),result=validated.success?calculateBankroll(validated.data):null;const update=(key:keyof BankrollInput,value:number)=>setInput(old=>({...old,[key]:value}));
 const rows=[[t('funded.investment'),money(result?.investment??null)],[t('funded.projectedAccounts'),number(result?.funded??null,0)],[t('funded.received'),money(result?.total??null)],[t('funded.effectiveCost'),money(result?.realCostPerAccount??null)],[t('funded.breakEvenNeeded'),number(result?.breakEvenFundedAccounts??null,0)]];
 return <><PageHeading eyebrow={t('page.fundedEyebrow')} title={t('page.fundedTitle')} description={t('page.fundedDescription')} actions={<ScenarioActions kind="bankroll" input={input} onLoad={raw=>setInput(bankrollSchema.parse(raw))}/>}/><div className="two-panel-layout" data-tour="funded-main"><Panel title={t('funded.assumptions')} description={t('funded.assumptionsText')}><div className="panel-body form-stack"><div className="form-grid"><Field label={t('funded.accountSize')} hint={t('funded.accountSizeHint')}><NumericInput min={.01} max={1e12} step="any" value={input.accountSize} onValueChange={value=>update('accountSize',value)}/></Field><Field label={t('funded.accounts')}><NumericInput min={0} max={100000} step={1} value={input.accounts} onValueChange={value=>update('accounts',value)}/></Field><Field label={t('funded.cost')}><NumericInput min={0} max={1e9} step="any" value={input.accountCost} onValueChange={value=>update('accountCost',value)}/></Field><Field label={t('funded.withdrawals')}><NumericInput min={0} max={10000} step={1} value={input.withdrawals} onValueChange={value=>update('withdrawals',value)}/></Field></div><Field label={t('funded.amount')} hint={t('funded.amountHint')}><NumericInput min={0} max={1e9} step="any" value={input.withdrawalAmount} onValueChange={value=>update('withdrawalAmount',value)}/></Field><Field label={t('funded.passRate')} hint={t('funded.passRateHint')}><NumericInput min={0} max={100} step="any" value={input.passRate} scale={100} onValueChange={value=>update('passRate',value)}/></Field>{lastSimulation?<Button variant="secondary" onClick={()=>setInput(value=>({...value,passRate:lastSimulation.passRate}))}>{fill(t('funded.useLatest'),{value:percent(lastSimulation.passRate*100,1)})}</Button>:<Link href="/monte-carlo" className="text-link">{t('funded.runSimulation')}<ArrowUpRight size={14}/></Link>}</div></Panel><div><Panel className="bankroll-result"><span className="eyebrow">{t('funded.projected')}</span><h2 className={result&&result.net>=0?'positive':'negative'}>{money(result?.net??null)}</h2><p>{result?.roi===null?t('funded.roiUnavailable'):fill(t('funded.roi'),{value:percent(result?result.roi!*100:null)})}</p><dl className="stat-list">{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><div className="formula-note">{t('funded.formula').split('\n').map(line=><span key={line}>{line}<br/></span>)}</div>{!validated.success&&<p className="error-message" role="alert">{t('funded.invalid')}</p>}{result&&result.funded===0&&<p className="disclosure-note">{t('funded.none')}</p>}</Panel><div className="disclosure-note"><Info size={15}/><span>{t('funded.disclosure')}</span></div></div></div><details className="panel methodology"><summary>{t('funded.methodology')}</summary><p>{t('funded.method1')}</p><p>{t('funded.method2')}</p></details></>;
}
