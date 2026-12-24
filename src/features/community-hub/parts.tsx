'use client';
/** Small shared pieces of the community (Step 11): icons, author line, trade card, gate notices, image picker. */
import {useEffect,useState,type ReactNode} from 'react';
import Link from 'next/link';
import {ArrowLeftRight,BadgeCheck,Bitcoin,Brain,CalendarClock,ChartLine,Coins,GraduationCap,ImagePlus,Landmark,MessagesSquare,X,type LucideIcon} from 'lucide-react';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {fill} from '@/lib/message-format';
import {formatDate,formatR,number,signedMoney,signedPercent} from '@/lib/format';
import {timeAgo} from '@/features/notifications/bell';
import type {Author,CommunityCard,CommunityDetail,CommunitySummary} from '@/types/community';

const ICONS:Record<string,LucideIcon>={'messages-square':MessagesSquare,'graduation-cap':GraduationCap,'arrow-left-right':ArrowLeftRight,coins:Coins,'chart-line':ChartLine,bitcoin:Bitcoin,'calendar-clock':CalendarClock,landmark:Landmark,brain:Brain};
export function CommunityIcon({icon,size=20}:{icon:string;size?:number}){const Icon=ICONS[icon]??MessagesSquare;return <span className="ch-icon" aria-hidden="true"><Icon size={size}/></span>;}
export const communityName=(c:{nameEs:string;nameEn:string},language:string)=>language==='en'?c.nameEn:c.nameEs;
export const communityDescription=(c:CommunitySummary,language:string)=>language==='en'?c.descriptionEn:c.descriptionEs;
export const membersLabel=(n:number,t:(k:MessageKey)=>string)=>n===1?t('ch.member1'):fill(t('ch.members'),{n:number(n,0)});
const initialsOf=(name:string)=>name.split(/[\s._-]+/).map(w=>w[0]).join('').slice(0,2).toUpperCase()||'?';

export function Avatar({author,size=34}:{author:{name:string;avatar?:string|null};size?:number}){
 return author.avatar?<img className="ch-avatar" src={author.avatar} alt="" width={size} height={size}/>:<span className="ch-avatar initials" style={{width:size,height:size}} aria-hidden="true">{initialsOf(author.name)}</span>;
}
/** Name, @usuario (a link to the public profile) and the verified badge, which the database decides. */
export function AuthorLine({author,mine,createdAt,children}:{author:Author;mine?:boolean;createdAt?:string;children?:ReactNode}){
 const {t}=useLanguage();
 return <div className="ch-author"><Avatar author={author}/><div className="ch-author-text">
  <span className="ch-author-name"><strong>{mine?t('ch.you'):author.name}</strong>{author.verified&&<BadgeCheck size={15} className="ch-verified" aria-label={t('ch.verified')}/>}
   {author.username&&<Link className="muted" href={`/@${author.username}`}>@{author.username}</Link>}</span>
  {(createdAt||children)&&<span className="ch-meta">{createdAt&&<time dateTime={createdAt} title={formatDate(createdAt,{withTime:true})}>{timeAgo(createdAt,t)}</time>}{children}</span>}
 </div></div>;
}

/** A trade card inside a post: the Compartir card's allowlist. R and % always; money only when the owner shows it. */
export function TradeCardMini({card}:{card:CommunityCard}){
 const {t}=useLanguage();
 if(!card.available)return <div className="ch-card unavailable">{t('ch.card.unavailable')}</div>;
 const tone=card.outcome==='win'?'positive':card.outcome==='loss'?'negative':'';
 return <div className="ch-card"><div className="ch-card-head"><span className="eyebrow">{t('ch.card.title')}</span><strong>{card.symbol||t('journal.unspecified')}</strong>
   {card.direction&&<span className={`direction-badge ${card.direction}`}>{t(`share.${card.direction}` as MessageKey)}</span>}<span className="muted small">{card.date?formatDate(card.date):''}</span></div>
  <div className="ch-card-metrics">
   <div><span>{t('ch.card.r')}</span><strong className={tone}>{formatR(card.realizedR)}</strong></div>
   <div><span>{t('ch.card.pct')}</span><strong className={tone}>{card.resultPct===null?'—':signedPercent(card.resultPct)}</strong></div>
   {card.result!==null&&<div><span>{t('ch.card.money')}</span><strong className={tone}>{signedMoney(Number(card.result),card.currency)}</strong></div>}
  </div>
  {card.note&&<p className="ch-card-note">{card.note}</p>}
 </div>;
}

/** Why the composer is closed (or limited), from the community's own status. */
export function GateNotice({detail}:{detail:CommunityDetail}){
 const {t}=useLanguage();
 if(detail.suspended)return <p className="state-note" role="status">{t('ch.suspended')}</p>;
 if(!detail.canPost)return <p className="info-note">{t('ch.gateRules')} <Link className="text-link" href="/settings?tab=profile">{t('ch.goSettings')}</Link></p>;
 if(!detail.joined)return <p className="info-note">{t('ch.joinToPost')}</p>;
 return detail.newAccount?<p className="muted small">{t('ch.newAccount')}</p>:null;
}

/** Up to `max` images, previewed locally; the server checks the type (by its bytes) and the size. */
export function ImagePicker({files,onChange,max,label}:{files:File[];onChange:(f:File[])=>void;max:number;label:string}){
 const {t}=useLanguage(),[urls,setUrls]=useState<string[]>([]);
 useEffect(()=>{const u=files.map(f=>URL.createObjectURL(f));setUrls(u);return ()=>u.forEach(x=>URL.revokeObjectURL(x));},[files]);
 return <div className="ch-images">
  {urls.map((u,i)=><span key={u} className="ch-thumb"><img src={u} alt=""/><button type="button" className="icon-button" aria-label={t('ch.cancel')} onClick={()=>onChange(files.filter((_,k)=>k!==i))}><X size={13}/></button></span>)}
  {files.length<max&&<label className="ch-add-image"><ImagePlus size={16}/><span>{label}</span><input type="file" accept="image/png,image/jpeg,image/webp" multiple={max>1} className="sr-only"
   onChange={e=>{const add=[...(e.target.files??[])];e.target.value='';onChange([...files,...add].slice(0,max));}}/></label>}
 </div>;
}

export function PostImages({kind,id,count}:{kind:'post'|'comment';id:string;count:number}){
 if(!count)return null;
 return <div className={`ch-gallery n${Math.min(count,4)}`}>{Array.from({length:count},(_,i)=><a key={i} href={`/api/community/media/${kind}/${id}/${i+1}`} target="_blank" rel="noopener"><img src={`/api/community/media/${kind}/${id}/${i+1}`} alt="" loading="lazy"/></a>)}</div>;
}
