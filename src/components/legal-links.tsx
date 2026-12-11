'use client';

import Link from 'next/link';

import {useLanguage} from '@/lib/i18n';
import {LEGAL_PATHS} from '@/lib/legal/version';

/** "Aviso de Privacidad · Términos y Condiciones", shown in every footer. */
export function LegalLinks({className='legal-links'}:{className?:string}){
 const {t}=useLanguage();
 return <nav className={className} aria-label={t('legal.links')}>
  <Link href={LEGAL_PATHS.privacy}>{t('legal.privacy')}</Link>
  <Link href={LEGAL_PATHS.terms}>{t('legal.terms')}</Link>
 </nav>;
}

/** The registration consent label: the two document names are links that open in a new tab. */
export function ConsentLabel(){
 const {t}=useLanguage();
 const link=(href:string,label:string)=><a href={href} target="_blank" rel="noopener noreferrer">{label}<span className="sr-only"> {t('legal.newTab')}</span></a>;
 return <>{t('legal.consentBefore')}{link(LEGAL_PATHS.terms,t('legal.terms'))}{t('legal.consentAnd')}{link(LEGAL_PATHS.privacy,t('legal.privacy'))}</>;
}
