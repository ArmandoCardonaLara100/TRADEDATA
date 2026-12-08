'use client';
import {useEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {Check,ChevronDown,Info,Landmark,Pencil,Plus,Search,Trash2} from 'lucide-react';
import {Button,ErrorMessage,Field,Modal} from '@/components/ui';
import {api,message} from '@/lib/client';
import {money} from '@/lib/format';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {accountsScopeKey} from '@/lib/scope';
import type {AccountGroup,CountBy,Period,TradingAccount,Units} from '@/types/trading';
import {useWorkspace} from './context';
import {accountTypeKey} from './account-rules-summary';

export const OPEN_SCOPE_EVENT='tradedata:open-scope-picker';
type Translate=(key:MessageKey)=>string;
const fill=(text:string,values:Record<string,string|number>)=>Object.entries(values).reduce((out,[k,v])=>out.replaceAll(`{${k}}`,String(v)),text);

export function stageLabel(account:Pick<TradingAccount,'accountType'|'currentPhase'|'activeStage'>,t:Translate){
 const stage=account.activeStage?.stage;
 if(stage==='breached')return t('stages.breached');
 if(stage==='funded')return t('overview.stage.funded');
 if(stage?.startsWith('phase_'))return fill(t('overview.stage.phase'),{phase:stage.slice(6)});
 if(account.accountType==='challenge')return fill(t('overview.stage.phase'),{phase:account.currentPhase??1});
 if(account.accountType==='funded')return t('overview.stage.funded');
 if(account.accountType==='own_capital')return t('overview.stage.own');
 if(account.accountType==='demo')return t('overview.stage.demo');
 return t('overview.stage.none');
}
export function StageChip({account}:{account:Pick<TradingAccount,'accountType'|'currentPhase'|'activeStage'>}){
 const {t}=useLanguage(),stage=account.activeStage?.stage;
 const tone=stage==='breached'?'breached':stage==='funded'||(!stage&&account.accountType==='funded')?'funded':stage?.startsWith('phase_')?`phase-${Math.min(Number(stage.slice(6)),3)}`:account.accountType==='challenge'?`phase-${Math.min(account.currentPhase??1,3)}`:'neutral';
 return <span className={`stage-chip ${tone}`}>{stageLabel(account,t)}</span>;
}
export function AccountDot({color}:{color:string}){return <i className="account-dot" style={{background:color}} aria-hidden="true"/>;}
export function AccountDots({ids,accounts}:{ids:string[];accounts:TradingAccount[]}){
 return <span className="account-dots" aria-hidden="true">{ids.map(id=><AccountDot key={id} color={accounts.find(a=>a.id===id)?.color||'var(--text-faint)'}/>)}</span>;
}

/** Short label for the topbar button. */
export function useScopeLabel(){
 const {scope,accounts,groups}=useWorkspace(),{t}=useLanguage();
 if(!accounts.length)return t('app.noAccounts');
 if(scope.kind==='all')return fill(t('scope.allCount'),{count:accounts.length});
 if(scope.kind==='funded')return `${t('scope.funded')} · ${scope.accountIds.length}`;
 if(scope.kind==='group')return `${groups.find(g=>g.id===scope.groupId)?.name||''} · ${scope.accountIds.length}`;
 if(scope.accountIds.length===1)return accounts.find(a=>a.id===scope.accountIds[0])?.name||'';
 return fill(t('scope.accountsCount'),{count:scope.accountIds.length});
}

type Pending={ids:string[];groupKey:string|null};
export function AccountScopePicker({onEditAccount,onDeleteAccount,onNewAccount}:{onEditAccount:(a:TradingAccount)=>void;onDeleteAccount:(a:TradingAccount)=>void;onNewAccount:()=>void}){
 const {accounts,groups,scope,setScope,loading}=useWorkspace(),{t}=useLanguage(),label=useScopeLabel();
 const [open,setOpen]=useState(false),[query,setQuery]=useState(''),[pending,setPending]=useState<Pending>({ids:scope.accountIds,groupKey:null}),[groupDialog,setGroupDialog]=useState<{group?:AccountGroup;ids:string[]}|null>(null),[error,setError]=useState('');
 const root=useRef<HTMLDivElement>(null),button=useRef<HTMLButtonElement>(null);
 const funded=accounts.filter(a=>a.accountType==='funded');
 const show=()=>{setPending({ids:scope.accountIds,groupKey:scope.kind==='group'||scope.kind==='funded'?scope.key:null});setQuery('');setError('');setOpen(true);};
 useEffect(()=>{const listener=()=>show();window.addEventListener(OPEN_SCOPE_EVENT,listener);return ()=>window.removeEventListener(OPEN_SCOPE_EVENT,listener);});
 useEffect(()=>{
  if(!open)return;
  const onPointer=(event:PointerEvent)=>{if(!groupDialog&&root.current&&!root.current.contains(event.target as Node))setOpen(false);};
  const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!groupDialog){setOpen(false);button.current?.focus();}};
  document.addEventListener('pointerdown',onPointer);document.addEventListener('keydown',onKey);
  return ()=>{document.removeEventListener('pointerdown',onPointer);document.removeEventListener('keydown',onKey);};
 },[open,groupDialog]);
 const q=query.trim().toLowerCase(),matches=(text:string)=>!q||text.toLowerCase().includes(q);
 const visibleAccounts=accounts.filter(a=>matches(a.name)),visibleGroups=groups.filter(g=>matches(g.name)),showFunded=funded.length>0&&matches(t('scope.funded'));
 const allChecked=pending.ids.length===accounts.length;
 const toggle=(id:string)=>setPending(p=>({groupKey:null,ids:p.ids.includes(id)?p.ids.filter(x=>x!==id):accounts.map(a=>a.id).filter(x=>x===id||p.ids.includes(x))}));
 const apply=async()=>{
  if(!pending.ids.length){setError(t('scope.chooseOne'));return;}
  const key=pending.groupKey??(allChecked?'all':accountsScopeKey(pending.ids));
  setOpen(false);await setScope(key).catch(()=>{});
 };
 const names=(ids:string[])=>accounts.filter(a=>ids.includes(a.id)).map(a=>a.name.split(' ').at(-1)).join(', ');
 return <div className="scope-picker" ref={root}>
  <button ref={button} type="button" className="scope-trigger" aria-haspopup="dialog" aria-expanded={open} disabled={!accounts.length||loading} onClick={()=>open?setOpen(false):show()}>
   <span className="account-symbol"><Landmark size={15}/></span><span className="scope-trigger-label">{label}</span><ChevronDown size={14}/>
  </button>
  {open&&<div className="scope-popover" role="dialog" aria-label={t('scope.open')}>
   <label className="scope-search"><Search size={15}/><span className="sr-only">{t('scope.search')}</span><input autoFocus placeholder={t('scope.search')} value={query} onChange={e=>setQuery(e.target.value)}/></label>
   <div className="scope-scroll">
    {!q&&<button type="button" className={`scope-all ${allChecked?'checked':''}`} onClick={()=>setPending({ids:allChecked?[]:accounts.map(a=>a.id),groupKey:null})} aria-pressed={allChecked}>
     <span className="scope-check">{allChecked&&<Check size={13}/>}</span><span><strong>{t('scope.all')}</strong><small>{fill(t('scope.selectedOf'),{selected:pending.ids.length,total:accounts.length})}</small></span>
    </button>}
    {(showFunded||visibleGroups.length>0)&&<div className="scope-section"><div className="scope-caption">{t('scope.groups')}</div>
     {showFunded&&<button type="button" className={`scope-group ${pending.groupKey==='funded'?'selected':''}`} onClick={()=>setPending({ids:funded.map(a=>a.id),groupKey:'funded'})}>
      <span className="scope-group-badge funded">$</span><span><strong>{t('scope.funded')}</strong><small>{fill(t('scope.fundedDetail'),{count:funded.length})}</small></span>
     </button>}
     {visibleGroups.map(group=><div key={group.id} className={`scope-group ${pending.groupKey===`g:${group.id}`?'selected':''}`}>
      <button type="button" className="scope-group-main" onClick={()=>setPending({ids:group.accountIds,groupKey:`g:${group.id}`})}>
       <span className="scope-group-badge">{group.name.split(/\s+/).map(w=>w[0]).join('').slice(0,2).toUpperCase()}</span>
       <span><strong>{group.name}</strong><small>{fill(t('scope.groupDetail'),{count:group.accountIds.length,names:names(group.accountIds)})}</small></span>
      </button>
      <button type="button" className="icon-button" aria-label={fill(t('scope.editGroup'),{name:group.name})} onClick={()=>setGroupDialog({group,ids:group.accountIds})}><Pencil size={14}/></button>
     </div>)}
    </div>}
    <div className="scope-section"><div className="scope-caption">{t('scope.accounts')}</div>
     {visibleAccounts.map(account=>{const checked=pending.ids.includes(account.id);return <div key={account.id} className="scope-account">
      <label className="scope-account-main"><input type="checkbox" checked={checked} onChange={()=>toggle(account.id)}/><AccountDot color={account.color}/>
       <span><strong>{account.name}</strong><small>{t(accountTypeKey(account.accountType))} · {money(Number(account.initialBalance),account.currency)}</small></span></label>
      <StageChip account={account}/>
      <span className="scope-row-actions"><button type="button" className="icon-button" aria-label={fill(t('scope.editAccount'),{name:account.name})} onClick={()=>{setOpen(false);onEditAccount(account);}}><Pencil size={14}/></button><button type="button" className="icon-button account-delete" aria-label={fill(t('scope.deleteAccount'),{name:account.name})} onClick={()=>{setOpen(false);onDeleteAccount(account);}}><Trash2 size={14}/></button></span>
     </div>;})}
     {q&&!visibleAccounts.length&&!visibleGroups.length&&!showFunded&&<p className="scope-empty">{t('scope.noMatches')}</p>}
    </div>
   </div>
   <ErrorMessage error={error}/>
   <div className="scope-footer">
    <div className="scope-footer-links"><button type="button" className="text-link" onClick={()=>setGroupDialog({ids:pending.ids})}><Plus size={14}/>{t('scope.createGroup')}</button><button type="button" className="text-link" onClick={()=>{setOpen(false);onNewAccount();}}><Plus size={14}/>{t('scope.newAccount')}</button></div>
    <Button type="button" onClick={()=>void apply()}>{t('scope.apply')}</Button>
   </div>
  </div>}
  {groupDialog&&<GroupDialog group={groupDialog.group} initialIds={groupDialog.ids} onClose={saved=>{setGroupDialog(null);if(saved)setPending({ids:saved.accountIds,groupKey:`g:${saved.id}`});}}/>}
 </div>;
}

function GroupDialog({group,initialIds,onClose}:{group?:AccountGroup;initialIds:string[];onClose:(saved?:AccountGroup)=>void}){
 const {accounts,refresh,notify,scope,setScope}=useWorkspace(),{t}=useLanguage();
 const [ids,setIds]=useState(initialIds),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();setBusy(true);setError('');
  try{
   const name=String(new FormData(event.currentTarget).get('name')||'');
   const saved=await api<AccountGroup>(group?`/api/account-groups/${group.id}`:'/api/account-groups',{method:group?'PATCH':'POST',body:JSON.stringify({name,accountIds:ids})});
   await refresh();notify(t('groups.saved'));onClose(saved);
  }catch(e){setError(message(e));}finally{setBusy(false);}
 }
 async function remove(){
  if(!group)return;setBusy(true);setError('');
  try{await api(`/api/account-groups/${group.id}`,{method:'DELETE'});if(scope.groupId===group.id)await setScope('all');else await refresh();notify(t('groups.deleted'));onClose();}
  catch(e){setError(message(e));}finally{setBusy(false);}
 }
 return <Modal open onOpenChange={value=>{if(!value)onClose();}} title={t(group?'groups.editTitle':'groups.newTitle')} description={t('groups.description')}>
  <form className="form-stack" onSubmit={submit}><ErrorMessage error={error}/>
   <Field label={t('groups.name')}><input name="name" required maxLength={60} defaultValue={group?.name} placeholder={t('groups.namePlaceholder')}/></Field>
   <fieldset className="group-accounts"><legend>{t('groups.accounts')}</legend>{accounts.map(a=><label key={a.id} className="group-account"><input type="checkbox" checked={ids.includes(a.id)} onChange={()=>setIds(c=>c.includes(a.id)?c.filter(x=>x!==a.id):[...c,a.id])}/><AccountDot color={a.color}/><span>{a.name}</span><StageChip account={a}/></label>)}</fieldset>
   <div className="dialog-actions spread">{group?<Button type="button" variant="ghost" disabled={busy} onClick={()=>void remove()}><Trash2 size={15}/>{t('groups.delete')}</Button>:<span/>}<Button loading={busy} disabled={!ids.length}>{t('groups.save')}</Button></div>
  </form>
 </Modal>;
}

/** "Showing" chips plus count-by, units and period controls for scoped pages. */
/** Small (i) with an explanation on hover, focus or tap. */
export function InfoTip({label,text}:{label:string;text:string}){
 return <span className="info-tip" tabIndex={0} role="button" aria-label={label}><Info size={13}/><span className="info-tip-text" role="tooltip">{text}</span></span>;
}
export function ScopeBar({units:showUnits=true,period:showPeriod=true,explain=true,stage:showStage=false}:{units?:boolean;period?:boolean;explain?:boolean;stage?:boolean}){
 const {scopedAccounts,countBy,units,period,setCountBy,setUnits,setPeriod,mixedCurrency,loading,stages,stage,setStage}=useWorkspace(),{t}=useLanguage();
 const multi=scopedAccounts.length>1;
 const segmented=<T extends string>(label:string,value:T,options:[T,string][],onChange:(v:T)=>void)=><div className="segmented" role="group" aria-label={label}>{options.map(([v,text])=><button type="button" key={v} aria-pressed={value===v} className={value===v?'selected':''} disabled={loading} onClick={()=>value!==v&&onChange(v)}>{text}</button>)}</div>;
 return <section className="scope-bar" data-tour="scope" aria-label={t('scope.showing')}>
  <div className="scope-bar-accounts"><span className="scope-bar-label">{t('scope.showing')}</span>
   {scopedAccounts.map(a=><span key={a.id} className="scope-chip"><AccountDot color={a.color}/>{a.name}<small>{stageLabel(a,t)}</small></span>)}
   <button type="button" className="text-link" onClick={()=>window.dispatchEvent(new Event(OPEN_SCOPE_EVENT))}>{t('scope.editSelection')}</button>
  </div>
  <div className="scope-bar-controls">
   {multi&&<><span className="scope-bar-label">{t('scope.countBy')}<InfoTip label={t('scope.countBy')} text={`${t('scope.explainIdea')}\n\n${t('scope.explainExecution')}`}/></span>{segmented<CountBy>(t('scope.countBy'),countBy,[['idea',t('scope.idea')],['execution',t('scope.execution')]],v=>void setCountBy(v).catch(()=>{}))}</>}
   {showUnits&&segmented<Units>(t('scope.units'),units,[['usd','$'],['pct','%'],['r','R']],setUnits)}
   {showStage&&stages.length>0&&<select className="filter-control scope-period" aria-label={t('statistics.stage')} value={stage||''} disabled={loading} onChange={e=>void setStage(e.target.value||null).catch(()=>{})}><option value="">{t('statistics.stageAll')}</option>{stages.map(st=><option key={st.id} value={st.id}>{stageLabel({accountType:null,currentPhase:null,activeStage:st},t)} · {st.startedAt.slice(0,10)}</option>)}</select>}
   {showPeriod&&<select className="filter-control scope-period" aria-label={t('scope.period')} value={period} disabled={loading} onChange={e=>void setPeriod(e.target.value as Period).catch(()=>{})}>{(['all','month','30d','ytd'] as Period[]).map(p=><option key={p} value={p}>{t(`scope.period.${p}` as MessageKey)}</option>)}</select>}
  </div>
  {multi&&explain&&<p className="scope-bar-note">{t(countBy==='idea'?'scope.explainIdea':'scope.explainExecution')}</p>}
  {multi&&mixedCurrency&&<p className="scope-bar-note warning">{t('scope.mixedCurrency')}</p>}
 </section>;
}

/** Format a value in the chosen unit. */
export function useUnitFormat(){
 const {units,scopedAccounts}=useWorkspace(),currency=scopedAccounts[0]?.currency||'USD';
 const sign=(v:number)=>v>0?'+':'';
 return useMemo(()=>({
  units,currency,
  value:(v:{usd:number|null;pct:number|null;r:number|null}|null|undefined,digits=2)=>{
   if(!v)return '—';
   const n=units==='usd'?v.usd:units==='pct'?v.pct:v.r;if(n===null||n===undefined)return '—';
   if(units==='usd')return `${sign(n)}${money(n,currency)}`;
   if(units==='pct')return `${sign(n)}${n.toFixed(digits)}%`;
   return `${sign(n)}${n.toFixed(digits===2&&Math.abs(n)>=10?1:digits)}R`;
  },
 }),[units,currency]);
}
export {fill};
