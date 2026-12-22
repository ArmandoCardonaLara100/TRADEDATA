'use client';

import {ArrowLeft,ShieldCheck} from 'lucide-react';
import {InstrumentIcon} from '@/components/instrument-icon';
import {Brand} from '@/components/app-shell';
import {LanguageSelect,ThemeSelect} from '@/components/preference-controls';
import {EvidenceImage} from '@/features/journal/evidence-image';
import {signedMoney,formatR,formatDate} from '@/lib/format';
import {fill} from '@/lib/message-format';
import {ReportBlock} from '@/features/community/report-block';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import type {SharedTrade} from '@/types/shared-trade';

const evidenceLabelKeys=['journal.evidence.direction','journal.evidence.context','journal.evidence.narrative','journal.evidence.modelEntry'] as const;


export function SharedTradePage({token,trade,signedIn=false}:{token:string;trade:SharedTrade|null;signedIn?:boolean}){
 const {t}=useLanguage();
 if(!trade)return <main className="share-page share-unavailable"><header className="share-public-header"><a className="share-home" href="https://tradingdata.tech/" aria-label={t('share.back')}><ArrowLeft size={17}/><Brand themeAware/></a><div><LanguageSelect compact/><ThemeSelect compact/></div></header><section className="share-unavailable-card"><ShieldCheck size={25}/><span className="eyebrow">TRADEDATA / SHARE</span><h1>{t('share.unavailable')}</h1><p>{t('share.unavailableText')}</p><a className="button primary" href="https://tradingdata.tech/">{t('share.back')}</a></section></main>;
 const resultLabel=trade.outcome==='breakeven'?t('share.breakEven'):trade.outcome==='open'?t('share.incomplete'):trade.outcome==='win'?t('share.win'):t('share.loss');
 const r=trade.realizedR;
 return <main className="share-page">
  <header className="share-public-header"><a className="share-home" href="https://tradingdata.tech/" aria-label={t('share.back')}><ArrowLeft size={17}/><Brand themeAware/></a><div><LanguageSelect compact/><ThemeSelect compact/></div></header>
  <article className="shared-trade-card">
   {trade.access==='owner'&&trade.state!=='visible'&&<p className="state-note">{t(trade.state==='pending'?'cm.state.pending':'cm.state.hidden')}</p>}
   {trade.access==='owner'&&trade.visibility==='private'&&<p className="info-note">{t('cm.share.privateHint')}</p>}
   <header className="shared-trade-heading"><div><span className="eyebrow">{t('cm.card.title')}</span>
    <h1 className="inline-instrument"><InstrumentIcon symbol={trade.symbol} size={22}/>{trade.symbol||t('journal.unspecified')}{trade.direction&&<span className={`direction-badge ${trade.direction}`}>{t(`share.${trade.direction}` as MessageKey)}</span>}</h1>
    <p>{trade.date?formatDate(trade.date):t('journal.noDate')} · {trade.owner.username?<a className="text-link" href={`/@${trade.owner.username}`}>{fill(t('cm.card.by'),{name:trade.owner.name})}</a>:fill(t('cm.card.by'),{name:trade.owner.name})}</p></div>
    <div className="shared-card-actions">{signedIn&&trade.access!=='owner'&&trade.owner.id&&<ReportBlock targetType="card" targetId={trade.shareId} userId={trade.owner.id} name={trade.owner.name}/>}<ShieldCheck size={21} aria-label={t('share.secure')}/></div></header>
   <div className="shared-trade-result"><span className={`outcome-badge ${trade.outcome}`}>{resultLabel}</span>
    <strong className={r===null?'muted':r>=0?'positive':'negative'} aria-label={t('cm.card.realizedR')}>{r===null?t('journal.awaitingResult'):formatR(r)}</strong>
    {trade.result!==null?<span className={Number(trade.result)>=0?'positive':'negative'}>{signedMoney(Number(trade.result),trade.currency)}</span>:<span className="muted small">{t('cm.card.amountHidden')}</span>}</div>
   {trade.note&&<section className="shared-trade-notes"><h2>{t('cm.card.note')}</h2><p>{trade.note}</p></section>}
   {trade.evidence.some(Boolean)&&<section className="shared-trade-evidence"><div><span className="eyebrow">{t('share.visualRecord')}</span><h2>{t('journal.evidenceTitle')}</h2></div><div className="trade-evidence-grid">{trade.evidence.map((present,index)=>present&&<div className="trade-evidence-slot" key={index}><strong>{t(evidenceLabelKeys[index])}</strong><EvidenceImage src={`/api/share/${token}/evidence?slot=${index+1}`} alt={`${t('journal.evidencePreview')}: ${t(evidenceLabelKeys[index])}`} openLabel={`${t('journal.openPreview')}: ${t(evidenceLabelKeys[index])}`} closeLabel={t('journal.closePreview')}/></div>)}</div></section>}
   <footer className="shared-trade-footer"><ShieldCheck size={15}/><span>{t('share.privacy')}</span></footer>
  </article>
 </main>;
}
