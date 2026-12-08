'use client';
import {useMemo,useState} from 'react';
import {Search} from 'lucide-react';
import {Button,PageHeading,Panel} from '@/components/ui';
import {useLanguage} from '@/lib/i18n';
import {HELP} from '@/lib/help-content';
import {fill} from '@/features/workspace/account-scope';
import {useGuide} from './guide';

/** Every explanation in one place, searchable. */
export function HelpCenter(){
 const {t,language}=useLanguage(),g=useGuide(),[q,setQ]=useState(''),topics=HELP[language==='es'?'es':'en'];
 const fold=(s:string)=>s.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
 const results=useMemo(()=>{const n=fold(q.trim());return topics.map(topic=>({...topic,faq:topic.faq.filter(f=>!n||fold(`${topic.title} ${f.q} ${f.a}`).includes(n))})).filter(topic=>topic.faq.length);},[q,topics]);
 return <>
  <PageHeading eyebrow={t('guide.helpEyebrow')} title={t('guide.helpCenter')} description={t('guide.helpCenterText')}/>
  <label className="search-box help-search"><Search size={16}/><span className="sr-only">{t('guide.search')}</span><input className="filter-control" placeholder={t('guide.search')} value={q} onChange={e=>setQ(e.target.value)}/></label>
  {!results.length&&<p className="table-status">{t('guide.noResults')}</p>}
  <div className="help-grid">{results.map(topic=><Panel key={topic.module} title={topic.title}><dl className="help-list">{topic.faq.map(f=><div key={f.q}><dt>{f.q}</dt><dd>{f.a}</dd></div>)}</dl></Panel>)}</div>
  {g&&<Panel className="section-gap"><div className="setting-row"><div><h3>{t('guide.resetTitle')}</h3><p>{t('guide.resetText')}</p></div><div className="inline-actions">
   <Button variant="secondary" onClick={()=>g.update({welcomeSeen:false})}>{t('guide.showWelcome')}</Button>
   <Button onClick={()=>g.reset()}>{fill(t('guide.resetTours'),{count:topics.length})}</Button></div></div></Panel>}
 </>;
}
