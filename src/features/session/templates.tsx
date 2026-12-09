'use client';
import {useCallback,useEffect,useMemo,useRef,useState,type DragEvent} from 'react';
import {useTemplateText} from './use-template-text';
import {LocalizedInput} from './localized-input';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {AlignLeft,ArrowDown,ArrowLeft,ArrowUp,ChartCandlestick,Clock,Copy,Eye,Globe,GripVertical,Heading,Image as ImageIcon,ListChecks,List,NotebookPen,Pencil,Plus,SlidersHorizontal,Star,Trash2,X,type LucideIcon} from 'lucide-react';
import {Button,ErrorMessage,Modal,PageHeading,Panel} from '@/components/ui';
import {api,message} from '@/lib/client';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {AUTO_BLOCKS,LIMITS,PRESET_KEYS,newBlockId,preset,suggestTemplate,suggestions,withAutoTop,
 type Block,type PresetKey,type Stage,type TemplateBody} from '@/lib/session-templates';
import {BASIC_TILES,TRADING_TILES,blockForSuggestion,blockForTile,minutesFor,tileOf,untitled,type TileKey} from '@/lib/builder-library';
import {useWorkspace} from '@/features/workspace/context';
import {fill} from '@/features/workspace/account-scope';
import {BlockForm} from './blocks';
import {StartSessionModal} from './start-session';

export type SessionTemplate={id:string;name:string;preset:string|null;pre:Block[];post:Block[];isDefault:boolean;usedCount:number;updatedAt:string};
export const DRAFT_TEMPLATE_KEY='tradedata:template-draft';
const minutes=(t:TemplateBody)=>Math.max(1,minutesFor([...t.pre,...t.post]));
const count=(blocks:Block[])=>blocks.filter(b=>b.kind!=='section').length;
const TILE_ICON:Record<TileKey,LucideIcon>={text:AlignLeft,title:Heading,media:ImageIcon,checklist:ListChecks,instruments:ChartCandlestick,scale:SlidersHorizontal,choice:List,datetime:Clock,markets:Globe,notes:NotebookPen};
type Mode='blank'|'quiz'|'presets';

/** "Your trading session, your way": current formats and three ways to create one (blank first). */
export function TemplatesHub(){
 const tx=useTemplateText(),{t,language}=useLanguage(),router=useRouter(),{notify,refresh}=useWorkspace(),lang=language==='es'?'es':'en';
 const [list,setList]=useState<SessionTemplate[]|null>(null),[error,setError]=useState(''),[mode,setMode]=useState<Mode>('blank');
 const [quiz,setQuiz]=useState<{style:'scalping'|'intraday'|'swing';analysis:'price_action'|'smart_money'|'indicators'|'news';focus:'discipline'|'patience'|'risk'|'emotions'}>({style:'intraday',analysis:'smart_money',focus:'discipline'});
 const [picked,setPicked]=useState<PresetKey>('standard'),[deleting,setDeleting]=useState<SessionTemplate|null>(null);
 const load=useCallback(async()=>{try{setList((await api<{templates:SessionTemplate[]}>('/api/session-templates')).templates);}catch(e){setError(message(e));}},[]);
 useEffect(()=>{void load();},[load]);
 // Opens the editor with an unsaved body (blank, preset, quiz or copy).
 const edit=(body:TemplateBody&{preset?:string|null})=>{sessionStorage.setItem(DRAFT_TEMPLATE_KEY,JSON.stringify(body));router.push('/sessions/templates/new');};
 const suggested=useMemo(()=>suggestTemplate(quiz.style,quiz.analysis,quiz.focus,lang),[quiz,lang]);
 const previewBody=preset(picked,lang);
 async function makeDefault(tpl:SessionTemplate){try{await api(`/api/session-templates/${tpl.id}`,{method:'PATCH',body:JSON.stringify({name:tpl.name,pre:tpl.pre,post:tpl.post,preset:tpl.preset,isDefault:true})});notify(t('templates.defaultSet'));await load();}catch(e){setError(message(e));}}
 async function remove(){if(!deleting)return;try{await api(`/api/session-templates/${deleting.id}`,{method:'DELETE'});setDeleting(null);notify(t('templates.deleted'));await load();await refresh();}catch(e){setError(message(e));}}
 const chips=<K extends keyof typeof quiz>(k:K,values:(typeof quiz)[K][])=><div className="choice-row">{values.map(v=><button type="button" key={String(v)} aria-pressed={quiz[k]===v} className={`choice ${quiz[k]===v?'selected':''}`} onClick={()=>setQuiz(q=>({...q,[k]:v}))}>{t(`templates.quiz.${String(v)}` as MessageKey)}</button>)}</div>;
 const sample=suggestions('pre',lang).slice(0,3);
 return <>
  <Link href="/sessions" className="text-link back-link"><ArrowLeft size={14}/>{t('sessions.title')}</Link>
  <PageHeading eyebrow={t('templates.eyebrow')} title={t('templates.title')} description={t('builder.description')}/>
  <ErrorMessage error={error}/>
  {list===null?<p className="table-status" role="status">{t('common.loading')}</p>:list.length>0&&<section className="template-current">{list.map(tpl=><div key={tpl.id} className={`template-row ${tpl.isDefault?'default':''}`}>
   <div><small>{tpl.isDefault?t('templates.current'):t('templates.saved')}</small><strong>{tx(tpl.name)}</strong><span>{fill(t('templates.meta'),{pre:count(tpl.pre),post:count(tpl.post),min:minutes(tpl),used:tpl.usedCount})}</span></div>
   <div className="template-row-actions">{!tpl.isDefault&&<Button variant="ghost" onClick={()=>void makeDefault(tpl)}><Star size={14}/>{t('templates.makeDefault')}</Button>}
    <Link className="button primary" href={`/sessions/templates/${tpl.id}`}><Pencil size={14}/>{t('templates.edit')}</Link>
    <Button variant="secondary" onClick={()=>edit({name:`${tx(tpl.name)} (${t('templates.copy')})`.slice(0,LIMITS.name),pre:tpl.pre,post:tpl.post,preset:tpl.preset})}><Copy size={14}/>{t('templates.duplicate')}</Button>
    <button type="button" className="icon-button" aria-label={fill(t('templates.deleteNamed'),{name:tx(tpl.name)})} onClick={()=>setDeleting(tpl)}><Trash2 size={15}/></button></div>
  </div>)}</section>}
  {list!==null&&list.length>0&&<h2 className="template-h2">{t('templates.createNew')}</h2>}
  <div className="segmented page-tabs-inline template-modes" role="tablist">{(['blank','quiz','presets'] as const).map(m=><button key={m} type="button" role="tab" aria-selected={mode===m} className={mode===m?'selected':''} onClick={()=>setMode(m)}>{t(`templates.mode.${m}` as MessageKey)}</button>)}</div>
  {mode==='blank'&&<Panel><div className="panel-body blank-start">
   <h2>{t('builder.blank.title')}</h2><p className="muted">{t('builder.blank.text')}</p>
   <div className="blank-groups">
    <div className="blank-group"><h3><span className="group-badge">1</span>{t('builder.group.basics')}</h3><div className="chip-wrap">{BASIC_TILES.map(k=><span key={k} className="soft-chip">{t(`builder.tile.${k}` as MessageKey)}</span>)}</div></div>
    <div className="blank-group"><h3><span className="group-badge">2</span>{t('builder.group.trading')}</h3><div className="chip-wrap">{TRADING_TILES.map(k=><span key={k} className="soft-chip">{t(`builder.tile.${k}` as MessageKey)}</span>)}</div></div>
    <div className="blank-group"><h3><span className="group-badge">3</span>{t('builder.group.suggested')}</h3><div className="chip-wrap">{sample.map(s=><span key={s.label} className="soft-chip">{s.label}</span>)}</div></div>
   </div>
   <div className="blank-cta"><Button onClick={()=>edit({name:t('templates.newName'),pre:[],post:[]})}>{t('builder.blank.start')}</Button><span className="muted">{t('builder.blank.time')}</span></div>
   <p className="blank-prefer">{t('builder.blank.prefer')} <button type="button" className="text-link" onClick={()=>setMode('quiz')}>{t('builder.blank.quizLink')}</button> {t('builder.blank.or')} <button type="button" className="text-link" onClick={()=>setMode('presets')}>{t('builder.blank.templateLink')}</button>.</p>
  </div></Panel>}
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
  <p className="template-foot">{t('templates.foot')}</p>
  <Modal open={Boolean(deleting)} onOpenChange={v=>{if(!v)setDeleting(null);}} title={t('templates.deleteTitle')} description={t('templates.deleteText')}><div className="dialog-actions"><Button variant="secondary" onClick={()=>setDeleting(null)}>{t('app.cancel')}</Button><Button variant="danger" onClick={()=>void remove()}>{t('templates.delete')}</Button></div></Modal>
 </>;
}

/** Placeholder of the Instruction field, by block type. */
function instructionPlaceholder(b:Block):MessageKey{
 const tile=tileOf(b);
 return tile==='scale'?'builder.ph.scale':tile==='choice'?'builder.ph.choice':tile==='checklist'?'builder.ph.checklist':tile==='instruments'?'builder.ph.instruments':tile==='markets'?'builder.ph.markets'
  :tile==='datetime'?'builder.ph.datetime':tile==='media'?'builder.ph.media':tile==='text'||tile==='notes'?'builder.ph.text':b.kind==='execution'?'builder.ph.scale':'builder.ph.default';
}

/** Builder: the block library on the left, your session on the right. Preview opens the real session window. */
export function TemplateEditor({id}:{id:string}){
 const tx=useTemplateText(),{t,language}=useLanguage(),router=useRouter(),{notify,refresh}=useWorkspace(),lang=language==='es'?'es':'en';
 const [body,setBody]=useState<(TemplateBody&{preset?:string|null})|null>(null),[isDefault,setIsDefault]=useState(true),[stage,setStage]=useState<Stage>('pre');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[previewing,setPreviewing]=useState(false),[showMissing,setShowMissing]=useState(false);
 const [flash,setFlash]=useState<string|null>(null),[undo,setUndo]=useState<{block:Block;index:number;stage:Stage}|null>(null);
 const dragFrom=useRef<number|null>(null),[dragOver,setDragOver]=useState<number|null>(null),[dragId,setDragId]=useState<string|null>(null);
 const cards=useRef(new Map<string,HTMLLIElement>());
 useEffect(()=>{
  if(id==='new'){const raw=sessionStorage.getItem(DRAFT_TEMPLATE_KEY);setBody(raw?JSON.parse(raw):{name:t('templates.newName'),pre:[],post:[]});return;}
  api<{templates:SessionTemplate[]}>('/api/session-templates').then(r=>{const found=r.templates.find(x=>x.id===id);if(!found){setError(t('templates.notFound'));return;}setBody(found);setIsDefault(found.isDefault);}).catch(e=>setError(message(e)));
 },[id]);// eslint-disable-line react-hooks/exhaustive-deps
 // A new block scrolls into view and is highlighted for two seconds.
 useEffect(()=>{if(!flash)return;cards.current.get(flash)?.scrollIntoView({behavior:'smooth',block:'center'});const timer=setTimeout(()=>setFlash(null),2000);return ()=>clearTimeout(timer);},[flash]);
 useEffect(()=>{if(!undo)return;const timer=setTimeout(()=>setUndo(null),6000);return ()=>clearTimeout(timer);},[undo]);
 if(!body)return error?<ErrorMessage error={error}/>:<p className="table-status" role="status">{t('common.loading')}</p>;
 const blocks=body[stage],setBlocks=(next:Block[])=>setBody(b=>b?{...b,[stage]:next}:b);
 const option=(n:number)=>`${t('templates.option')} ${n}`;
 const add=(block:Omit<Block,'id'>)=>{if(blocks.length>=LIMITS.blocks){setError(t('templates.tooMany'));return;}const b={...block,id:newBlockId()} as Block;setBlocks([...blocks,b]);setFlash(b.id);setError('');};
 const move=(i:number,j:number)=>{if(j<0||j>=blocks.length||i===j)return;const next=[...blocks];const [x]=next.splice(i,1);next.splice(j,0,x);setBlocks(next);};
 const patch=(bid:string,p:Partial<Block>)=>setBlocks(blocks.map(b=>b.id===bid?{...b,...p}:b));
 const remove=(i:number)=>{setUndo({block:blocks[i],index:i,stage});setBlocks(blocks.filter((_,n)=>n!==i));};
 const restore=()=>{if(!undo)return;setBody(b=>{if(!b)return b;const list=[...b[undo.stage]];list.splice(Math.min(undo.index,list.length),0,undo.block);return {...b,[undo.stage]:list};});setStage(undo.stage);setUndo(null);};
 const onDrop=(e:DragEvent,j:number)=>{e.preventDefault();if(dragFrom.current!==null)move(dragFrom.current,j);dragFrom.current=null;setDragOver(null);setDragId(null);};
 const missingTitles=untitled([...body.pre,...body.post]);
 const open=suggestions(stage,lang).filter(s=>!blocks.some(b=>tx(b.label)===tx(s.label)));
 const kindTag=(s:Block)=>s.type==='rating'?t('builder.kind.scale'):s.type==='yes_no'?t('builder.kind.yesNo'):t('builder.kind.text');
 async function save(){
  if(missingTitles.length){setShowMissing(true);setError(t('builder.titlesMissing'));return;}
  setBusy(true);setError('');
  try{const payload={name:body!.name,pre:body!.pre,post:body!.post,preset:body!.preset??null,isDefault};
   const saved=await api<SessionTemplate>(id==='new'?'/api/session-templates':`/api/session-templates/${id}`,{method:id==='new'?'POST':'PATCH',body:JSON.stringify(payload)});
   sessionStorage.removeItem(DRAFT_TEMPLATE_KEY);notify(t('templates.savedNotice'));await refresh();if(id==='new')router.replace(`/sessions/templates/${saved.id}`);
  }catch(e){setError(message(e));}finally{setBusy(false);}
 }
 const tile=(k:TileKey)=>{const Icon=TILE_ICON[k],name=t(`builder.tile.${k}` as MessageKey);return <button type="button" key={k} className="library-tile" aria-label={fill(t('builder.addNamed'),{name})}
  onClick={()=>add(blockForTile(k,stage,blocks,k==='title'?t('templates.newSection'):name,option))}>
  <span className="library-tile-icon"><Icon size={16}/></span><span className="library-tile-text"><strong>{name}</strong><small>{t(`builder.tile.${k}Help` as MessageKey)}</small></span><Plus size={15} className="library-tile-plus"/></button>;};
 const group=(n:number,title:MessageKey,text:MessageKey,children:React.ReactNode)=><section className="library-group"><h3><span className="group-badge">{n}</span>{t(title)}<small>{t(text)}</small></h3>{children}</section>;
 return <>
  <Link href="/sessions/templates" className="text-link back-link"><ArrowLeft size={14}/>{t('templates.myFormat')}</Link>
  <span className="eyebrow builder-eyebrow">{t('builder.eyebrow')}</span>
  <div className="builder-head">
   <label className="template-name"><span className="sr-only">{t('templates.name')}</span><LocalizedInput maxLength={LIMITS.name} value={body.name} onChange={name=>setBody({...body,name})} aria-label={t('templates.name')}/></label>
   <div className="builder-head-actions">
    <div className="segmented" role="tablist">{(['pre','post'] as const).map(s=><button key={s} type="button" role="tab" aria-selected={stage===s} className={stage===s?'selected':''} onClick={()=>setStage(s)}>{t(s==='pre'?'builder.tab.pre':'builder.tab.post')} · {body[s].length}</button>)}</div>
    <Button variant="secondary" data-tour="template-preview" onClick={()=>setPreviewing(true)}><Eye size={15}/>{t('builder.preview')}</Button>
    <Button loading={busy} disabled={!body.name.trim()} onClick={()=>void save()}>{t('templates.save')}</Button>
   </div>
  </div>
  <ErrorMessage error={error}/>
  <div className="builder">
   <aside className="builder-library" data-tour="template-library">
    {group(1,'builder.group.basics','builder.group.basicsText',<div className="library-grid">{BASIC_TILES.map(tile)}</div>)}
    {group(2,'builder.group.trading','builder.group.tradingText',<div className="library-grid">{TRADING_TILES.map(tile)}</div>)}
    {group(3,'builder.group.suggested','builder.group.suggestedText',open.length?<div className="library-suggestions">{open.map(s=><button type="button" key={s.label} className="library-suggestion" onClick={()=>add(blockForSuggestion(s,blocks))}><Plus size={14}/><span>{s.label}</span><small>{kindTag(s)}</small></button>)}</div>
     :<p className="muted library-done">{t('builder.allSuggested')}</p>)}
   </aside>
   <section className="builder-blocks" data-tour="template-blocks">
    <div className="builder-blocks-head"><h2>{t(stage==='pre'?'builder.yourSession.pre':'builder.yourSession.post')}</h2><small>{fill(t('templates.blocksMeta'),{count:blocks.length,min:minutesFor(blocks)})}</small></div>
    {!blocks.length&&<p className="builder-empty">{t('builder.empty')}</p>}
    <ol className="builder-list">{blocks.map((b,i)=><BlockCard key={b.id} block={b} first={i===0} last={i===blocks.length-1} flash={flash===b.id} dragOver={dragOver===i} showMissing={showMissing}
     cardRef={el=>{if(el)cards.current.set(b.id,el);else cards.current.delete(b.id);}} draggable={dragId===b.id}
     onGrip={()=>setDragId(b.id)} onDragStart={()=>{dragFrom.current=i;}} onDragOver={e=>{e.preventDefault();setDragOver(i);}} onDragLeave={()=>setDragOver(null)} onDrop={e=>onDrop(e,i)} onDragEnd={()=>{setDragId(null);setDragOver(null);}}
     onPatch={p=>patch(b.id,p)} onUp={()=>move(i,i-1)} onDown={()=>move(i,i+1)} onRemove={()=>remove(i)}/>)}</ol>
    <p className="template-note">{t(stage==='pre'?'builder.hint.pre':'builder.hint.post')}</p>
    <label className="switch-row builder-default"><input type="checkbox" checked={isDefault} onChange={e=>setIsDefault(e.target.checked)}/><span>{t('templates.useAlways')}</span></label>
   </section>
  </div>
  {undo&&<div className="undo-toast" role="status"><span>{t('builder.removed')}</span><button type="button" className="text-link" onClick={restore}>{t('builder.undo')}</button><button type="button" className="icon-button" aria-label={t('common.closeDialog')} onClick={()=>setUndo(null)}><X size={14}/></button></div>}
  {previewing&&(stage==='pre'?<StartSessionModal preview={body} onClose={()=>setPreviewing(false)}/>:<PostPreview body={body} onClose={()=>setPreviewing(false)}/>)}
 </>;
}

function BlockCard({block:b,first,last,flash,dragOver,showMissing,cardRef,draggable,onGrip,onDragStart,onDragOver,onDragLeave,onDrop,onDragEnd,onPatch,onUp,onDown,onRemove}:{block:Block;first:boolean;last:boolean;flash:boolean;dragOver:boolean;showMissing:boolean;
 cardRef:(el:HTMLLIElement|null)=>void;draggable:boolean;onGrip:()=>void;onDragStart:()=>void;onDragOver:(e:DragEvent)=>void;onDragLeave:()=>void;onDrop:(e:DragEvent)=>void;onDragEnd:()=>void;
 onPatch:(p:Partial<Block>)=>void;onUp:()=>void;onDown:()=>void;onRemove:()=>void}){
 const {t}=useLanguage(),tx=useTemplateText(),tile=tileOf(b),Icon=tile?TILE_ICON[tile]:AlignLeft;
 const chip=tile?t(`builder.tile.${tile}` as MessageKey):b.kind==='field'?t(`templates.tag.${b.type}` as MessageKey):AUTO_BLOCKS.includes(b.kind)?t('templates.tag.auto'):t('templates.tag.builtin');
 const section=b.kind==='section',canRequire=!section&&!AUTO_BLOCKS.includes(b.kind),noTitle=!b.label.trim(),opts=b.options||[];
 const setOption=(k:number,v:string)=>onPatch({options:opts.map((x,n)=>n===k?v:x)});
 const optionRows=(checkbox:boolean,max:number,min:number,addKey:MessageKey)=><div className="builder-options">
  {opts.map((o,k)=><span key={k} className="builder-option"><i className={checkbox?'box':'dot'} aria-hidden="true"/><LocalizedInput maxLength={LIMITS.optionLength} value={o} onChange={v=>setOption(k,v)} aria-label={`${t('templates.option')} ${k+1}`}/>
   <button type="button" className="icon-button" aria-label={fill(t('builder.removeItem'),{name:tx(o)||String(k+1)})} disabled={opts.length<=min} onClick={()=>onPatch({options:opts.filter((_,n)=>n!==k)})}><X size={12}/></button></span>)}
  {opts.length<max&&<button type="button" className="text-link builder-add-option" onClick={()=>onPatch({options:[...opts,`${t('templates.option')} ${opts.length+1}`]})}>+ {t(addKey)}</button>}</div>;
 const chips=(items:string[],note?:string)=><div className="builder-chips">{items.map(x=><span key={x} className="soft-chip">{x}</span>)}{note&&<small className="muted">{note}</small>}</div>;
 const scale=<div className="builder-chips">{[1,2,3,4,5].map(n=><span key={n} className="soft-chip square">{n}</span>)}</div>;
 let config:React.ReactNode=null;
 if(b.kind==='field'&&b.type==='checklist')config=optionRows(true,LIMITS.checklistItems,1,'builder.addItem');
 else if(b.kind==='field'&&(b.type==='select'||b.type==='multi'))config=<>{optionRows(false,LIMITS.choiceMax,LIMITS.choiceMin,'builder.addOption')}
  <label className="switch-row builder-many"><input type="checkbox" role="switch" checked={b.type==='multi'} onChange={e=>onPatch({type:e.target.checked?'multi':'select'})}/><span>{t('builder.allowMany')}</span></label></>;
 else if(tile==='markets')config=chips([t('session.market.asia'),t('session.market.london'),t('session.market.new_york')],t('builder.fixedOptions'));
 else if(tile==='scale'||b.kind==='execution')config=scale;
 else if(tile==='instruments')config=chips([t('builder.chip.bias'),t('builder.chip.photo'),t('builder.chip.note')],t('builder.instHint'));
 else if(tile==='media')config=chips([t('builder.chip.image'),t('builder.chip.link')]);
 else if(b.kind==='field'&&b.type==='yes_no')config=chips([t('templates.yes'),t('templates.no')]);
 else if(b.kind==='followed_plan')config=chips([t('session.followed.yes'),t('session.followed.partially'),t('session.followed.no')]);
 return <li ref={cardRef} className={`builder-card ${section?'is-section':''} ${flash?'flash':''} ${dragOver?'drag-over':''}`} draggable={draggable} onDragStart={onDragStart} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop} onDragEnd={onDragEnd}>
  <div className="builder-card-head">
   <span className="grip" onMouseDown={onGrip} onTouchStart={onGrip} aria-hidden="true"><GripVertical size={15}/></span>
   <span className="type-chip"><Icon size={13}/>{chip}</span>
   {flash&&<span className="added-badge">{t('builder.added')}</span>}
   <span className="builder-card-spacer"/>
   {canRequire&&<label className="required-switch"><input type="checkbox" role="switch" checked={Boolean(b.required)} onChange={e=>onPatch({required:e.target.checked})}/><span>{t('templates.required')}</span></label>}
   <button type="button" className="icon-button" aria-label={t('templates.moveUp')} disabled={first} onClick={onUp}><ArrowUp size={14}/></button>
   <button type="button" className="icon-button" aria-label={t('templates.moveDown')} disabled={last} onClick={onDown}><ArrowDown size={14}/></button>
   <button type="button" className="icon-button" aria-label={fill(t('templates.removeNamed'),{name:tx(b.label)||chip})} onClick={onRemove}><X size={14}/></button>
  </div>
  {section?<label className="builder-section-title"><span className="sr-only">{t('builder.field.sectionTitle')}</span><LocalizedInput maxLength={LIMITS.label} value={b.label} placeholder={t('builder.field.sectionTitle')} aria-label={t('builder.field.sectionTitle')} aria-invalid={showMissing&&noTitle} onChange={label=>onPatch({label})}/></label>
   :<div className="builder-card-fields">
    <label><span>{t('builder.field.title')}</span><LocalizedInput maxLength={LIMITS.label} value={b.label} aria-invalid={showMissing&&noTitle} onChange={label=>onPatch({label})}/></label>
    <label><span>{t('builder.field.instruction')}</span><LocalizedInput maxLength={LIMITS.instruction} value={b.help||''} placeholder={t(instructionPlaceholder(b))} onChange={help=>onPatch({help:help||undefined})}/></label>
   </div>}
  {showMissing&&noTitle&&<p className="field-error">{t('builder.titleMissing')}</p>}
  {config}
 </li>;
}

/** After-closing preview: the post-market questions as the trader will see them. Nothing is saved. */
function PostPreview({body,onClose}:{body:TemplateBody;onClose:()=>void}){
 const {t,language}=useLanguage(),tx=useTemplateText(),[answers,setAnswers]=useState({}),[columns,setColumns]=useState({});
 return <Modal open onOpenChange={v=>{if(!v)onClose();}} title={`${tx(body.name)} · ${t('builder.previewPost')}`} description={t('builder.previewNote')} wide>
  <div className="try-body"><BlockForm blocks={withAutoTop(body.post,language==='es'?'es':'en')} answers={answers} columns={columns} mode="fill" previewOnly onAnswer={(id,v)=>setAnswers(a=>({...a,[id]:v}))} onColumn={(k,v)=>setColumns(c=>({...c,[k]:v}))}/></div>
  <div className="dialog-actions"><Button onClick={onClose}>{t('builder.previewDone')}</Button></div>
 </Modal>;
}
