'use client';
import Link from 'next/link';
import {useState} from 'react';
import {ArrowRight,FileDown,History,Landmark} from 'lucide-react';
import {PageHeading} from '@/components/ui';
import {useLanguage} from '@/lib/i18n';
import {ExportPdfDialog} from '@/features/report/export-pdf';

/**
 * Importar y exportar: three ways in, each the existing flow — the import wizard (another journal),
 * the same wizard on the broker source (as the "Importar" menus open it), and the PDF report dialog.
 */
export function ImportExportHub(){
 const {t}=useLanguage(),[pdf,setPdf]=useState(false);
 return <>
  <PageHeading eyebrow={t('hub.eyebrow')} title={t('hub.title')} description={t('hub.description')}/>
  <ul className="hub-grid">
   <li><Link className="hub-card" href="/journal/import"><History size={22} aria-hidden="true"/><strong>{t('hub.journal.title')}</strong><span>{t('hub.journal.text')}</span><em>{t('hub.open')}<ArrowRight size={14} aria-hidden="true"/></em></Link></li>
   <li><Link className="hub-card" href="/journal/import?source=metatrader"><Landmark size={22} aria-hidden="true"/><strong>{t('hub.broker.title')}</strong><span>{t('hub.broker.text')}</span><em>{t('hub.open')}<ArrowRight size={14} aria-hidden="true"/></em></Link></li>
   <li><button type="button" className="hub-card" aria-haspopup="dialog" onClick={()=>setPdf(true)}><FileDown size={22} aria-hidden="true"/><strong>{t('hub.pdf.title')}</strong><span>{t('hub.pdf.text')}</span><em>{t('hub.open')}<ArrowRight size={14} aria-hidden="true"/></em></button></li>
  </ul>
  <p className="hub-note"><Link className="text-link" href="/settings">{t('hub.history')}</Link></p>
  <ExportPdfDialog open={pdf} onOpenChange={setPdf}/>
 </>;
}
