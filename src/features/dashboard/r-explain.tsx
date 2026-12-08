'use client';
import Link from 'next/link';
import {Check,TriangleAlert} from 'lucide-react';
import {Modal} from '@/components/ui';
import {money} from '@/lib/format';
import {useLanguage} from '@/lib/i18n';
import type {RAudit} from '@/lib/analytics/r-multiple';
import type {CountBy,TradingAccount} from '@/types/trading';
import {AccountDot,fill} from '@/features/workspace/account-scope';

const r=(v:number|null)=>v===null?'—':`${v>0?'+':''}${v.toFixed(2)}R`;
/** How the combined R is calculated, with each account and the data checks behind it. */
export function RExplain({audit,accounts,currency,countBy,onClose}:{audit:RAudit;accounts:TradingAccount[];currency:string;countBy:CountBy;onClose:()=>void}){
 const {t}=useLanguage(),byId=new Map(accounts.map(a=>[a.id,a]));
 const accountSum=audit.rows.reduce((s,row)=>s+(row.r??0),0),differs=countBy==='idea'&&audit.total.r!==null&&Math.abs(accountSum-audit.total.r)>0.005;
 return <Modal open onOpenChange={v=>{if(!v)onClose();}} title={t('raudit.title')} wide>
  <div className="r-formula"><strong>{t('raudit.formula')}</strong><p>{t('raudit.formulaText')}</p></div>
  <h3 className="r-section">{t('raudit.byAccount')}</h3>
  <div className="table-scroll"><table className="r-table"><thead><tr><th>{t('trade.accountColumn')}</th><th className="numeric">{t('raudit.net')}</th><th className="numeric">{t('raudit.avgRisk')}</th><th className="numeric">R</th></tr></thead>
   <tbody>{audit.rows.filter(row=>row.closed).map(row=>{const a=byId.get(row.accountId)!;return <tr key={row.accountId}><td><span className="table-account"><AccountDot color={a.color}/>{a.name} · {fill(t('raudit.trades'),{count:row.closed})}</span></td>
    <td className={`numeric ${row.netUsd>=0?'positive':'negative'}`}>{`${row.netUsd>0?'+':''}${money(row.netUsd,a.currency)}`}</td><td className="numeric">{row.averageRiskUsd===null?'—':money(row.averageRiskUsd,a.currency)}</td><td className={`numeric ${(row.r??0)>=0?'positive':'negative'}`}>{r(row.r)}</td></tr>;})}
   <tr className="total"><td>{t('overview.total')}{countBy==='idea'?` · ${t('scope.idea')}`:''}</td><td className={`numeric ${audit.total.netUsd>=0?'positive':'negative'}`}>{`${audit.total.netUsd>0?'+':''}${money(audit.total.netUsd,currency)}`}</td><td/><td className={`numeric ${(audit.total.r??0)>=0?'positive':'negative'}`}>{r(audit.total.r)}</td></tr></tbody></table></div>
  {differs&&<p className="r-note">{fill(t('raudit.perTradeNote'),{sum:r(accountSum)})}</p>}
  <p className="r-note">{fill(t('raudit.average'),{avg:r(audit.total.averageR),count:audit.total.unitsWithR})}</p>
  {audit.signDiffers&&<div className="r-warning">{t('raudit.signDiffers')}</div>}
  <h3 className="r-section">{t('raudit.checks')}</h3>
  <ul className="r-checks">
   {audit.estimated===0&&audit.missing===0?<li className="ok"><Check size={14}/>{t('raudit.allRisk')}</li>:null}
   {audit.estimated>0&&<li className="warn"><TriangleAlert size={14}/><span>{fill(t('raudit.estimated'),{count:audit.estimated})} <Link className="text-link" href="/journal?risk=estimated" onClick={onClose}>{t('raudit.fix')}</Link></span></li>}
   {audit.missing>0&&<li className="warn"><TriangleAlert size={14}/><span>{fill(t('raudit.missing'),{count:audit.missing,usd:money(audit.missingUsd,currency)})} <Link className="text-link" href="/journal?risk=missing" onClick={onClose}>{t('raudit.fix')}</Link></span></li>}
   <li className="ok"><Check size={14}/>{t('raudit.commission')}</li>
   <li className="ok"><Check size={14}/>{audit.open?fill(t('raudit.open'),{count:audit.open}):t('raudit.openNone')}</li>
  </ul>
 </Modal>;
}
