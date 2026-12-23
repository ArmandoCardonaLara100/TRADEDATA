'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {Play,Shuffle,TriangleAlert} from 'lucide-react';
import {PageHeading,Panel,Button,Field,ErrorMessage} from '@/components/ui';
import {DrawdownChoice} from '@/components/drawdown-choice';
import {ScenarioActions} from '@/features/workspace/scenarios';
import {useWorkspace} from '@/features/workspace/context';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {fill} from '@/lib/message-format';
import {number,percent,formatR,formatDate} from '@/lib/format';
import {FundingResults} from './funding-results';
import {LAST_FUNDING_KEY,summarizeFunding} from '@/lib/report/simulation-summary';
import {api,message} from '@/lib/client';
import {trackAnalytics,useAnalyticsView} from '@/lib/analytics/client';
import {applyTemplate,defaultScenario,engineInput,fromLegacy,fundingScenarioSchema,SIM_PATHS,SIM_FUNDED_MONTHS,type FundingScenario} from '@/lib/simulation/funding-input';
import {type FundingPhase,type FundingResult} from '@/lib/simulation/funding';
import type {Benchmark,FundingReply,RiskSweep} from '@/workers/funding-messages';
import type {FirmTemplate} from '@/types/trading';

type Sample={r:number[];closed:number;withoutR:number;currency:string;templates:FirmTemplate[];initialBalance?:string;defaultRiskPercent?:string|null;
 stage?:{templateId:string|null;profitTargetPct:string|null;maxLossPct:string;dailyLossPct:string|null;drawdownType:string;minTradingDays:number|null;profitSplitPct:string|null}|null};

/** A number field that can be empty while typing (NaN until valid). */
function Num({label,value,onChange,min,max,step=0.01,hint,placeholder}:{label:string;value:number|null;onChange:(v:number)=>void;min?:number;max?:number;step?:number;hint?:string;placeholder?:string}){
 return <Field label={label} hint={hint}><input type="number" inputMode="decimal" min={min} max={max} step={step} placeholder={placeholder} value={value===null||!Number.isFinite(value)?'':value} onChange={e=>onChange(e.target.value===''?NaN:Number(e.target.value))}/></Field>;
}
const newSeed=()=>Math.floor(Math.random()*4294967295);

export function FundingSimulator(){
 useAnalyticsView('monte_carlo','monte_carlo_viewed');
 const {accounts,account:scoped}=useWorkspace(),{t}=useLanguage();
 const [accountId,setAccountId]=useState<string>(()=>scoped?.id??accounts[0]?.id??'');
 const chosen=accounts.find(a=>a.id===accountId)??null;
 const [s,setS]=useState<FundingScenario>(()=>({...defaultScenario(chosen),source:chosen?'trades':'manual'}));
 const [sample,setSample]=useState<Sample|null>(null),[loadingSample,setLoadingSample]=useState(false);
 const [result,setResult]=useState<FundingResult|null>(null),[sweep,setSweep]=useState<RiskSweep|null>(null),[benchmark,setBenchmark]=useState<Benchmark|undefined>(undefined),[ran,setRan]=useState<string>('');
 const [ranWith,setRanWith]=useState<FundingScenario|null>(null);
 const [busy,setBusy]=useState(false),[progress,setProgress]=useState(0),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const worker=useRef<Worker|null>(null),request=useRef(0),prefilled=useRef<string|null>(null),autoRun=useRef(false);
 const currency=sample?.currency??chosen?.currency??'USD';
 const set=<K extends keyof FundingScenario>(key:K,value:FundingScenario[K])=>setS(v=>({...v,[key]:value}));
 const setPhase=(i:number,patch:Partial<FundingPhase>)=>setS(v=>({...v,phases:v.phases.map((p,k)=>k===i?{...p,...patch}:p)}));
 const setFunded=(patch:Partial<FundingScenario['funded']>)=>setS(v=>({...v,funded:{...v.funded,...patch}}));

 // ?account= from "Simular si pasaría un challenge".
 useEffect(()=>{const id=new URLSearchParams(window.location.search).get('account');if(id&&accounts.some(a=>a.id===id))setAccountId(id);},[accounts]);
 // The chosen account's realized R, the firm templates and its active phase's rules.
 useEffect(()=>{let live=true;setLoadingSample(true);
  api<Sample>(`/api/simulator/sample${accountId?`?account=${accountId}`:''}`).then(data=>{if(!live)return;setSample(data);
   if(accountId&&prefilled.current!==accountId){prefilled.current=accountId;
    setS(v=>{let next:FundingScenario={...v,accountId,accountSize:Number(data.initialBalance??v.accountSize),riskPct:data.defaultRiskPercent?Math.round(Number(data.defaultRiskPercent)*10000)/100:1,source:data.r.length?'trades':'manual'};
     const tpl=data.templates.find(x=>x.id===(data.stage?.templateId??''));if(tpl)next=applyTemplate(next,tpl);
     if(data.stage){const st=data.stage;next={...next,phases:next.phases.map((p,i)=>i===0?{...p,targetPct:st.profitTargetPct?Number(st.profitTargetPct):p.targetPct,maxLossPct:Number(st.maxLossPct),dailyLossPct:st.dailyLossPct?Number(st.dailyLossPct):null,drawdown:(st.drawdownType==='trailing'?'trailing_intraday':st.drawdownType) as FundingPhase['drawdown'],minDays:st.minTradingDays??p.minDays}:p)};}
     return next;});}
  }).catch(e=>{if(live)setError(message(e));}).finally(()=>{if(live)setLoadingSample(false);});
  return ()=>{live=false;};},[accountId]);

 const run=useCallback((values:FundingScenario,withSweep=true)=>{
  const parsed=fundingScenarioSchema.safeParse(values);
  if(!parsed.success){setError(fill(t('sim.invalid'),{issue:parsed.error.issues.map(i=>`${i.path.join('.')}: ${i.message}`).join(' · ')}));return;}
  setError('');setBusy(true);setProgress(0);setSweep(null);setBenchmark(undefined);
  const id=++request.current;
  if(!worker.current){worker.current=new Worker(new URL('../../workers/funding.worker.ts',import.meta.url));}
  worker.current.onmessage=(event:MessageEvent<FundingReply>)=>{const reply=event.data;if(reply.id!==request.current)return;
   if(reply.type==='progress')setProgress(reply.share);
   else if(reply.type==='result'){setResult(reply.result);setRanWith(parsed.data);try{localStorage.setItem(LAST_FUNDING_KEY,JSON.stringify(summarizeFunding(parsed.data,reply.result)));}catch{/* the PDF just has no simulation */}setRan(JSON.stringify(parsed.data));if(!withSweep)setBusy(false);}
   else if(reply.type==='sweep'){setSweep(reply.sweep);setBenchmark(reply.benchmark);setBusy(false);}
   else{setError(reply.message);setBusy(false);}};
  worker.current.postMessage({id,input:engineInput(parsed.data,parsed.data.source==='trades'?sample?.r??[]:[]),sweep:withSweep});
  trackAnalytics('monte_carlo','simulation_run',{simulation_size:SIM_PATHS});
 },[sample,t]);
 useEffect(()=>()=>worker.current?.terminate(),[]);
 // First result as soon as the trades are in.
 useEffect(()=>{if(!autoRun.current&&sample&&!loadingSample){autoRun.current=true;run(s);}},[sample,loadingSample,run,s]);

 const stale=Boolean(result)&&ran!==JSON.stringify(fundingScenarioSchema.safeParse(s).data??{});
 const sampleMean=sample?.r.length?sample.r.reduce((a,b)=>a+b,0)/sample.r.length:null;
 const usingTrades=s.source==='trades'&&Boolean(sample?.r.length);
 const template=sample?.templates.find(x=>x.id===s.templateId)??null;

 return <>
  <PageHeading eyebrow={t('sim.eyebrow')} title={t('sim.title')} description={t('sim.description')}
   actions={<ScenarioActions kind="funding" accept={['simulation','bankroll']} input={s} onLoad={(raw,kind)=>{const next=fromLegacy(kind,raw);if(!next)throw new Error(fill(t('sim.invalid'),{issue:kind}));
    if(next.accountId&&accounts.some(a=>a.id===next.accountId))setAccountId(next.accountId);setS(next);setNotice(kind==='funding'?'':t('sim.legacyLoaded'));run(next);}}/>}/>
  <div className="tool-layout sim-layout">
   <Panel className="controls-panel sticky-controls sim-controls" tour="sim-inputs">
    <section className="sim-section"><h2>{t('sim.data')}</h2>
     <div className="segmented" role="radiogroup" aria-label={t('sim.data')}>{(['trades','manual'] as const).map(v=><button key={v} type="button" role="radio" aria-checked={s.source===v} className={s.source===v?'active':''} onClick={()=>set('source',v)}>{t(v==='trades'?'sim.mine':'sim.manual')}</button>)}</div>
     {s.source==='trades'?<>
      {accounts.length>0&&<Field label={t('sim.account')}><select value={accountId} onChange={e=>setAccountId(e.target.value)}>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>}
      {loadingSample?<p className="muted" role="status">{t('sim.loadingSample')}</p>:sample&&sample.r.length>0?<>
       <p className="sim-sample">{fill(t('sim.sampleInfo'),{count:sample.r.length,mean:formatR(sampleMean)})}</p>
       {sample.withoutR>0&&<p className="muted small">{fill(t('sim.sampleSkipped'),{count:sample.withoutR})}</p>}
       {sample.r.length<30&&<p className="sim-warning" role="alert"><TriangleAlert size={14} aria-hidden="true"/>{t('sim.lowSample')}</p>}
      </>:<p className="sim-warning">{t('sim.noSample')}</p>}
     </>:<div className="form-grid">
      <Num label={t('sim.winRate')} value={Math.round(s.winRate*10000)/100} min={0} max={100} step={0.1} onChange={v=>set('winRate',v/100)}/>
      <Num label={t('sim.avgWin')} value={s.avgWinR} min={0} max={100} step={0.1} onChange={v=>set('avgWinR',v)}/>
      <Num label={t('sim.avgLoss')} value={s.avgLossR} min={0} max={100} step={0.1} onChange={v=>set('avgLossR',v)}/>
     </div>}
    </section>
    <section className="sim-section"><h2>{t('sim.pace')}</h2><div className="form-grid">
     <Num label={t('sim.risk')} hint={t('sim.riskHint')} value={s.riskPct} min={0.01} max={10} step={0.05} onChange={v=>set('riskPct',v)}/>
     <Num label={t('sim.perDayAvg')} value={s.tradesPerDayAvg} min={0.1} max={20} step={0.1} onChange={v=>set('tradesPerDayAvg',v)}/>
     <Num label={t('sim.perDayMax')} value={s.tradesPerDayMax} min={1} max={20} step={1} onChange={v=>set('tradesPerDayMax',v)}/>
    </div></section>
    <section className="sim-section" data-tour="sim-rules"><h2>{t('sim.rules')}</h2>
     <Field label={t('sim.template')}><select value={s.templateId??''} onChange={e=>{const tpl=sample?.templates.find(x=>x.id===e.target.value);setS(v=>tpl?applyTemplate(v,tpl):{...v,templateId:null});}}>
      <option value="">{t('sim.custom')}</option>{(sample?.templates??[]).map(x=><option key={x.id} value={x.id}>{x.firm} · {x.program}</option>)}</select></Field>
     {template&&<p className="muted small">{fill(t('stages.templateSource'),{source:template.sourceName||template.firm,date:template.verifiedOn?formatDate(template.verifiedOn):'—'})}</p>}
     <div className="form-grid">
      <Num label={t('sim.size')} value={s.accountSize} min={1} step={100} onChange={v=>set('accountSize',v)}/>
      <Num label={t('sim.fee')} value={s.fee} min={0} step={1} onChange={v=>set('fee',v)}/>
     </div>
     <div className="segmented" role="radiogroup" aria-label={t('sim.phases')}>{[1,2].map(n=><button key={n} type="button" role="radio" aria-checked={s.phases.length===n} className={s.phases.length===n?'active':''} onClick={()=>setS(v=>({...v,phases:n===1?v.phases.slice(0,1):[v.phases[0],v.phases[1]??{...v.phases[0],targetPct:5}]}))}>{t(n===1?'sim.onePhase':'sim.twoPhases')}</button>)}</div>
     {s.phases.map((p,i)=><fieldset key={i} className="sim-phase"><legend>{fill(t('sim.phase'),{n:i+1})}</legend><div className="form-grid">
      <Num label={t('sim.target')} value={p.targetPct} min={0.01} max={100} onChange={v=>setPhase(i,{targetPct:v})}/>
      <Num label={t('sim.maxLoss')} value={p.maxLossPct} min={0.01} max={100} onChange={v=>setPhase(i,{maxLossPct:v})}/>
      <Num label={t('sim.dailyLoss')} value={p.dailyLossPct} min={0.01} max={100} placeholder={t('sim.none')} onChange={v=>setPhase(i,{dailyLossPct:Number.isFinite(v)?v:null})}/>
      <Num label={t('sim.minDays')} value={p.minDays} min={0} max={365} step={1} onChange={v=>setPhase(i,{minDays:Number.isFinite(v)?Math.round(v):0})}/>
      <Num label={t('sim.maxDays')} value={p.maxDays} min={1} max={365} step={1} placeholder={t('sim.none')} onChange={v=>setPhase(i,{maxDays:Number.isFinite(v)?Math.round(v):null})}/>
     </div><DrawdownChoice name={`sim-dd-${i}`} value={p.drawdown} onChange={kind=>setPhase(i,{drawdown:kind})}/></fieldset>)}
     <fieldset className="sim-phase"><legend>{t('sim.funded')}</legend><div className="form-grid">
      <Num label={t('sim.maxLoss')} value={s.funded.maxLossPct} min={0.01} max={100} onChange={v=>setFunded({maxLossPct:v})}/>
      <Num label={t('sim.dailyLoss')} value={s.funded.dailyLossPct} min={0.01} max={100} placeholder={t('sim.none')} onChange={v=>setFunded({dailyLossPct:Number.isFinite(v)?v:null})}/>
      <Num label={t('sim.split')} value={s.funded.splitPct} min={1} max={100} step={1} onChange={v=>setFunded({splitPct:v})}/>
      <Field label={t('sim.payoutEvery')}><select value={s.funded.payoutEveryDays} onChange={e=>setFunded({payoutEveryDays:Number(e.target.value) as 14|30})}><option value={14}>{t('sim.days14')}</option><option value={30}>{t('sim.days30')}</option></select></Field>
      <Num label={t('sim.firstPayout')} value={s.funded.firstPayoutDays} min={0} max={365} step={1} onChange={v=>setFunded({firstPayoutDays:Number.isFinite(v)?Math.round(v):0})}/>
     </div><DrawdownChoice name="sim-dd-funded" value={s.funded.drawdown} onChange={kind=>setFunded({drawdown:kind})}/></fieldset>
    </section>
    <section className="sim-section"><h2>{t('sim.simulation')}</h2><p className="muted small">{fill(t('sim.simulationText'),{paths:number(SIM_PATHS,0),months:number(SIM_FUNDED_MONTHS,0)})}</p>
     <div className="sim-seed"><Num label={t('sim.seed')} value={s.seed} min={0} step={1} onChange={v=>set('seed',Number.isFinite(v)?Math.max(0,Math.round(v))>>>0:0)}/>
      <Button type="button" variant="secondary" onClick={()=>{const next={...s,seed:newSeed()};setS(next);run(next);}}><Shuffle size={15}/>{t('sim.newSeed')}</Button></div>
     <Button className="full-width" loading={busy} onClick={()=>run(s)}><Play size={15}/>{busy?fill(t('sim.running'),{pct:percent(progress*100,0)}):t('sim.run')}</Button>
    </section>
   </Panel>
   <div className="sim-results">
    <ErrorMessage error={error}/>
    {notice&&<p className="info-note">{notice}</p>}
    {stale&&!busy&&<p className="info-note">{t('sim.stale')}</p>}
    {result&&ranWith&&<FundingResults result={result} sweep={sweep} benchmark={benchmark} currency={currency} usingTrades={usingTrades} busy={busy}
     inputs={{accountSize:ranWith.accountSize,riskPct:ranWith.riskPct,fee:ranWith.fee,budget:s.budget,maxLossPct:ranWith.phases[0].maxLossPct,targetPct:ranWith.phases[0].targetPct,splitPct:ranWith.funded.splitPct,fundedMonths:SIM_FUNDED_MONTHS}}
     budgetInput={<Num label={`${t('sim.budget')} (${currency})`} value={s.budget} min={0} step={10} onChange={v=>set('budget',Number.isFinite(v)?v:0)}/>}
     onUseRisk={risk=>{const next={...s,riskPct:risk};setS(next);run(next);}}/>}
    {result&&<p className="muted small sim-timing">{fill(t('sim.timing'),{paths:number(result.paths,0),seconds:number(result.elapsedMs/1000,2,2),seed:result.seed})}</p>}
   </div>
  </div>
 </>;
}

export {FanChart} from './funding-results';
