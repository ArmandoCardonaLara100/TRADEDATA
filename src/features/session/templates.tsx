'use client';
import {useCallback,useEffect,useMemo,useRef,useState,type DragEvent} from 'react';
import {useTemplateText} from './use-template-text';
import {LocalizedInput} from './localized-input';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {ArrowDown,ArrowLeft,ArrowUp,Copy,GripVertical,Pencil,Plus,Star,Trash2,X} from 'lucide-react';
import {Button,Empty,ErrorMessage,Field,Modal,PageHeading,Panel} from '@/components/ui';
import {api,message} from '@/lib/client';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {AUTO_BLOCKS,FIELD_TYPES,LIMITS,POST_BUILTINS,PRESET_KEYS,PRE_BUILTINS,builtinLabel,newBlockId,preset,suggestTemplate,suggestions,
 type Block,type BlockKind,type FieldType,type PresetKey,type Stage,type TemplateBody} from '@/lib/session-templates';
import {useWorkspace} from '@/features/workspace/context';
import {fill} from '@/features/workspace/account-scope';
import {BlockForm} from './blocks';

export type SessionTemplate={id:string;name:string;preset:string|null;pre:Block[];post:Block[];isDefault:boolean;usedCount:number;updatedAt:string};
export const DRAFT_TEMPLATE_KEY='tradedata:template-draft';
const minutes=(t:TemplateBody)=>Math.max(1,Math.round(([...t.pre,...t.post].filter(b=>b.kind!=='section'&&!AUTO_BLOCKS.includes(b.kind)).length)*0.4));
const count=(blocks:Block[])=>blocks.filter(b=>b.kind!=='section').length;

/** "Your trading session, your way": current formats and three ways to create one. */
export function TemplatesHub(){
 const tx=useTemplateText(),{t,language}=useLanguage(),router=useRouter(),{notify,refresh}=useWorkspace(),lang=language==='es'?'es':'en';
 const [list,setList]=useState<SessionTemplate[]|null>(null),[error,setError]=useState(''),[mode,setMode]=useState<'quiz'|'presets'|'blank'>('quiz');
 const [quiz,setQuiz]=useState<{style:'scalping'|'intraday'|'swing';analysis:'price_action'|'smart_money'|'indicators'|'news';focus:'discipline'|'patience'|'risk'|'emotions'}>({style:'intraday',analysis:'smart_money',focus:'discipline'});
 const [picked,setPicked]=useState<PresetKey>('standard'),[deleting,setDeleting]=useState<SessionTemplate|null>(null);
 const load=useCallback(async()=>{try{setList((await api<{templates:SessionTemplate[]}>('/api/session-templates')).templates);}catch(e){setError(message(e));}},[]);
 useEffect(()=>{void load();},[load]);
 // Opens the editor with an unsaved body (preset, quiz or copy).
 const edit=(body:TemplateBody&{preset?:string|null})=>{sessionStorage.setItem(DRAFT_TEMPLATE_KEY,JSON.stringify(body));router.push('/sessions/templates/new');};
 const suggested=useMemo(()=>suggestTemplate(quiz.style,quiz.analysis,quiz.focus,lang),[quiz,lang]);
 const previewBody=preset(picked,lang);
 async function makeDefault(tpl:SessionTemplate){try{await api(`/api/session-templates/${tpl.id}`,{method:'PATCH',body:JSON.stringify({name:tpl.name,pre:tpl.pre,post:tpl.post,preset:tpl.preset,isDefault:true})});notify(t('templates.defaultSet'));await load();}catch(e){setError(message(e));}}
 async function remove(){if(!deleting)return;try{await api(`/api/session-templates/${deleting.id}`,{method:'DELETE'});setDeleting(null);notify(t('templates.deleted'));await load();await refresh();}catch(e){setError(message(e));}}
 const chips=<K extends keyof typeof quiz>(k:K,values:(typeof quiz)[K][])=><div className="choice-row">{values.map(v=><button type="button" key={String(v)} aria-pressed={quiz[k]===v} className={`choice ${quiz[k]===v?'selected':''}`} onClick={()=>setQuiz(q=>({...q,[k]:v}))}>{t(`templates.quiz.${String(v)}` as MessageKey)}</button>)}</div>;
 return <>
  <Link href="/sessions" className="text-link back-link"><ArrowLeft size={14}/>{t('sessions.title')}</Link>
  <PageHeading eyebrow={t('templates.eyebrow')} title={t('templates.title')} description={t('templates.description')}/>
  <ErrorMessage error={error}/>
  {list===null?<p className="table-status" role="status">{t('common.loading')}</p>:list.length>0&&<section className="template-current">{list.map(tpl=><div key={tpl.id} className={`template-row ${tpl.isDefault?'default':''}`}>
   <div><small>{tpl.isDefault?t('templates.current'):t('templates.saved')}</small><strong>{tx(tpl.name)}</strong><span>{fill(t('templates.meta'),{pre:count(tpl.pre),post:count(tpl.post),min:minutes(tpl),used:tpl.usedCount})}</span></div>
   <div className="template-row-actions">{!tpl.isDefault&&<Button variant="ghost" onClick={()=>void makeDefault(tpl)}><Star size={14}/>{t('templates.makeDefault')}</Button>}
    <Link className="button primary" href={`/sessions/templates/${tpl.id}`}><Pencil size={14}/>{t('templates.edit')}</Link>
    <Button variant="secondary" onClick={()=>edit({name:`${tx(tpl.name)} (${t('templates.copy')})`.slice(0,LIMITS.name),pre:tpl.pre,post:tpl.post,preset:tpl.preset})}><Copy size={14}/>{t('templates.duplicate')}</Button>
    <button type="button" className="icon-button" aria-label={fill(t('templates.deleteNamed'),{name:tx(tpl.name)})} onClick={()=>setDeleting(tpl)}><Trash2 size={15}/></button></div>
  </div>)}</section>}
  <h2 className="template-h2">{t('templates.createNew')}</h2>
  <div className="segmented page-tabs-inline template-modes" role="tablist">{(['quiz','presets','blank'] as const).map(m=><button key={m} type="button" role="tab" aria-selected={mode===m} className={mode===m?'selected':''} onClick={()=>setMode(m)}>{t(`templates.mode.${m}` as MessageKey)}</button>)}</div>
  {mode==='quiz'&&<Panel><div className="panel-body template-quiz">
   <div><h3>1. {t('templates.q1')}</h3>{chips('style',['scalping','intraday','swing'])}</div>
   <div><h3>2. {t('templates.q2')}</h3>{chips('analysis',['price_action','smart_money','indicators','news'])}</div>
   <div><h3>3. {t('templates.q3')}</h3>{chips('focus',['discipline','patience','risk','emotions'])}</div>
   <div className="template-suggestion"><div><span className="eyebrow">{t('templates.weSuggest')}</span><strong>{tx(suggested.name)}</strong><p>{fill(t('templates.suggestionText'),{pre:count(suggested.pre),post:count(suggested.post)})}</p></div><Button onClick={()=>edit(suggested)}>{t('templates.seeAndAdjust')}</Button></div>
  </div></Panel>}
  {mode==='presets'&&<div className="template-presets">
   <div className="preset-grid">{PRESET_KEYS.map(k=>{const p=preset(k,lang);return <button type="button" key={k} className={`preset-card ${picked===k?'selected':''}`} onClick={()=>setPicked(k)} aria-pressed={picked===k}><strong>{p.name}</strong><small>{fill(t('templates.presetMeta'),{pre:count(p.pre),post:count(p.post),min:minutes(p)})}</small><span>{t(`templates.presetText.${k}` as MessageKey)}</span></button>;})}</div>
   <aside className="preset-preview"><small>{t('templates.preview')}</small><h3>{previewBody.name}</h3>
    <span className="eyebrow">{t('templates.before')}</span><ul>{previewBody.pre.filter(b=>b.kind!=='section').slice(0,8).map(b=><li key={b.id}>{b.label}</li>)}</ul>
    <span className="eyebrow">{t('templates.after')}</span><ul>{previewBody.post.filter(b=>b.kind!=='section').slice(0,8).map(b=><li key={b.id}>{b.label}</li>)}</ul>
    <Button className="full-width" onClick={()=>edit({...previewBody,preset:picked})}>{t('templates.useAndAdjust')}</Button></aside>
  </div>}
  {mode==='blank'&&<Panel><Empty title={t('templates.blankTitle')} description={t('templates.blankText')} action={<Button onClick={()=>edit({name:t('templates.newName'),pre:[{...preset('minimal',lang).pre[0],id:newBlockId()}],post:[{id:newBlockId(),kind:'summary',label:builtinLabel('summary',lang)}]})}><Plus size={15}/>{t('templates.startBlank')}</Button>}/></Panel>}
  <p className="template-foot">{t('templates.foot')}</p>
  <Modal open={Boolean(deleting)} onOpenChange={v=>{if(!v)setDeleting(null);}} title={t('templates.deleteTitle')} description={t('templates.deleteText')}><div className="dialog-actions"><Button variant="secondary" onClick={()=>setDeleting(null)}>{t('app.cancel')}</Button><Button variant="danger" onClick={()=>void remove()}>{t('templates.delete')}</Button></div></Modal>
 </>;
}

/** Editor: name, the two stages, blocks you can add, reorder, require or remove, and a live preview. */
export function TemplateEditor({id}:{id:string}){
 const tx=useTemplateText(),{t,language}=useLanguage(),router=useRouter(),{notify,refresh}=useWorkspace(),lang=language==='es'?'es':'en';
 const [body,setBody]=useState<(TemplateBody&{preset?:string|null})|null>(null),[isDefault,setIsDefault]=useState(true),[stage,setStage]=useState<Stage>('pre');
 const [open,setOpen]=useState<string|null>(null),[confirm,setConfirm]=useState<Block|null>(null),[trying,setTrying]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const dragFrom=useRef<number|null>(null),[dragOver,setDragOver]=useState<number|null>(null);
 useEffect(()=>{
  if(id==='new'){const raw=sessionStorage.getItem(DRAFT_TEMPLATE_KEY);setBody(raw?JSON.parse(raw):preset('standard',lang));return;}
  api<{templates:SessionTemplate[]}>('/api/session-templates').then(r=>{const found=r.templates.find(x=>x.id===id);if(!found){setError(t('templates.notFound'));return;}setBody(found);setIsDefault(found.isDefault);}).catch(e=>setError(message(e)));
 },[id,lang,t]);
 if(!body)return error?<ErrorMessage error={error}/>:<p className="table-status" role="status">{t('common.loading')}</p>;
 const blocks=body[stage],setBlocks=(next:Block[])=>setBody(b=>b?{...b,[stage]:next}:b);
 const add=(block:Omit<Block,'id'>)=>{if(blocks.length>=LIMITS.blocks){setError(t('templates.tooMany'));return;}const b={...block,id:newBlockId()} as Block;setBlocks([...blocks,b]);setOpen(b.id);};
 const move=(i:number,j:number)=>{if(j<0||j>=blocks.length||i===j)return;const next=[...blocks];const [x]=next.splice(i,1);next.splice(j,0,x);setBlocks(next);};
 const patch=(bid:string,p:Partial<Block>)=>setBlocks(blocks.map(b=>b.id===bid?{...b,...p}:b));
 const builtins:BlockKind[]=stage==='pre'?PRE_BUILTINS:POST_BUILTINS;
 const used=new Set(blocks.map(b=>b.kind));
 const onDrop=(e:DragEvent,j:number)=>{e.preventDefault();if(dragFrom.current!==null)move(dragFrom.current,j);dragFrom.current=null;setDragOver(null);};
 async function save(){
  setBusy(true);setError('');
  try{const payload={name:body!.name,pre:body!.pre,post:body!.post,preset:body!.preset??null,isDefault};
   const saved=await api<SessionTemplate>(id==='new'?'/api/session-templates':`/api/session-templates/${id}`,{method:id==='new'?'POST':'PATCH',body:JSON.stringify(payload)});
   sessionStorage.removeItem(DRAFT_TEMPLATE_KEY);notify(t('templates.savedNotice'));await refresh();if(id==='new')router.replace(`/sessions/templates/${saved.id}`);
  }catch(e){setError(message(e));}finally{setBusy(false);}
 }
 return <>
  <Link href="/sessions/templates" className="text-link back-link"><ArrowLeft size={14}/>{t('templates.title')}</Link>
  <div className="template-editor-head"><label className="template-name"><span className="sr-only">{t('templates.name')}</span><LocalizedInput maxLength={LIMITS.name} value={body.name} onChange={name=>setBody({...body,name})} aria-label={t('templates.name')}/></label>
   <div className="segmented" role="tablist">{(['pre','post'] as const).map(s=><button key={s} type="button" role="tab" aria-selected={stage===s} className={stage===s?'selected':''} onClick={()=>{setStage(s);setOpen(null);}}>{t(s==='pre'?'templates.before':'templates.after')} · {count(body[s])}</button>)}</div></div>
  <ErrorMessage error={error}/>
  <div className="template-editor">
   <aside className="template-palette">
    <span className="eyebrow">{t('templates.suggested')}</span>
    {suggestions(stage,lang).filter(s=>!blocks.some(b=>tx(b.label)===tx(s.label))).map(s=><button type="button" key={s.label} className="palette-suggestion" onClick={()=>add(s)}><Plus size={13}/>{s.label}</button>)}
    <span className="eyebrow">{t('templates.addBlock')}</span>
    <div className="palette-grid">
     <button type="button" onClick={()=>add({kind:'section',label:t('templates.newSection')})}>+ {t('templates.section')}</button>
     {FIELD_TYPES.map(ft=><button type="button" key={ft} onClick={()=>add({kind:'field',type:ft,label:t(`templates.type.${ft}` as MessageKey),...(['select','multi','checklist'].includes(ft)?{options:[t('templates.option')+' 1',t('templates.option')+' 2']}:{})})}>+ {t(`templates.type.${ft}` as MessageKey)}</button>)}
    </div>
    <span className="eyebrow">{t('templates.builtins')}</span>
    <div className="palette-grid">{builtins.filter(k=>!used.has(k)).map(k=><button type="button" key={k} onClick={()=>add({kind:k,label:builtinLabel(k,lang)})}>+ {builtinLabel(k,lang)}</button>)}</div>
   </aside>
   <section className="template-blocks" data-tour="template-blocks">
    <h3>{t(stage==='pre'?'templates.preTitle':'templates.postTitle')} <small>{fill(t('templates.blocksMeta'),{count:blocks.length,min:minutes({name:'',pre:stage==='pre'?blocks:[],post:stage==='post'?blocks:[]})})}</small></h3>
    {!blocks.length&&<p className="muted">{t('templates.emptyStage')}</p>}
    <ol>{blocks.map((b,i)=><li key={b.id} className={`template-block ${b.kind==='section'?'is-section':''} ${dragOver===i?'drag-over':''} ${open===b.id?'open':''}`} draggable onDragStart={()=>{dragFrom.current=i;}} onDragOver={e=>{e.preventDefault();setDragOver(i);}} onDragLeave={()=>setDragOver(null)} onDrop={e=>onDrop(e,i)}>
     <div className="template-block-row">
      <GripVertical size={15} className="grip" aria-hidden="true"/>
      <span className="block-tag">{b.kind==='field'?t(`templates.tag.${b.type}` as MessageKey):b.kind==='section'?t('templates.section'):AUTO_BLOCKS.includes(b.kind)?t('templates.tag.auto'):t('templates.tag.builtin')}</span>
      <button type="button" className="template-block-title" onClick={()=>setOpen(open===b.id?null:b.id)} aria-expanded={open===b.id}><strong>{tx(b.label)}</strong>{b.help&&<small>{tx(b.help)}</small>}</button>
      {b.kind!=='section'&&!AUTO_BLOCKS.includes(b.kind)&&<button type="button" className={`required-toggle ${b.required?'on':''}`} aria-pressed={Boolean(b.required)} onClick={()=>patch(b.id,{required:!b.required})}>{t(b.required?'templates.required':'templates.optional')}</button>}
      <button type="button" className="icon-button" aria-label={t('templates.moveUp')} disabled={i===0} onClick={()=>move(i,i-1)}><ArrowUp size={14}/></button>
      <button type="button" className="icon-button" aria-label={t('templates.moveDown')} disabled={i===blocks.length-1} onClick={()=>move(i,i+1)}><ArrowDown size={14}/></button>
      <button type="button" className="icon-button" aria-label={fill(t('templates.removeNamed'),{name:tx(b.label)})} onClick={()=>setConfirm(b)}><X size={14}/></button>
     </div>
     {open===b.id&&<div className="template-block-edit">
      <Field label={t('templates.label')}><LocalizedInput maxLength={LIMITS.label} value={b.label} onChange={label=>patch(b.id,{label})}/></Field>
      {b.kind!=='section'&&<Field label={t('templates.help')}><LocalizedInput maxLength={LIMITS.help} value={b.help||''} placeholder={t('templates.helpPlaceholder')} onChange={help=>patch(b.id,{help:help||undefined})}/></Field>}
      {b.kind==='field'&&<Field label={t('templates.fieldType')}><select value={b.type} onChange={e=>{const type=e.target.value as FieldType;patch(b.id,{type,...(['select','multi','checklist'].includes(type)&&!b.options?.length?{options:[t('templates.option')+' 1']}:{})});}}>{FIELD_TYPES.map(ft=><option key={ft} value={ft}>{t(`templates.type.${ft}` as MessageKey)}</option>)}</select></Field>}
      {b.kind==='field'&&['select','multi','checklist'].includes(b.type||'')&&<div className="option-list"><span>{t('templates.options')}</span>{(b.options||[]).map((o,k)=><div key={k} className="option-row"><LocalizedInput maxLength={LIMITS.optionLength} value={o} onChange={next=>patch(b.id,{options:(b.options||[]).map((x,n)=>n===k?next:x)})}/><button type="button" className="icon-button" aria-label={t('templates.removeOption')} disabled={(b.options||[]).length<=1} onClick={()=>patch(b.id,{options:(b.options||[]).filter((_,n)=>n!==k)})}><X size={13}/></button></div>)}
       {(b.options||[]).length<LIMITS.options&&<Button type="button" variant="ghost" onClick={()=>patch(b.id,{options:[...(b.options||[]),`${t('templates.option')} ${(b.options||[]).length+1}`]})}><Plus size={13}/>{t('templates.addOption')}</Button>}</div>}
     </div>}
    </li>)}</ol>
    <p className="template-note">{t(stage==='pre'?'templates.preNote':'templates.postNote')}</p>
   </section>
   <aside className="template-preview" data-tour="template-preview"><span className="eyebrow">{t(stage==='pre'?'templates.previewPre':'templates.previewPost')}</span><BlockForm blocks={blocks} answers={{}} columns={{}} mode="preview"/></aside>
  </div>
  <div className="template-editor-foot"><label className="switch-row"><input type="checkbox" checked={isDefault} onChange={e=>setIsDefault(e.target.checked)}/><span>{t('templates.useAlways')}</span></label>
   <div className="dialog-actions"><Button variant="secondary" onClick={()=>setTrying(true)}>{t('templates.try')}</Button><Button loading={busy} disabled={!body.name.trim()} onClick={()=>void save()}>{t('templates.save')}</Button></div></div>
  <Modal open={Boolean(confirm)} onOpenChange={v=>{if(!v)setConfirm(null);}} title={t('templates.removeTitle')} description={confirm?fill(t('templates.removeText'),{name:tx(confirm.label)}):undefined}><div className="dialog-actions"><Button variant="secondary" onClick={()=>setConfirm(null)}>{t('app.cancel')}</Button><Button variant="danger" onClick={()=>{if(confirm)setBlocks(blocks.filter(b=>b.id!==confirm.id));setConfirm(null);}}>{t('templates.remove')}</Button></div></Modal>
  {trying&&<TryTemplate body={body} onClose={()=>setTrying(false)}/>}
 </>;
}

/** Try the template without saving anything. */
function TryTemplate({body,onClose}:{body:TemplateBody;onClose:()=>void}){
 const tx=useTemplateText(),{t}=useLanguage(),[stage,setStage]=useState<Stage>('pre'),[answers,setAnswers]=useState({}),[columns,setColumns]=useState({});
 return <Modal open onOpenChange={v=>{if(!v)onClose();}} title={tx(body.name)} description={t('templates.tryText')} wide>
  <div className="segmented" role="tablist">{(['pre','post'] as const).map(s=><button key={s} type="button" role="tab" aria-selected={stage===s} className={stage===s?'selected':''} onClick={()=>setStage(s)}>{t(s==='pre'?'templates.before':'templates.after')}</button>)}</div>
  <div className="try-body"><BlockForm blocks={body[stage]} answers={answers} columns={columns} mode="fill" onAnswer={(id,v)=>setAnswers(a=>({...a,[id]:v}))} onColumn={(k,v)=>setColumns(c=>({...c,[k]:v}))}/></div>
  <div className="dialog-actions"><Button onClick={onClose}>{t('templates.doneTrying')}</Button></div>
 </Modal>;
}
