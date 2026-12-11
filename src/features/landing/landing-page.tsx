'use client';

import Image from 'next/image';
import {LegalLinks} from '@/components/legal-links';
import Link from 'next/link';
import {ArrowRight, BarChart3, BookOpen, ChevronRight, Landmark, MessageSquareQuote, ShieldCheck, Shuffle} from 'lucide-react';

import {Brand} from '@/components/app-shell';
import {LanguageSelect, ThemeSelect} from '@/components/preference-controls';
import {useLanguage, type MessageKey} from '@/lib/i18n';
import type {ReviewSubmission} from '@/types/reviews';

type PreviewImage={src:string;alt:string;width:number;height:number;sizes:string};

function ProductFrame({label,kind='chart',preview}:{label:string;kind?:'chart'|'table';preview?:PreviewImage}){
 return <figure className={`landing-frame ${kind}${preview?' preview-frame':''}`}>
  <figcaption><span>{label}</span></figcaption>
  {preview?<div className="landing-image-canvas"><Image src={preview.src} alt={preview.alt} width={preview.width} height={preview.height} sizes={preview.sizes} className="landing-preview-image"/></div>:kind==='table'?<div className="frame-canvas" aria-label={label}><div className="frame-table">{Array.from({length:6},(_,index)=><div key={index}><span/><span/><span/><span className={index%3===1?'loss':''}/></div>)}</div></div>:<div className="frame-canvas" aria-label={label}><div className="frame-metrics"><span/><span/><span/><span/></div><svg viewBox="0 0 600 210" role="img" aria-label={label}><path className="frame-grid" d="M0 35H600M0 88H600M0 141H600M0 194H600"/><path className="frame-line ghost" d="M0 178L48 147 97 160 148 104 196 128 250 89 305 111 353 65 401 93 451 41 503 57 552 29 600 44"/><path className="frame-line" d="M0 188L48 164 97 174 148 128 196 143 250 105 305 124 353 88 401 103 451 65 503 74 552 43 600 51"/></svg></div>}
 </figure>;
}

const faqs=Array.from({length:7},(_,index)=>[`landing.faq${index+1}`,`landing.faq${index+1}a`] as [MessageKey,MessageKey]);
const previews={
 hero:{src:'/landing/overview2.png',alt:'TRADEDATA dashboard screenshot',width:2016,height:1142,sizes:'(max-width: 900px) calc(100vw - 44px), 52vw'},
 journal:{src:'/landing/journal.png',alt:'TRADEDATA Trading Journal preview',width:2042,height:1268,sizes:'(max-width: 900px) calc(100vw - 44px), 56vw'},
 analytics:{src:'/landing/analytics.png',alt:'TRADEDATA Analytics dashboard preview',width:1308,height:1202,sizes:'(max-width: 900px) calc(100vw - 44px), 56vw'},
 probability:{src:'/landing/montecarlo.png',alt:'TRADEDATA Monte Carlo probability simulation preview',width:1425,height:1104,sizes:'(max-width: 900px) calc(100vw - 44px), 100vw'},
 funded:{src:'/landing/fundedacc.png',alt:'TRADEDATA Funded Accounts preview',width:1469,height:1071,sizes:'(max-width: 900px) calc(100vw - 44px), 56vw'},
} satisfies Record<string,PreviewImage>;

function reviewDate(value:string,language:'en'|'es'){
 return new Intl.DateTimeFormat(language==='es'?'es-MX':'en-US',{month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(value));
}

export function LandingPage({reviews}:{reviews:ReviewSubmission[]}){
 const {language,t}=useLanguage();
 return <div className="landing-page">
  <a className="skip-link" href="#landing-main">{t('app.skip')}</a>
  <header className="landing-header"><Link href="/" aria-label={t('landing.home')}><Brand/></Link><nav aria-label={t('landing.publicNavigation')}><a href="#product">{t('nav.product')}</a><a href="#how">{t('nav.how')}</a><a href="#analytics">{t('nav.analytics')}</a><a href="#simulation">{t('nav.simulation')}</a><a href="#faq">{t('nav.faq')}</a></nav><div className="landing-actions"><LanguageSelect compact/><ThemeSelect compact/><Link className="landing-login" href="/login">{t('nav.login')}</Link><Link className="button primary landing-start" href="/register">{t('nav.start')}<ArrowRight size={15}/></Link></div></header>
  <main id="landing-main">
   <section className="landing-hero" id="product"><div className="hero-copy"><span className="eyebrow">{t('landing.eyebrow')}</span><h1>{t('landing.titleA')}<br/><span>{t('landing.titleB')}</span></h1><p>{t('landing.lead')}</p><div className="hero-actions"><Link className="button primary" href="/register">{t('landing.primary')}<ArrowRight size={16}/></Link><a className="button secondary" href="#how">{t('landing.secondary')}</a></div><small>{t('landing.proof')}</small></div><div className="hero-stage"><div className="hero-axis"><span>01</span><span>{t('landing.signal')}</span><span>100</span></div><ProductFrame label={t('landing.preview')} preview={previews.hero}/></div></section>
   <section className="landing-section landing-how" id="how"><div className="section-intro"><span className="eyebrow">01 / PROCESS</span><h2>{t('landing.howTitle')}</h2><p>{t('landing.howText')}</p></div><ol>{([['landing.step1','landing.step1Text'],['landing.step2','landing.step2Text'],['landing.step3','landing.step3Text']] as [MessageKey,MessageKey][]).map(([title,body],index)=><li key={title}><span>0{index+1}</span><h3>{t(title)}</h3><p>{t(body)}</p></li>)}</ol></section>
   <section className="landing-feature" id="journal"><div className="feature-copy"><BookOpen size={22}/><span className="eyebrow">02 / JOURNAL</span><h2>{t('landing.journal')}</h2><p>{t('landing.journalText')}</p><Link href="/register">{t('landing.cta')}<ChevronRight size={16}/></Link></div><ProductFrame label={t('landing.journalImage')} kind="table" preview={previews.journal}/></section>
   <section className="landing-feature reverse" id="analytics"><div className="feature-copy"><BarChart3 size={22}/><span className="eyebrow">03 / ANALYTICS</span><h2>{t('landing.statistics')}</h2><p>{t('landing.statisticsText')}</p></div><ProductFrame label={t('landing.statsImage')} preview={previews.analytics}/></section>
   <section className="landing-simulation" id="simulation"><div className="section-intro"><Shuffle size={22}/><span className="eyebrow">04 / PROBABILITY</span><h2>{t('landing.monte')}</h2><p>{t('landing.monteText')}</p></div><ProductFrame label={t('landing.monteImage')} preview={previews.probability}/></section>
   <section className="landing-feature reverse" id="funded"><div className="feature-copy"><Landmark size={22}/><span className="eyebrow">05 / FUNDED ACCOUNTS</span><h2>{t('landing.fundedTitle')}</h2><p>{t('landing.fundedText')}</p></div><ProductFrame label={t('landing.fundedImage')} kind="table" preview={previews.funded}/></section>
   <section className="landing-reviews" id="reviews"><div className="section-intro"><span className="eyebrow">06 / REVIEWS</span><h2>{t('landing.reviewsTitle')}</h2><p>{t('landing.reviewsText')}</p></div>{reviews.length?<div className="reviews-grid">{reviews.map(review=><article className="landing-review-card" key={review.id}><MessageSquareQuote size={19}/><p>“{review.reviewText}”</p><footer><strong>{review.reviewerName}</strong><span>{reviewDate(review.approvedAt||review.submittedAt,language)}</span></footer></article>)}</div>:<div className="reviews-empty"><MessageSquareQuote size={22}/><p>{t('landing.reviewsEmpty')}</p></div>}</section>
   <section className="landing-philosophy" aria-label={t('landing.principlesLabel')}>{([['landing.data','landing.dataText'],['landing.discipline','landing.disciplineText'],['landing.probability','landing.probabilityText'],['landing.transparency','landing.transparencyText']] as [MessageKey,MessageKey][]).map(([title,body],index)=><article key={title}><span>0{index+1}</span><h2>{t(title)}</h2><p>{t(body)}</p></article>)}</section>
   <section className="landing-future"><ShieldCheck size={25}/><div><span className="eyebrow">TRADEDATA / NEXT</span><h2>{t('landing.future')}</h2><p>{t('landing.futureText')}</p></div><Link className="button primary" href="/register">{t('landing.cta')}<ArrowRight size={16}/></Link></section>
   <section className="landing-faq" id="faq"><div className="section-intro"><span className="eyebrow">08 / FAQ</span><h2>{t('landing.faqTitle')}</h2></div><div>{faqs.map(([question,answer],index)=><details key={question} open={index===0}><summary>{t(question)}<span>+</span></summary><p>{t(answer)}</p></details>)}</div></section>
  </main>
  <footer className="landing-footer"><div><Brand/><p>{t('landing.footerText')}</p></div><div><strong>{t('nav.product')}</strong><a href="#how">{t('nav.how')}</a><a href="#analytics">{t('nav.analytics')}</a><a href="#simulation">{t('nav.simulation')}</a></div><div><strong>{t('landing.legal')}</strong><LegalLinks className="landing-legal-links"/></div><div><a className="landing-contact" href="mailto:tradedata.contact1@gmail.com">{t('landing.contact')}</a><a href="mailto:tradedata.contact1@gmail.com">tradedata.contact1@gmail.com</a></div><small>{t('landing.copyright')}</small></footer>
 </div>;
}
