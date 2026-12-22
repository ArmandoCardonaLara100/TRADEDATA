'use client';
import {LAST_SIMULATION_KEY,summarizeSimulation} from '@/lib/report/simulation-summary';
import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {usePathname} from 'next/navigation';
import type {getWorkspace} from '@/lib/server/repository';
import {api,message} from '@/lib/client';
import {accountsScopeKey} from '@/lib/scope';
import {localTradeDate} from '@/lib/trade-date';
import type {CountBy,Period,SimulationResult,Units} from '@/types/trading';
export type WorkspaceData=Awaited<ReturnType<typeof getWorkspace>>;
type View={scope?:string;countBy?:CountBy;period?:Period;stage?:string|null};
type Context=WorkspaceData&{
 refresh:(id?:string|null)=>Promise<WorkspaceData>;
 select:(id:string)=>Promise<void>;
 setScope:(scope:string)=>Promise<void>;
 setCountBy:(countBy:CountBy)=>Promise<void>;
 setUnits:(units:Units)=>void;
 setPeriod:(period:Period)=>Promise<void>;
 setStage:(stage:string|null)=>Promise<void>;
 deleteAccount:(id:string)=>Promise<void>;
 /** Star or unstar a catalog instrument; optimistic, reverted on failure. */
 toggleFavorite:(instrumentId:string)=>Promise<void>;
 /** Query string for scoped API calls: scope=…&countBy=… */
 scopeQuery:string;
 loading:boolean;error:string;
 /** A notice at the top of the page, optionally with one action ("Deshacer"). */
 notify:(text:string,action?:NoticeAction|null,tone?:NoticeTone)=>void;notice:string;noticeAction:NoticeAction|null;noticeTone:NoticeTone;
 lastSimulation:SimulationResult|null;setLastSimulation:(result:SimulationResult)=>void;
};
const WorkspaceContext=createContext<Context|null>(null);
const URL_KEYS=['scope','countBy','period'] as const;
type ViewState={scope:string;countBy:CountBy;period:Period;stage:string|null};

/** Mirror the view in the address bar without a navigation, so links and reloads keep it. */
function writeUrl(view:ViewState){
 const url=new URL(window.location.href);
 url.searchParams.set('scope',view.scope);
 url.searchParams.set('countBy',view.countBy);
 if(view.period==='all')url.searchParams.delete('period');else url.searchParams.set('period',view.period);
 if(view.stage)url.searchParams.set('stage',view.stage);else url.searchParams.delete('stage');
 if(url.href!==window.location.href)window.history.replaceState(window.history.state,'',url);
}

export type NoticeTone='success'|'error';
export type NoticeAction={label:string;run:()=>void|Promise<void>};
export function WorkspaceProvider({initial,children}:{initial:WorkspaceData;children:ReactNode}){
 const [data,setData]=useState(initial),[loading,setLoading]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[noticeAction,setNoticeAction]=useState<NoticeAction|null>(null),[noticeTone,setNoticeTone]=useState<NoticeTone>('success'),[lastSimulation,setSimulationState]=useState<SimulationResult|null>(null);
 const request=useRef(0),view=useRef<ViewState>({scope:initial.scope.key,countBy:initial.countBy,period:initial.period,stage:initial.stage??null}),pathname=usePathname();
 const load=useCallback(async(next:View={})=>{
  const target={...view.current,...next},sequence=++request.current;
  setLoading(true);setError('');
  try{
   // A stage only applies to the account it belongs to; a new scope clears it.
   if(next.scope&&next.scope!==view.current.scope&&next.stage===undefined)target.stage=null;
   const params=new URLSearchParams({scope:target.scope,countBy:target.countBy,period:target.period,today:localTradeDate(),...(target.stage?{stage:target.stage}:{})});
   const result=await api<WorkspaceData>(`/api/workspace?${params}`);
   if(sequence===request.current){
    setData(result);view.current={scope:result.scope.key,countBy:result.countBy,period:result.period,stage:result.stage??null};writeUrl(view.current);
   }
   return result;
  }catch(e){if(sequence===request.current)setError(message(e));throw e;}
  finally{if(sequence===request.current)setLoading(false);}
 },[]);
 const persist=useCallback(async(body:Record<string,unknown>)=>{try{await api('/api/preferences',{method:'PATCH',body:JSON.stringify(body)});}catch(e){setError(message(e));}},[]);
 // The URL wins over the saved preference on first load (shared or reloaded links).
 useEffect(()=>{
  const params=new URLSearchParams(window.location.search),fromUrl:View={};
  const scope=params.get('scope'),countBy=params.get('countBy'),period=params.get('period'),stage=params.get('stage');
  if(stage&&stage!==view.current.stage)fromUrl.stage=stage;
  if(scope&&scope!==view.current.scope)fromUrl.scope=scope;
  if((countBy==='idea'||countBy==='execution')&&countBy!==view.current.countBy)fromUrl.countBy=countBy;
  if(period&&['month','30d','ytd','all'].includes(period)&&period!==view.current.period)fromUrl.period=period as Period;
  if(Object.keys(fromUrl).length)void load(fromUrl).catch(()=>{});else writeUrl(view.current);
 },[load]);
 // Keep the saved timezone in step with this browser (agenda times, hour buckets, reminders).
 // A zone the user picked by hand in Configuración › Perfil is kept.
 useEffect(()=>{if(initial.timezoneAuto===false)return;try{const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;if(zone&&zone!==initial.timezone)void persist({timezone:zone});}catch{/* Older browsers keep UTC. */}},[initial.timezone,initial.timezoneAuto,persist]);
 // Page links are plain paths; restore the view's query after each navigation.
 useEffect(()=>{if(!URL_KEYS.every(key=>new URLSearchParams(window.location.search).has(key)||key==='period'))writeUrl(view.current);},[pathname]);
 const setScope=useCallback(async(scope:string)=>{const next=await load({scope});await persist({scope:next.scope.key});},[load,persist]);
 const select=useCallback((id:string)=>setScope(accountsScopeKey([id])),[setScope]);
 const refresh=useCallback(async(id?:string|null)=>id?load({scope:accountsScopeKey([id])}):load(),[load]);
 const setCountBy=useCallback(async(countBy:CountBy)=>{await load({countBy});await persist({countBy});},[load,persist]);
 const setPeriod=useCallback(async(period:Period)=>{await load({period});},[load]);
 const setStage=useCallback(async(stage:string|null)=>{await load({stage});},[load]);
 const setUnits=useCallback((units:Units)=>{setData(current=>({...current,units}));void persist({units});},[persist]);
 const deleteAccount=async(id:string)=>{await api(`/api/accounts/${id}`,{method:'DELETE'});const next=await load();await persist({scope:next.scope.key});};
 const toggleFavorite=useCallback(async(instrumentId:string)=>{
  const before=data.favorites||[],favorite=!before.includes(instrumentId);
  setData(current=>({...current,favorites:favorite?[...(current.favorites||[]),instrumentId]:(current.favorites||[]).filter(id=>id!==instrumentId)}));
  try{const result=await api<{favorites:string[]}>('/api/instrument-favorites',{method:'PUT',body:JSON.stringify({instrumentId,favorite})});setData(current=>({...current,favorites:result.favorites}));}
  catch(e){setData(current=>({...current,favorites:before}));setError(message(e));}
 },[data.favorites]);
 // The latest run is also kept on this device (compact) so the journal PDF can include it.
 const setLastSimulation=useCallback((result:SimulationResult)=>{setSimulationState(result);try{localStorage.setItem(LAST_SIMULATION_KEY,JSON.stringify(summarizeSimulation(result)));}catch{/* storage full or blocked: the PDF just shows no simulation */}},[]);
 const scopeQuery=new URLSearchParams({scope:data.scope.key,countBy:data.countBy}).toString();
 const notify=useCallback((text:string,action?:NoticeAction|null,tone:NoticeTone='success')=>{setNotice(text);setNoticeAction(action??null);setNoticeTone(tone);},[]);
 return <WorkspaceContext.Provider value={{...data,refresh,select,setScope,setCountBy,setUnits,setPeriod,setStage,deleteAccount,toggleFavorite,scopeQuery,loading,error,notify,notice,noticeAction,noticeTone,lastSimulation,setLastSimulation}}>{children}</WorkspaceContext.Provider>;
}
export function useWorkspace(){const value=useContext(WorkspaceContext);if(!value)throw new Error('Workspace provider is missing.');return value;}
