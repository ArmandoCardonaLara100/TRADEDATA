'use client';
import {createContext,useCallback,useContext,useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import Link from 'next/link';
import {usePathname,useRouter} from 'next/navigation';
import {ArrowRight,Check,ChevronDown,CircleHelp,Compass,LayoutGrid,X} from 'lucide-react';
import {Button,Modal} from '@/components/ui';
import {api} from '@/lib/client';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {trackAnalytics} from '@/lib/analytics/client';
import {FULL_TOUR,FULL_TOUR_KEY,FULL_TOUR_VERSION,revealTour,stepBox} from '@/lib/full-tour';
import {helpFor,moduleForPath,TOUR_PAGES,type HelpModule} from '@/lib/help-content';
import {useWorkspace} from '@/features/workspace/context';
import {fill} from '@/features/workspace/account-scope';

export type FullTourState={status:'completed'|'skipped';lastStep:number;version:number};
export type NavState={descriptions:boolean|null;rail:boolean;closed:string[]};
export type JournalFilters={outcome?:string;symbol?:string;side?:string;setup?:string;from?:string;to?:string;account?:string};
export type GuideState={welcomeSeen:boolean;tours:Record<string,'done'|'skipped'>;tips:boolean;checklistHidden:boolean;full?:FullTourState|null;nav?:NavState;overviewHidden?:boolean|null;journalFilters?:JournalFilters;statsTab?:'summary'|'instrument'|'time'|'setup'|'risk'|null;settingsTab?:'profile'|'accounts'|'alerts'|'appearance'|'data'|'help'|null};
type GuidePatch=Partial<Omit<GuideState,'nav'>>&{nav?:Partial<NavState>};
export const NO_NAV:NavState={descriptions:null,rail:false,closed:[]};
type GuideContext={guide:GuideState;update:(patch:GuidePatch)=>void;reset:()=>void;startTour:(module?:HelpModule|null)=>void;startFullTour:()=>void;openHelp:(focus?:'r')=>void;showOverview:()=>void;module:HelpModule|null;touring:boolean};
const Ctx=createContext<GuideContext|null>(null);
export const useGuide=()=>useContext(Ctx);
const fallback:GuideState={welcomeSeen:true,tours:{},tips:false,checklistHidden:true,full:null};

/** One step as the overlay shows it. Targets are tried in order; `all` highlights them together. */
type OverlayStep={targets:string[];all?:boolean;title:string;text:string;link?:{href:string;label:string}};
type ActiveTour={key:string;module:HelpModule|null;steps:OverlayStep[];index:number};
const track=(event:'tour_started'|'tour_step_viewed'|'tour_skipped'|'tour_completed'|'tour_import_clicked'|'tour_target_missing',tour:string,step?:number)=>
 trackAnalytics('onboarding',event,{tour_key:tour,...(step!==undefined?{tour_step:step}:{})});

/**
 * Optional, contextual help. A short welcome the first time; a tour per screen
 * that only starts when asked (or offered once, discreetly, if tips are on);
 * the 12-step tour of the whole app; a help drawer with short answers; a
 * getting-started checklist on the overview. Remembered per account, and can
 * be restarted at any time. A tour never ends silently: a step whose target is
 * not on screen shows its card centered.
 */
export function GuideProvider({children}:{children:ReactNode}){
 const ws=useWorkspace(),pathname=usePathname(),router=useRouter(),module=moduleForPath(pathname);
 const [guide,setGuide]=useState<GuideState>(()=>(ws as unknown as {guide?:GuideState}).guide??fallback);
 const [tour,setTour]=useState<ActiveTour|null>(null),[help,setHelp]=useState(false),[helpFocus,setHelpFocus]=useState<'r'|null>(null),[finished,setFinished]=useState(false),pendingFull=useRef(false);
 const {language,t}=useLanguage(),lang=language==='es'?'es':'en';
 const update=useCallback((patch:GuidePatch)=>{setGuide(g=>({...g,...patch,tours:{...g.tours,...(patch.tours||{})},nav:{...NO_NAV,...g.nav,...(patch.nav||{})}}));void api('/api/preferences',{method:'PATCH',body:JSON.stringify({guide:patch})}).catch(()=>{});},[]);
 const reset=useCallback(()=>{setGuide(g=>({...g,tours:{},tips:true,checklistHidden:false}));void api('/api/preferences',{method:'PATCH',body:JSON.stringify({guide:{tours:{},tips:true,checklistHidden:false,replaceTours:true}})}).catch(()=>{});},[]);
 const pendingPage=useRef<HelpModule|null>(null);
 const startTour=useCallback((m?:HelpModule|null)=>{const target=m??module;if(!target)return;const topic=helpFor(lang,target);if(!topic?.tour.length)return;
  // From another page (Configuración › Ayuda): go to the tour's page first, then start.
  const page=TOUR_PAGES[target];if(page&&target!==module){pendingPage.current=target;setHelp(false);router.push(page);return;}
  setHelp(false);setFinished(false);setTour({key:target,module:target,index:0,steps:topic.tour.map(s=>({targets:Array.isArray(s.target)?s.target:[s.target],title:s.title,text:s.text}))});},[module,lang,router]);
 const fullSteps=useCallback(():OverlayStep[]=>FULL_TOUR.map(s=>({targets:s.targets,all:s.all,title:t(`tour.s${s.n}.title` as MessageKey),text:t(`tour.s${s.n}.text` as MessageKey),
  link:s.link?{href:s.link.href,label:t(`tour.s${s.n}.link` as MessageKey)}:undefined})),[t]);
 // The full tour runs on Resumen; from any other screen it goes there first.
 const startFullTour=useCallback(()=>{setHelp(false);setFinished(false);
  const onOverview=pathname==='/dashboard'||Boolean(document.querySelector('[data-tour="start-import"],[data-tour="import-menu"]'));
  if(!onOverview){pendingFull.current=true;router.push('/dashboard');return;}
  track('tour_started',FULL_TOUR_KEY);setTour({key:FULL_TOUR_KEY,module:null,index:0,steps:fullSteps()});},[pathname,router,fullSteps]);
 useEffect(()=>{if(pathname==='/dashboard'&&pendingFull.current){pendingFull.current=false;const timer=setTimeout(()=>{track('tour_started',FULL_TOUR_KEY);setTour({key:FULL_TOUR_KEY,module:null,index:0,steps:fullSteps()});},300);return ()=>clearTimeout(timer);}},[pathname,fullSteps]);
 useEffect(()=>{const waiting=pendingPage.current;if(!waiting||module!==waiting)return;pendingPage.current=null;const timer=setTimeout(()=>startTour(waiting),400);return ()=>clearTimeout(timer);},[module,startTour]);
 // A language change while touring shows the same step in the new language.
 useEffect(()=>{setTour(x=>x&&x.key===FULL_TOUR_KEY?{...x,steps:fullSteps()}:x);},[fullSteps]);
 const finish=(how:'done'|'skipped'|'import')=>{
  if(!tour)return;const step=tour.index+1;
  if(tour.key===FULL_TOUR_KEY){
   const status=how==='done'?'completed':'skipped';
   // Finishing the full tour also counts as having seen Resumen's own tour.
   update({full:{status,lastStep:step,version:FULL_TOUR_VERSION},...(how==='done'?{tours:{overview:'done'}}:{})});
   if(how==='done'){track('tour_completed',FULL_TOUR_KEY,step);setFinished(true);}else if(how==='skipped')track('tour_skipped',FULL_TOUR_KEY,step);else track('tour_import_clicked',FULL_TOUR_KEY,step);
  }else if(tour.module)update({tours:{[tour.module]:how==='done'?'done':'skipped'}});
  setTour(null);revealTour([]);
  if(how==='import')router.push('/journal/import');
 };
 // A new trader sees one welcome only: the Resumen banner (it applies until the full tour is finished or skipped, or the first trade exists).
 const bannerApplies=!guide.full&&(((ws as unknown as {recent?:unknown[]}).recent?.length)??0)===0;
 // "Volver a mostrar ¿Qué incluye TradeData?": shown again (even if it no longer applies) and scrolled into view on Resumen.
 const showOverview=useCallback(()=>{update({overviewHidden:false});
  if(pathname==='/dashboard'||document.querySelector('[data-tour="import-menu"]')){setTimeout(()=>document.getElementById('overview-card')?.scrollIntoView({block:'start',behavior:reducedMotion()?'auto':'smooth'}),60);return;}
  router.push('/dashboard#overview-card');},[update,pathname,router]);
 const value=useMemo(()=>({guide,update,reset,startTour,startFullTour,openHelp:(focus?:'r')=>{setHelpFocus(focus??null);setHelp(true);},showOverview,module,touring:Boolean(tour)}),[guide,update,reset,startTour,startFullTour,showOverview,module,tour]);
 return <Ctx.Provider value={value}>{children}
  {!guide.welcomeSeen&&!bannerApplies&&<Welcome onExplore={()=>update({welcomeSeen:true})} onTour={()=>{update({welcomeSeen:true});setTimeout(()=>startFullTour(),50);}}/>}
  {guide.welcomeSeen&&!tour&&<TipPrompt/>}
  {tour&&<TourOverlay key={tour.key} tourKey={tour.key} full={tour.key===FULL_TOUR_KEY} steps={tour.steps} index={tour.index} onIndex={i=>setTour(x=>x?{...x,index:i}:x)} onFinish={finish}/>}
  {finished&&<TourFinished onClose={()=>setFinished(false)}/>}
  {help&&<HelpDrawer focus={helpFocus} onClose={()=>setHelp(false)}/>}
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

const reducedMotion=()=>typeof window!=='undefined'&&window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/**
 * The tour card. The rest of the screen is dimmed and the target gets a ring;
 * without a target on screen the card is centered (and the miss is logged).
 * Esc = skip. Focus stays in the card and goes back where it was afterwards.
 */
function TourOverlay({tourKey,full,steps,index,onIndex,onFinish}:{tourKey:string;full:boolean;steps:OverlayStep[];index:number;onIndex:(i:number)=>void;onFinish:(how:'done'|'skipped'|'import')=>void}){
 const {t}=useLanguage(),step=steps[index],last=index===steps.length-1,card=useRef<HTMLDivElement>(null),missed=useRef(new Set<number>()),viewed=useRef(new Set<number>());
 const [box,setBox]=useState<ReturnType<typeof stepBox>>(null),[vw,setVw]=useState(()=>typeof window==='undefined'?1200:window.innerWidth),[vh,setVh]=useState(()=>typeof window==='undefined'?800:window.innerHeight);
 // Where focus was, to give it back when the tour closes.
 useEffect(()=>{const before=document.activeElement as HTMLElement|null;return ()=>{if(before&&document.contains(before))before.focus();};},[]);
 useLayoutEffect(()=>{
  // A menu item may sit in a folded section or, on a phone, in the closed drawer: the shell shows it first.
  revealTour(step.targets);
  const locate=()=>{const first=stepBox(step.targets,Boolean(step.all));
   if(first)first.first.scrollIntoView({block:'center',behavior:reducedMotion()?'auto':'smooth'});
   else if(!missed.current.has(index)){missed.current.add(index);console.warn('tour_target_missing',{tour:tourKey,step:index+1,targets:step.targets});track('tour_target_missing',tourKey,index+1);}};
  // Re-measured on scroll, resize and while the page settles; a target that disappears falls back to the centered card.
  const measure=()=>{setBox(stepBox(step.targets,Boolean(step.all)));setVw(window.innerWidth);setVh(window.innerHeight);};
  measure();const found=setTimeout(()=>{locate();measure();},120),timer=setTimeout(measure,reducedMotion()?150:420),poll=setInterval(measure,600);
  window.addEventListener('resize',measure);window.addEventListener('scroll',measure,true);
  return ()=>{clearTimeout(found);clearTimeout(timer);clearInterval(poll);window.removeEventListener('resize',measure);window.removeEventListener('scroll',measure,true);};
 },[step,index,tourKey]);
 useEffect(()=>{if(full&&!viewed.current.has(index)){viewed.current.add(index);track('tour_step_viewed',tourKey,index+1);}},[full,index,tourKey]);
 useEffect(()=>{card.current?.querySelector<HTMLElement>('.tour-card-actions .button.primary')?.focus({preventScroll:true});},[index]);
 useEffect(()=>{const key=(e:KeyboardEvent)=>{
  if(e.key==='Escape'){e.preventDefault();onFinish('skipped');return;}
  if(e.key==='Tab'&&card.current){const items=[...card.current.querySelectorAll<HTMLElement>('button,a[href]')];if(!items.length)return;const firstEl=items[0],lastEl=items[items.length-1];
   if(e.shiftKey&&document.activeElement===firstEl){e.preventDefault();lastEl.focus();}else if(!e.shiftKey&&document.activeElement===lastEl){e.preventDefault();firstEl.focus();}else if(!card.current.contains(document.activeElement)){e.preventDefault();firstEl.focus();}}
 };window.addEventListener('keydown',key);return ()=>window.removeEventListener('keydown',key);},[onFinish]);
 const pad=8,docked=vw<640,width=Math.min(380,vw-32);
 // Beside the target when there is room, otherwise below or above it; centered without a target; docked at the bottom on phones.
 let style:React.CSSProperties;
 // Docked at the bottom on phones, or at the top when the target is in the lower half (a menu item at the end of the drawer).
 const dockTop=docked&&Boolean(box)&&box!.top+box!.height/2>vh/2;
 if(docked)style={};
 else if(!box)style={top:Math.max(16,vh/2-120),left:Math.max(16,vw/2-width/2),width};
 else if(box.right+width+28<vw)style={top:Math.min(Math.max(16,box.top),vh-260),left:box.right+16,width};
 else{const below=box.bottom+12+220<vh;style={top:below?box.bottom+12:Math.max(16,box.top-232),left:Math.max(16,Math.min(vw-width-16,box.left)),width};}
 return <div className={`tour-layer ${box?'':'dimmed'}`} role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-text">
  {box&&<div className="tour-spotlight" style={{top:box.top-pad,left:box.left-pad,width:box.width+pad*2,height:box.height+pad*2}}/>}
  <div ref={card} className={`tour-card ${docked?'docked':''} ${dockTop?'docked-top':''} ${box?'':'centered'}`} style={style}>
   <span className="eyebrow">{fill(t('tour.step'),{n:index+1,total:steps.length})}</span>
   <div className="tour-progress" role="progressbar" aria-label={t('tour.progress')} aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={index+1}><div style={{width:`${(index+1)/steps.length*100}%`}}/></div>
   <strong id="tour-title">{step.title}</strong><p id="tour-text">{step.text}</p>
   {step.link&&<button type="button" className="text-link tour-link" onClick={()=>onFinish('import')}>{step.link.label} <ArrowRight size={13}/></button>}
   <div className="tour-card-actions"><button type="button" className="text-link muted-link" onClick={()=>onFinish('skipped')}>{t('tour.skip')}</button>
    <div>{index>0&&<Button variant="secondary" onClick={()=>onIndex(index-1)}>{t('tour.previous')}</Button>}{!last?<Button onClick={()=>onIndex(index+1)}>{t('tour.next')}</Button>:<Button onClick={()=>onFinish('done')}>{t('tour.finish')}</Button>}</div></div>
  </div>
 </div>;
}

/** Shown once the full tour is finished. */
function TourFinished({onClose}:{onClose:()=>void}){
 const {t}=useLanguage();
 useEffect(()=>{const timer=setTimeout(onClose,9000);return ()=>clearTimeout(timer);},[onClose]);
 return <div className="tip-prompt tour-finished" role="status"><Check size={16}/><span><strong>{t('tour.done.title')}</strong> {t('tour.done.text')}</span>
  <button type="button" className="icon-button" aria-label={t('common.closeDialog')} onClick={onClose}><X size={14}/></button></div>;
}

/** On Resumen, for new traders: until the full tour is finished or skipped, or the first trade exists. */
export function FullTourBanner(){
 const g=useGuide(),{t}=useLanguage(),ws=useWorkspace() as unknown as {recent?:unknown[]};
 if(!g||g.guide.full||g.touring||(ws.recent?.length??0)>0)return null;
 return <section className="tour-banner" aria-label={t('tour.banner.title')}><Compass size={20}/><div><strong>{t('tour.banner.title')}</strong><p>{t('tour.banner.text')}</p></div>
  <div className="tour-banner-actions"><Button variant="ghost" onClick={()=>g.update({welcomeSeen:true,full:{status:'skipped',lastStep:0,version:FULL_TOUR_VERSION}})}>{t('tour.banner.later')}</Button><Button onClick={()=>{g.update({welcomeSeen:true});g.startFullTour();}}><Compass size={15}/>{t('tour.banner.start')}</Button></div></section>;
}

function HelpDrawer({onClose,focus}:{onClose:()=>void;focus?:'r'|null}){
 const g=useGuide()!,{t,language}=useLanguage(),topic=g.module?helpFor(language==='es'?'es':'en',g.module):null,[open,setOpen]=useState(0);
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose();};window.addEventListener('keydown',key);return ()=>window.removeEventListener('keydown',key);},[onClose]);
 return <><div className="drawer-scrim" onClick={onClose}/><aside className="help-drawer" role="dialog" aria-modal="true" aria-label={t('guide.help')}>
  <div className="help-drawer-head"><h2>{t('guide.help')}{topic?` · ${topic.title}`:''}</h2><button type="button" className="icon-button" aria-label={t('common.closeDialog')} onClick={onClose}><X size={18}/></button></div>
  {focus==='r'&&<section className="help-answer" aria-labelledby="help-r-title"><h3 id="help-r-title">{t('help.r.title')}</h3><p>{t('help.r.text')}</p></section>}
  <p className="muted">{t('guide.helpIntro')}</p>
  {topic?<div className="help-faq">{topic.faq.map((f,i)=><div key={f.q} className={`help-item ${open===i?'open':''}`}><button type="button" aria-expanded={open===i} onClick={()=>setOpen(open===i?-1:i)}><span>{f.q}</span><ChevronDown size={15}/></button>{open===i&&<p>{f.a}</p>}</div>)}</div>:<p className="muted">{t('guide.noTopic')}</p>}
  <Link className="text-link" href="/help" onClick={onClose}>{t('guide.helpCenter')}</Link>
  <div className="help-drawer-foot">
   {topic&&<Button variant="secondary" className="full-width" onClick={()=>g.startTour()}>{fill(t('guide.replay'),{count:topic.tour.length})}</Button>}
   <Button className="full-width" onClick={()=>g.startFullTour()}><Compass size={15}/>{t('tour.full')}</Button>
   <Button variant="secondary" className="full-width" onClick={()=>{onClose();g.showOverview();}}><LayoutGrid size={15}/>{t('overviewCard.restore')}</Button>
   <label className="switch-row"><span>{t('guide.tipsToggle')}</span><input type="checkbox" checked={g.guide.tips} onChange={e=>g.update({tips:e.target.checked})}/></label>
  </div>
 </aside></>;
}

/** Topbar "?" button. */
export function HelpButton(){const g=useGuide(),{t}=useLanguage();if(!g)return null;return <button type="button" data-tour="help-button" className="icon-button help-button" aria-label={t('guide.help')} title={t('guide.help')} onClick={()=>g.openHelp()}><CircleHelp size={18}/></button>;}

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
