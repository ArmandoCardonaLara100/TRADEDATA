'use client';
import {createContext,useCallback,useContext,useEffect,useLayoutEffect,useMemo,useState,type ReactNode} from 'react';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {Check,ChevronDown,CircleHelp,Compass,X} from 'lucide-react';
import {Button,Modal} from '@/components/ui';
import {api} from '@/lib/client';
import {useLanguage} from '@/lib/i18n';
import {helpFor,moduleForPath,type HelpModule,type TourStep} from '@/lib/help-content';
import {useWorkspace} from '@/features/workspace/context';
import {fill} from '@/features/workspace/account-scope';

export type GuideState={welcomeSeen:boolean;tours:Record<string,'done'|'skipped'>;tips:boolean;checklistHidden:boolean};
type GuideContext={guide:GuideState;update:(patch:Partial<GuideState>)=>void;reset:()=>void;startTour:(module?:HelpModule|null)=>void;openHelp:()=>void;module:HelpModule|null};
const Ctx=createContext<GuideContext|null>(null);
export const useGuide=()=>useContext(Ctx);
const fallback:GuideState={welcomeSeen:true,tours:{},tips:false,checklistHidden:true};

/**
 * Optional, contextual help. A short welcome the first time; a tour per screen
 * that only starts when asked (or offered once, discreetly, if tips are on);
 * a help drawer with short answers; a getting-started checklist on the overview.
 * Everything is remembered per account, and can be restarted at any time.
 */
export function GuideProvider({children}:{children:ReactNode}){
 const ws=useWorkspace(),pathname=usePathname(),module=moduleForPath(pathname);
 const [guide,setGuide]=useState<GuideState>(()=>(ws as unknown as {guide?:GuideState}).guide??fallback);
 const [tour,setTour]=useState<{module:HelpModule;steps:TourStep[];index:number}|null>(null),[help,setHelp]=useState(false);
 const {language}=useLanguage(),lang=language==='es'?'es':'en';
 const update=useCallback((patch:Partial<GuideState>)=>{setGuide(g=>({...g,...patch,tours:{...g.tours,...(patch.tours||{})}}));void api('/api/preferences',{method:'PATCH',body:JSON.stringify({guide:patch})}).catch(()=>{});},[]);
 const reset=useCallback(()=>{setGuide(g=>({...g,tours:{},tips:true,checklistHidden:false}));void api('/api/preferences',{method:'PATCH',body:JSON.stringify({guide:{tours:{},tips:true,checklistHidden:false,replaceTours:true}})}).catch(()=>{});},[]);
 const startTour=useCallback((m?:HelpModule|null)=>{const target=m??module;if(!target)return;const topic=helpFor(lang,target);if(!topic)return;
  const steps=topic.tour.filter(s=>document.querySelector(`[data-tour="${s.target}"]`));setHelp(false);if(steps.length)setTour({module:target,steps,index:0});},[module,lang]);
 const finish=(how:'done'|'skipped')=>{if(tour)update({tours:{[tour.module]:how}});setTour(null);};
 const value=useMemo(()=>({guide,update,reset,startTour,openHelp:()=>setHelp(true),module}),[guide,update,reset,startTour,module]);
 return <Ctx.Provider value={value}>{children}
  {!guide.welcomeSeen&&<Welcome onExplore={()=>update({welcomeSeen:true})} onTour={()=>{update({welcomeSeen:true});setTimeout(()=>startTour('overview'),50);}}/>}
  {guide.welcomeSeen&&!tour&&<TipPrompt/>}
  {tour&&<TourOverlay steps={tour.steps} index={tour.index} onIndex={i=>setTour(t=>t?{...t,index:i}:t)} onFinish={finish}/>}
  {help&&<HelpDrawer onClose={()=>setHelp(false)}/>}
 </Ctx.Provider>;
}

function Welcome({onExplore,onTour}:{onExplore:()=>void;onTour:()=>void}){
 const {t}=useLanguage();
 return <Modal open onOpenChange={v=>{if(!v)onExplore();}} title={t('guide.welcomeTitle')} description={t('guide.welcomeText')}>
  <ul className="welcome-points">{(['guide.welcome1','guide.welcome2','guide.welcome3'] as const).map(k=><li key={k}><Check size={15}/>{t(k)}</li>)}</ul>
  <div className="welcome-actions"><Button onClick={onTour}><Compass size={15}/>{t('guide.startTour')}</Button><Button variant="secondary" onClick={onExplore}>{t('guide.explore')}</Button><Button variant="ghost" onClick={onExplore}>{t('guide.skip')}</Button></div>
 </Modal>;
}

/** Offered once per screen when tips are on; never starts on its own. */
function TipPrompt(){
 const g=useGuide()!,{t,language}=useLanguage(),[dismissed,setDismissed]=useState<string|null>(null);
 const topic=g.module?helpFor(language==='es'?'es':'en',g.module):null;
 if(!g.guide.tips||!g.module||!topic||g.guide.tours[g.module]||dismissed===g.module)return null;
 return <div className="tip-prompt" role="status"><Compass size={16}/><span>{fill(t('guide.tipText'),{screen:topic.title,count:topic.tour.length})}</span>
  <Button variant="secondary" onClick={()=>g.startTour()}>{t('guide.showMe')}</Button>
  <button type="button" className="icon-button" aria-label={t('guide.notNow')} onClick={()=>{setDismissed(g.module);g.update({tours:{[g.module!]:'skipped'}});}}><X size={14}/></button></div>;
}

function TourOverlay({steps,index,onIndex,onFinish}:{steps:TourStep[];index:number;onIndex:(i:number)=>void;onFinish:(how:'done'|'skipped')=>void}){
 const {t}=useLanguage(),step=steps[index],[box,setBox]=useState<DOMRect|null>(null);
 useLayoutEffect(()=>{const el=document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);if(!el){setBox(null);return;}
  el.scrollIntoView({block:'center',behavior:'smooth'});const measure=()=>setBox(el.getBoundingClientRect());const timer=setTimeout(measure,350);measure();
  window.addEventListener('resize',measure);window.addEventListener('scroll',measure,true);return ()=>{clearTimeout(timer);window.removeEventListener('resize',measure);window.removeEventListener('scroll',measure,true);};},[step.target]);
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==='Escape')onFinish('skipped');if(e.key==='ArrowRight'&&index<steps.length-1)onIndex(index+1);if(e.key==='ArrowLeft'&&index>0)onIndex(index-1);};window.addEventListener('keydown',key);return ()=>window.removeEventListener('keydown',key);},[index,steps.length,onIndex,onFinish]);
 const pad=8,vw=typeof window==='undefined'?1200:window.innerWidth,vh=typeof window==='undefined'?800:window.innerHeight,width=Math.min(340,vw-32);
 const below=box?box.bottom+12+180<vh:true,left=box?Math.max(16,Math.min(vw-width-16,box.left+(box.right>vw-width?-(width-box.width):Math.min(box.width,340)+16))):16;
 const top=box?(box.right+width+28<vw?Math.max(16,box.top):below?box.bottom+12:Math.max(16,box.top-192)):vh/3;
 const sideLeft=box&&box.right+width+28<vw?box.right+16:left;
 return <div className="tour-layer" role="dialog" aria-modal="true" aria-label={step.title}>
  {box&&<div className="tour-spotlight" style={{top:box.top-pad,left:box.left-pad,width:box.width+pad*2,height:box.height+pad*2}}/>}
  <div className="tour-card" style={{top,left:sideLeft,width}}>
   <div className="tour-card-head"><span className="eyebrow">{fill(t('guide.step'),{n:index+1,total:steps.length})}</span></div>
   <strong>{step.title}</strong><p>{step.text}</p>
   <div className="tour-card-actions"><button type="button" className="text-link muted-link" onClick={()=>onFinish('skipped')}>{t('guide.skipTour')}</button>
    <div>{index>0&&<Button variant="secondary" onClick={()=>onIndex(index-1)}>{t('guide.previous')}</Button>}{index<steps.length-1?<Button onClick={()=>onIndex(index+1)}>{t('guide.next')}</Button>:<Button onClick={()=>onFinish('done')}>{t('guide.finish')}</Button>}</div></div>
  </div>
 </div>;
}

function HelpDrawer({onClose}:{onClose:()=>void}){
 const g=useGuide()!,{t,language}=useLanguage(),topic=g.module?helpFor(language==='es'?'es':'en',g.module):null,[open,setOpen]=useState(0);
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose();};window.addEventListener('keydown',key);return ()=>window.removeEventListener('keydown',key);},[onClose]);
 return <><div className="drawer-scrim" onClick={onClose}/><aside className="help-drawer" role="dialog" aria-modal="true" aria-label={t('guide.help')}>
  <div className="help-drawer-head"><h2>{t('guide.help')}{topic?` · ${topic.title}`:''}</h2><button type="button" className="icon-button" aria-label={t('common.closeDialog')} onClick={onClose}><X size={18}/></button></div>
  <p className="muted">{t('guide.helpIntro')}</p>
  {topic?<div className="help-faq">{topic.faq.map((f,i)=><div key={f.q} className={`help-item ${open===i?'open':''}`}><button type="button" aria-expanded={open===i} onClick={()=>setOpen(open===i?-1:i)}><span>{f.q}</span><ChevronDown size={15}/></button>{open===i&&<p>{f.a}</p>}</div>)}</div>:<p className="muted">{t('guide.noTopic')}</p>}
  <Link className="text-link" href="/help" onClick={onClose}>{t('guide.helpCenter')}</Link>
  <div className="help-drawer-foot">
   {topic&&<Button variant="secondary" className="full-width" onClick={()=>g.startTour()}>{fill(t('guide.replay'),{count:topic.tour.length})}</Button>}
   <label className="switch-row"><span>{t('guide.tipsToggle')}</span><input type="checkbox" checked={g.guide.tips} onChange={e=>g.update({tips:e.target.checked})}/></label>
  </div>
 </aside></>;
}

/** Topbar "?" button. */
export function HelpButton(){const g=useGuide(),{t}=useLanguage();if(!g)return null;return <button type="button" className="icon-button help-button" aria-label={t('guide.help')} title={t('guide.help')} onClick={g.openHelp}><CircleHelp size={18}/></button>;}

/** First steps, on the overview, until finished or hidden. */
export function GettingStarted(){
 const g=useGuide(),{t}=useLanguage(),ws=useWorkspace() as unknown as {accounts:unknown[];overview:{summary:{executions:number;open:number}}|null;recent?:unknown[];progress?:{templates:number;closedSessions:number}};
 if(!g||g.guide.checklistHidden)return null;
 const items:[string,boolean,(()=>void)|string|null][]=[
  ['guide.check.account',ws.accounts.length>0,'/dashboard'],
  ['guide.check.trade',(ws.recent?.length??0)>0,'/journal'],
  ['guide.check.tour',g.guide.tours.overview==='done',()=>g.startTour('overview')],
  ['guide.check.template',(ws.progress?.templates??0)>0,'/sessions/templates'],
  ['guide.check.session',(ws.progress?.closedSessions??0)>0,'/session'],
 ];
 const done=items.filter(i=>i[1]).length;if(done===items.length)return null;
 return <aside className="getting-started" aria-label={t('guide.firstSteps')}>
  <div className="getting-started-head"><strong>{t('guide.firstSteps')}</strong><span>{fill(t('guide.progress'),{done,total:items.length})}</span></div>
  <div className="progress-track"><div style={{width:`${done/items.length*100}%`}}/></div>
  <ul>{items.map(([key,ok,action])=><li key={key} className={ok?'done':''}><span className="check">{ok&&<Check size={12}/>}</span><span>{t(key as 'guide.check.account')}</span>
   {!ok&&action&&(typeof action==='string'?<Link className="text-link" href={action}>{t('guide.showMe')}</Link>:<button type="button" className="text-link" onClick={action}>{t('guide.showMe')}</button>)}</li>)}</ul>
  <button type="button" className="text-link muted-link" onClick={()=>g.update({checklistHidden:true})}>{t('guide.hideForNow')}</button>
 </aside>;
}
