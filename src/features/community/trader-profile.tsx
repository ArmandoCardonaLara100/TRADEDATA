'use client';
import {useState} from 'react';
import Link from 'next/link';
import {ArrowLeft,BadgeCheck,UserPlus,UserCheck,Users} from 'lucide-react';
import {ResponsiveContainer,AreaChart,Area,XAxis,YAxis,CartesianGrid,ReferenceLine} from 'recharts';
import {Brand} from '@/components/app-shell';
import {LanguageSelect,ThemeSelect} from '@/components/preference-controls';
import {Button,ErrorMessage} from '@/components/ui';
import {ReportBlock} from './report-block';
import {api,message} from '@/lib/client';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {fill} from '@/lib/message-format';
import {formatMonth,formatR,percent,signedMoney,number} from '@/lib/format';

export type PublicProfile={status:'ok';id:string;mine:boolean;public:boolean;name:string;username:string;avatar:string|null;since:string;country:string|null;
 markets:string[];instruments:string[];methodology:string[];relation:'none'|'following'|'follower'|'friends'|null;followers:number;following:number};
type Stats={period:string;currency:string;closed:number;trades?:number;winRate?:number;averageR?:number|null;profitFactor?:number|null;maxDrawdownPct?:number;rCurve?:number[];netProfit?:number}|null;

const flag=(code:string)=>code.replace(/./g,c=>String.fromCodePoint(127397+c.charCodeAt(0)));

export function TraderProfile({profile:p,stats,signedIn}:{profile:PublicProfile|null;stats:Stats;signedIn:boolean}){
 const {t}=useLanguage(),[relation,setRelation]=useState(p?.relation??null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[gone,setGone]=useState(false);
 const header=<header className="share-public-header"><Link className="share-home" href="/" aria-label={t('share.back')}><ArrowLeft size={17}/><Brand themeAware/></Link><div><LanguageSelect compact/><ThemeSelect compact/></div></header>;
 if(!p||gone)return <main className="share-page share-unavailable">{header}<section className="share-unavailable-card"><Users size={25}/><h1>{t('cm.unavailable')}</h1><p>{t('cm.unavailableText')}</p></section></main>;
 async function follow(on:boolean){setBusy(true);setError('');try{const r=await api<{relation:typeof relation}>('/api/community/follow',{method:'POST',body:JSON.stringify({userId:p!.id,follow:on})});setRelation(r.relation);}catch(e){setError(message(e));}finally{setBusy(false);}}
 const initials=p.name.split(/\s+/).map(w=>w[0]).join('').slice(0,2).toUpperCase();
 return <main className="share-page trader-profile">
  {header}
  <article className="shared-trade-card">
   {p.mine&&!p.public&&<p className="info-note">{t('cm.privatePreview')} <Link className="text-link" href="/settings?tab=profile">{t('cm.editProfile')}</Link></p>}
   <header className="profile-head">
    {p.avatar?<img className="profile-avatar" src={p.avatar} alt=""/>:<span className="profile-avatar initials" aria-hidden="true">{initials}</span>}
    <div className="profile-id"><h1>{p.name}</h1><p className="muted">@{p.username}{p.country&&<> · <span aria-label={p.country}>{flag(p.country)}</span> {p.country}</>} · {fill(t('cm.since'),{date:formatMonth(p.since)})}</p>
     <p className="muted small">{fill(t('cm.followers'),{count:p.followers})} · {fill(t('cm.followingCount'),{count:p.following})}</p></div>
    <div className="profile-actions">
     {p.mine?<Link className="button secondary" href="/settings?tab=profile">{t('cm.editProfile')}</Link>:signedIn?<>
      {relation==='friends'?<Button variant="secondary" loading={busy} onClick={()=>void follow(false)} title={t('cm.unfollow')}><Users size={15}/>{t('cm.friends')}</Button>
       :relation==='following'?<Button variant="secondary" loading={busy} onClick={()=>void follow(false)} title={t('cm.unfollow')}><UserCheck size={15}/>{t('cm.following')}</Button>
       :<Button loading={busy} onClick={()=>void follow(true)}><UserPlus size={15}/>{t('cm.follow')}</Button>}
      {relation==='follower'&&<span className="muted small">{t('cm.followsYou')}</span>}
      <ReportBlock targetType="profile" targetId={p.id} userId={p.id} name={p.name} onNotice={setNotice} onBlocked={()=>setGone(true)}/>
     </>:<Link className="button" href="/login"><UserPlus size={15}/>{t('cm.follow')}</Link>}
    </div>
   </header>
   <ErrorMessage error={error}/>{notice&&<p className="info-note" role="status">{notice}</p>}
   {(p.methodology.length>0||p.markets.length>0||p.instruments.length>0)&&<div className="profile-tags">
    {p.methodology.map(m=><span key={m} className="tag strong">{t(`cm.method.${m}` as MessageKey)}</span>)}
    {p.markets.map(m=><span key={m} className="tag">{t(`cm.market.${m}` as MessageKey)}</span>)}
    {p.instruments.map(i=><span key={i} className="tag mono">{i}</span>)}
   </div>}
   {stats&&<section className="verified-stats">
    <header><h2>{t('cm.statsBlock')}</h2><span className="verified-badge" title={t('cm.verifiedHint')}><BadgeCheck size={15}/>{t('cm.verified')}</span></header>
    <p className="muted small">{t(`cm.period.${stats.period}` as MessageKey)}</p>
    {stats.closed===0?<p className="muted">{t('cm.statsEmpty')}</p>:<>
     <dl className="verified-grid">
      {stats.trades!==undefined&&<div><dt>{t('cm.stat.trades')}</dt><dd>{number(stats.trades,0)}</dd></div>}
      {stats.winRate!==undefined&&<div><dt>{t('cm.stat.win_rate')}</dt><dd>{percent(stats.winRate*100)}</dd></div>}
      {stats.averageR!==undefined&&<div><dt>{t('cm.stat.avg_r')}</dt><dd>{stats.averageR===null?'—':formatR(stats.averageR)}</dd></div>}
      {stats.profitFactor!==undefined&&<div><dt>{t('cm.stat.profit_factor')}</dt><dd>{stats.profitFactor===null?'—':number(stats.profitFactor,2)}</dd></div>}
      {stats.maxDrawdownPct!==undefined&&<div><dt>{t('cm.stat.max_drawdown')}</dt><dd>{percent(stats.maxDrawdownPct)}</dd></div>}
      {stats.netProfit!==undefined&&<div><dt>{t('cm.stat.net')}</dt><dd className={stats.netProfit>=0?'positive':'negative'}>{signedMoney(stats.netProfit,stats.currency)}</dd></div>}
     </dl>
     {stats.rCurve&&stats.rCurve.length>1&&<div className="verified-curve" role="img" aria-label={t('cm.stat.r_curve')}><h3>{t('cm.stat.r_curve')}</h3>
      <ResponsiveContainer width="100%" height={180}><AreaChart data={stats.rCurve.map((v,i)=>({i,v}))} margin={{top:6,right:8,left:0,bottom:0}}>
       <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false}/><XAxis dataKey="i" hide/><YAxis width={58} stroke="var(--muted)" fontSize={11} tickLine={false} axisLine={false} tickFormatter={v=>formatR(Number(v))}/>
       <ReferenceLine y={0} stroke="var(--muted)"/><Area dataKey="v" stroke="var(--primary)" fill="var(--primary)" fillOpacity={0.15} isAnimationActive={false}/>
      </AreaChart></ResponsiveContainer></div>}
    </>}
   </section>}
  </article>
 </main>;
}
