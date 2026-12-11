'use client';
import {useEffect,useRef,useState} from 'react';
import {useTemplateText} from './use-template-text';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {ArrowLeft,Check} from 'lucide-react';
import {Button,ErrorMessage} from '@/components/ui';
import {api,message} from '@/lib/client';
import {useLanguage} from '@/lib/i18n';
import {legacyTemplate,missingRequired,withAutoTop,type AnswerValue,type Answers} from '@/lib/session-templates';
import type {Trade,TradingSession} from '@/types/trading';
import {useWorkspace} from '@/features/workspace/context';
import {fill} from '@/features/workspace/account-scope';
import {BlockForm,type Columns} from './blocks';
import {useDayLabel} from './session-history';

export type SessionDetailData={session:TradingSession;trades:Trade[];performance:{trades:number;executions:number;open:number;wins:number;losses:number;netUsd:number;totalR:number|null};violations:{rule:string;detail:string}[];confirm?:string[]};

/**
 * Post-market: what happened, filled from the journal where possible, then the
 * template's questions. Saves while typing; "Complete post-market" marks it done.
 * It never creates or changes trades.
 */
export function PostMarket({id}:{id:string}){
 const tx=useTemplateText(),{t,language}=useLanguage(),router=useRouter(),{notify,scopedAccounts}=useWorkspace(),dayLabel=useDayLabel(),lang=language==='es'?'es':'en';
 const [detail,setDetail]=useState<SessionDetailData|null>(null),[error,setError]=useState('');
 const [answers,setAnswers]=useState<Answers>({}),[columns,setColumns]=useState<Columns>({});
 const [saveState,setSaveState]=useState<'idle'|'saving'|'saved'|'error'>('idle'),[busy,setBusy]=useState(false),ready=useRef(false);
 useEffect(()=>{api<SessionDetailData>(`/api/sessions/${id}`).then(d=>{setDetail(d);const s=d.session;setAnswers(s.postAnswers||{});
  setColumns({followed_plan:s.followedPlan,execution:s.executionRating??null,went_well:s.wentWell,to_improve:s.toImprove,lesson:s.lesson||''});ready.current=true;}).catch(e=>setError(message(e)));},[id]);
 const payload=()=>({postAnswers:answers,followedPlan:columns.followed_plan??null,executionRating:columns.execution??null,wentWell:columns.went_well??'',toImprove:columns.to_improve??'',lesson:columns.lesson??''});
 useEffect(()=>{if(!ready.current||!detail?.session.endedAt)return;setSaveState('saving');
  const timer=setTimeout(()=>{api(`/api/sessions/${id}`,{method:'PATCH',body:JSON.stringify(payload())}).then(()=>setSaveState('saved')).catch(()=>setSaveState('error'));},900);
  return ()=>clearTimeout(timer);},[answers,columns]);// eslint-disable-line react-hooks/exhaustive-deps
 if(error)return <ErrorMessage error={error}/>;
 if(!detail)return <p className="table-status" role="status">{t('common.loading')}</p>;
 const s=detail.session,blocks=withAutoTop((s.template??legacyTemplate(lang)).post,lang);
 const missing=missingRequired(blocks,answers,columns as Record<string,unknown>);
 async function complete(){setBusy(true);setError('');try{await api(`/api/sessions/${id}`,{method:'PATCH',body:JSON.stringify({...payload(),postCompleted:true})});notify(t('templates.postSaved'));router.push(`/sessions?open=${id}`);}catch(e){setError(message(e));}finally{setBusy(false);}}
 if(!s.endedAt)return <><Link href="/session" className="text-link back-link"><ArrowLeft size={14}/>{t('templates.backToSession')}</Link><p className="info-note">{t('templates.closeFirst')}</p></>;
 const filled=blocks.filter(b=>b.kind!=='section').length-missing.length,total=blocks.filter(b=>b.kind!=='section').length;
 return <div className="post-market">
  <div className="post-market-top"><Link href={`/sessions?open=${id}`} className="text-link back-link"><ArrowLeft size={14}/>{t('templates.backToSession')}</Link>
   <span className="post-progress"><span>{t('templates.postStep')}</span><span className="progress-track"><span style={{width:`${total?Math.round(filled/total*100):100}%`}}/></span><span className={`autosave ${saveState}`} role="status">{saveState==='saving'?t('templates.saving'):saveState==='saved'?t('templates.saved2'):saveState==='error'?t('templates.saveError'):''}</span></span></div>
  <span className="eyebrow">{t('templates.postEyebrow')} · {dayLabel(s.localDate)}{s.template?` · ${tx(s.template.name)}`:''}</span>
  <h1>{t('templates.howDidItGo')}</h1><p className="muted">{t('templates.postIntro')}</p>
  {s.postCompletedAt&&<p className="info-note"><Check size={14}/> {t('templates.postDoneNote')}</p>}
  <ErrorMessage error={error}/>
  <BlockForm blocks={blocks} answers={answers} columns={columns} mode="fill" onAnswer={(bid,v:AnswerValue)=>setAnswers(a=>({...a,[bid]:v}))} onColumn={(k,v)=>setColumns(c=>({...c,[k]:v}))}
   auto={{performance:detail.performance,violations:detail.violations,confirm:detail.confirm,trades:detail.trades,currency:scopedAccounts[0]?.currency||'USD',startedAt:s.startedAt,endedAt:s.endedAt}} biasInstruments={s.instruments}/>
  <div className="post-market-foot">{missing.length>0&&<span className="muted">{fill(t('templates.requiredMissing'),{fields:missing.map(b=>tx(b.label)).join(', ')})}</span>}<Button loading={busy} disabled={missing.length>0} onClick={()=>void complete()}>{t(s.postCompletedAt?'templates.updatePost':'templates.completePost')}</Button></div>
 </div>;
}
