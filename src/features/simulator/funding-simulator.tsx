'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {Play,Shuffle,TriangleAlert} from 'lucide-react';
import {ResponsiveContainer,ComposedChart,Area,Line,LineChart,XAxis,YAxis,CartesianGrid,Tooltip,ReferenceLine} from 'recharts';
import {PageHeading,Panel,Button,Field,ErrorMessage} from '@/components/ui';
import {DrawdownChoice} from '@/components/drawdown-choice';
import {ScenarioActions} from '@/features/workspace/scenarios';
import {useWorkspace} from '@/features/workspace/context';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {fill} from '@/lib/message-format';
import {money,number,percent,axisPercent,formatR,formatDate} from '@/lib/format';
import {InfoTip} from '@/components/info-tip';
import {LAST_FUNDING_KEY,summarizeFunding} from '@/lib/report/simulation-summary';
import {api,message} from '@/lib/client';
import {trackAnalytics,useAnalyticsView} from '@/lib/analytics/client';
import {applyTemplate,defaultScenario,engineInput,fromLegacy,fundingScenarioSchema,SIM_PATHS,SIM_FUNDED_MONTHS,type FundingScenario} from '@/lib/simulation/funding-input';
import {bankroll,SAFETY_TRADE_CAP,type FailReason,type FundingPhase,type FundingResult} from '@/lib/simulation/funding';
import type {bestRisk} from '@/lib/simulation/funding';
import type {FundingReply} from '@/workers/funding-messages';
import type {FirmTemplate} from '@/types/trading';

type Sample={r:number[];closed:number;withoutR:number;currency:string;templates:FirmTemplate[];initialBalance?:string;defaultRiskPercent?:string|null;
 stage?:{templateId:string|null;profitTargetPct:string|null;maxLossPct:string;dailyLossPct:string|null;drawdownType:string;minTradingDays:number|null;profitSplitPct:string|null}|null};
type Sweep=ReturnType<typeof bestRisk>;
const REASONS:FailReason[]=['daily','max','timeout','unresolved'];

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
 const [result,setResult]=useState<FundingResult|null>(null),[sweep,setSweep]=useState<Sweep|null>(null),[ran,setRan]=useState<string>('');
 const [busy,setBusy]=useState(false),[progress,setProgress]=useState(0),[error,setError]=useState(''),[routes,setRoutes]=useState(false),[notice,setNotice]=useState('');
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
  setError('');setBusy(true);setProgress(0);setSweep(null);
  const id=++request.current;
  if(!worker.current){worker.current=new Worker(new URL('../../workers/funding.worker.ts',import.meta.url));}
  worker.current.onmessage=(event:MessageEvent<FundingReply>)=>{const reply=event.data;if(reply.id!==request.current)return;
   if(reply.type==='progress')setProgress(reply.share);
   else if(reply.type==='result'){setResult(reply.result);try{localStorage.setItem(LAST_FUNDING_KEY,JSON.stringify(summarizeFunding(parsed.data,reply.result)));}catch{/* the PDF just has no simulation */}setRan(JSON.stringify(parsed.data));if(!withSweep)setBusy(false);}
   else if(reply.type==='sweep'){setSweep(reply.sweep);setBusy(false);}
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
    {result&&<Results result={result} sweep={sweep} currency={currency} routes={routes} setRoutes={setRoutes} usingTrades={usingTrades}
     budget={s.budget} fee={s.fee} onBudget={v=>set('budget',v)} onUseRisk={risk=>{const next={...s,riskPct:risk};setS(next);run(next);}} busy={busy}/>}
   </div>
  </div>
 </>;
}

function Results({result:r,sweep,currency,routes,setRoutes,usingTrades,budget,fee,onBudget,onUseRisk,busy}:{result:FundingResult;fee:number;sweep:Sweep|null;currency:string;routes:boolean;setRoutes:(v:boolean)=>void;usingTrades:boolean;budget:number;onBudget:(v:number)=>void;onUseRisk:(risk:number)=>void;busy:boolean}){
 const {t}=useLanguage(),pct=(v:number,d=1)=>percent(v*100,d);
 const failed=REASONS.reduce((n,k)=>n+r.reasons[k],0);
 return <>
  <Panel className="sim-headline" tour="sim-headline">
   <div className="sim-headline-main"><span className="eyebrow">{t('sim.headline')}</span><strong className="sim-big">{pct(r.pPass)}</strong>
    <span className="muted">{fill(t('sim.interval'),{lo:pct(r.ci[0]),hi:pct(r.ci[1])})}</span></div>
   <ul className="sim-phase-rates">{r.phases.map((p,i)=><li key={i}>{fill(t('sim.phaseRate'),{n:i+1,rate:pct(p.rate)})}</li>)}
    <li>{r.medianDaysToPass===null?t('sim.noPass'):fill(t('sim.medianDays'),{days:number(Math.round(r.medianDaysToPass),0)})}</li></ul>
   {failed>0&&<div className="sim-reasons"><h3>{t('sim.reasons')}</h3>{REASONS.map(k=><div key={k} className="sim-reason"><span>{t(`sim.reason.${k}` as MessageKey)}<InfoTip label={t(`sim.reason.${k}` as MessageKey)} text={fill(t(`sim.reasonTip.${k}` as MessageKey),{cap:number(SAFETY_TRADE_CAP,0)})}/></span>
    <div className="sim-reason-bar" aria-hidden="true"><span style={{width:`${r.reasons[k]/r.paths*100}%`}}/></div><strong>{pct(r.reasons[k]/r.paths)}</strong></div>)}</div>}
  </Panel>
  <Panel title={t(routes?'sim.routes':'sim.fan')} actions={<label className="sim-toggle"><span>{t('sim.routes')}</span><span className="switch-control"><input type="checkbox" role="switch" checked={routes} onChange={e=>setRoutes(e.target.checked)}/><i aria-hidden="true"/></span></label>}>
   <p className="panel-note sim-chart-note">{t(routes?'sim.routesNote':'sim.fanNote')}</p>
   {routes?<RoutesChart routes={r.routes}/>:<FanChart fan={r.fan}/>}
   {r.fanTruncated>0&&<p className="panel-note sim-chart-note">{fill(t('sim.fanWindow'),{days:r.fanWindow,share:pct(r.fanTruncated/r.paths)})}</p>}
  </Panel>
  <Panel title={t('sim.money')} tour="sim-money"><div className="sim-money">
   <div className="metric"><div className="metric-label">{t('sim.ev')}</div><div className={`metric-value ${r.ev>=0?'positive':'negative'}`}>{money(r.ev,currency)}</div><div className="metric-detail">{t('sim.evText')}</div></div>
   <div className="metric"><div className="metric-label">{t('sim.breakEven')}</div><div className="metric-value">{r.breakEven===null?'—':r.breakEven>1?'> 100 %':pct(r.breakEven)}</div><div className="metric-detail">{r.breakEven===null?t('sim.breakEvenNone'):''}</div></div>
   <div className="metric"><div className="metric-label">{t('sim.avgPayout')}</div><div className="metric-value">{money(r.funded.avgPayout,currency)}</div><div className="metric-detail">{r.funded.reached?fill(t('sim.withPayout'),{share:pct(r.funded.withPayout/r.funded.reached)}):''}</div></div>
  </div></Panel>
  <Panel title={t('sim.bankroll')} className="sim-bankroll"><div id="bankroll" className="sim-money">
   <Num label={`${t('sim.budget')} (${currency})`} value={budget} min={0} step={10} onChange={v=>onBudget(Number.isFinite(v)?v:0)}/>
   <BankrollFacts pPass={r.pPass} fee={fee} budget={budget}/>
  </div></Panel>
  <Panel title={t('sim.best')}>
   {!sweep?<p className="table-status" role="status">{busy?t('sim.bestCalculating'):'—'}</p>:<>
    <p className="panel-note sim-chart-note">{t(sweep.by==='ev'?'sim.bestText':'sim.bestTextPass')}</p>
    <div className="table-scroll"><table className="breakdown-table sim-best"><thead><tr><th>{t('sim.col.risk')}</th><th className="numeric">{t('sim.col.pass')}</th><th className="numeric">{t('sim.col.ev')}</th><th/></tr></thead>
     <tbody>{sweep.rows.map(row=><tr key={row.riskPct} className={row.riskPct===sweep.best?'best':''}><td>{riskLabel(row.riskPct)}</td><td className="numeric">{pct(row.pPass)}</td><td className={`numeric ${row.ev>=0?'positive':'negative'}`}>{money(row.ev,currency)}</td>
      <td>{row.riskPct===sweep.best&&row.riskPct!==r.riskPct&&<button type="button" className="text-link" onClick={()=>onUseRisk(row.riskPct)}>{fill(t('sim.bestUse'),{risk:riskLabel(row.riskPct)})}</button>}</td></tr>)}</tbody></table></div>
   </>}
  </Panel>
  <p className="sim-disclaimer">{usingTrades?fill(t('sim.disclaimer'),{count:r.sampleSize}):t('sim.disclaimerManual')}</p>
  <p className="muted small sim-timing">{fill(t('sim.timing'),{paths:number(r.paths,0),seconds:number(r.elapsedMs/1000,2,2),seed:r.seed})}</p>
 </>;
}

/** floor(budget ÷ fee) attempts, 1 − (1 − P)^N, ceil(ln 0.1 ÷ ln(1 − P)): the engine's tested formulas. */
function BankrollFacts({pPass,fee,budget}:{pPass:number;fee:number;budget:number}){
 const {t}=useLanguage(),{attempts,pAny,for90}=bankroll(pPass,fee,budget);
 return <>
  <div className="metric"><div className="metric-label">{t('sim.attempts')}</div><div className="metric-value">{attempts===null?t('sim.attemptsFree'):number(attempts,0)}</div></div>
  <div className="metric"><div className="metric-label">{t('sim.pAny')}</div><div className="metric-value">{percent(pAny*100,1)}</div></div>
  <div className="metric"><div className="metric-label">{t('sim.for90')}</div><div className="metric-value">{for90===null?t('sim.never'):number(for90,0)}</div></div>
 </>;
}

/** Risk levels keep their two decimals (0.25 %, not 0.3 %). */
const riskLabel=(v:number)=>`${v.toFixed(2)}\u00a0%`;
const axis={stroke:'var(--muted)',fontSize:12,tickLine:false,axisLine:false};
export function FanChart({fan}:{fan:FundingResult['fan']}){
 const {t}=useLanguage(),data=fan.map(f=>({day:f.day,outer:[f.p5,f.p95],inner:[f.p25,f.p75],p50:f.p50}));
 return <div className="sim-chart" role="img" aria-label={t('sim.fanNote')}><ResponsiveContainer width="100%" height={280}><ComposedChart data={data} margin={{top:8,right:12,left:0,bottom:0}}>
  <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false}/>
  <XAxis dataKey="day" {...axis} minTickGap={28}/><YAxis {...axis} width={48} tickFormatter={v=>axisPercent(Number(v))}/>
  <ReferenceLine y={0} stroke="var(--muted)"/>
  <Tooltip contentStyle={{background:'var(--card)',border:'1px solid var(--border)',borderRadius:8}} labelFormatter={d=>fill(t('sim.day'),{n:String(d)})} formatter={(v:unknown)=>Array.isArray(v)?`${percent(v[0] as number)} – ${percent(v[1] as number)}`:percent(Number(v))}/>
  <Area dataKey="outer" stroke="none" fill="var(--primary)" fillOpacity={0.12} isAnimationActive={false} name="5–95 %"/>
  <Area dataKey="inner" stroke="none" fill="var(--primary)" fillOpacity={0.25} isAnimationActive={false} name="25–75 %"/>
  <Line dataKey="p50" stroke="var(--primary)" strokeWidth={2} dot={false} isAnimationActive={false} name="50 %"/>
 </ComposedChart></ResponsiveContainer></div>;
}
function RoutesChart({routes}:{routes:number[][]}){
 const {t}=useLanguage(),longest=Math.max(...routes.map(r=>r.length));
 const data=Array.from({length:longest},(_,d)=>{const row:Record<string,number|null>={day:d};routes.forEach((r,i)=>{row[`r${i}`]=d<r.length?r[d]:null;});return row;});
 return <div className="sim-chart" role="img" aria-label={t('sim.routesNote')}><ResponsiveContainer width="100%" height={280}><LineChart data={data} margin={{top:8,right:12,left:0,bottom:0}}>
  <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false}/><XAxis dataKey="day" {...axis} minTickGap={28}/><YAxis {...axis} width={48} tickFormatter={v=>axisPercent(Number(v))}/><ReferenceLine y={0} stroke="var(--muted)"/>
  {routes.map((_,i)=><Line key={i} dataKey={`r${i}`} stroke="var(--primary)" strokeOpacity={0.35} strokeWidth={1} dot={false} isAnimationActive={false} connectNulls={false}/>)}
 </LineChart></ResponsiveContainer></div>;
}
