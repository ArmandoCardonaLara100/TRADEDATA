'use client';
import Link from 'next/link';
import {BookOpen,ChartNoAxesColumn,Shuffle,Users,X,type LucideIcon} from 'lucide-react';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {useGuide} from '@/features/guide/guide';
import {useWorkspace} from '@/features/workspace/context';
import {useShellUser} from '@/components/app-shell';

const DAY=86_400_000;
/**
 * "¿Qué incluye TradeData?" applies during the account's first 30 days or while it has fewer than 10
 * saved trades. Hidden with ✕ (saved per user) until Help shows it again; shown again it stays even
 * when it no longer applies.
 */
export function overviewVisible({hidden,createdAt,trades,now=Date.now()}:{hidden:boolean|null|undefined;createdAt:string|null|undefined;trades:number;now?:number}){
 if(hidden===true)return false;
 if(hidden===false)return true;
 const created=createdAt?Date.parse(createdAt):NaN;
 return (Number.isFinite(created)&&now-created<30*DAY)||trades<10;
}

const CARDS:{key:string;href:string;icon:LucideIcon}[]=[
 {key:'journal',href:'/journal',icon:BookOpen},
 {key:'statistics',href:'/statistics',icon:ChartNoAxesColumn},
 {key:'monte',href:'/funding-simulator',icon:Shuffle},
 {key:'friends',href:'/friends',icon:Users},
];

export function OverviewCard(){
 const g=useGuide(),{t}=useLanguage(),user=useShellUser(),ws=useWorkspace() as unknown as {progress?:{trades?:number}};
 if(!g||g.touring)return null;
 const trades=ws.progress?.trades??0;
 if(!overviewVisible({hidden:g.guide.overviewHidden,createdAt:user?.createdAt,trades}))return null;
 return <section id="overview-card" className="overview-card" aria-labelledby="overview-card-title">
  <div className="overview-card-head">
   <div><h2 id="overview-card-title">{t('overviewCard.title')}</h2><p>{t('overviewCard.text')}</p></div>
   <div className="overview-card-actions">
    <button type="button" className="text-link" onClick={()=>{g.update({welcomeSeen:true});g.startFullTour();}}>{t('overviewCard.tour')}</button>
    <button type="button" className="icon-button" aria-label={t('overviewCard.dismiss')} title={t('overviewCard.dismiss')} onClick={()=>g.update({overviewHidden:true})}><X size={16}/></button>
   </div>
  </div>
  <ul className="overview-card-grid">{CARDS.map(({key,href,icon:Icon})=><li key={key}><Link href={href} className="overview-feature">
   <Icon size={20} aria-hidden="true"/><strong>{t(`overviewCard.${key}.title` as MessageKey)}</strong><span>{t(`overviewCard.${key}.text` as MessageKey)}</span></Link></li>)}</ul>
 </section>;
}
