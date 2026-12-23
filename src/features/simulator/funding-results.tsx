'use client';
/**
 * The simulator's results column (Dec 23 redesign, docs/simulador/simulador-opcion-a.png). Five blocks, all read
 * from one FundingResult (the current inputs) plus the comparisons that need their own runs: the no-edge
 * benchmark and the risk table (same seed and paths). Formatting goes through src/lib/format.ts only.
 */
import {useId,useState,type ReactNode} from 'react';
import {ResponsiveContainer,ComposedChart,Area,Line,LineChart,XAxis,YAxis,CartesianGrid,Tooltip,ReferenceLine,Label} from 'recharts';
import {Button} from '@/components/ui';
import {InfoTip} from '@/components/info-tip';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {fill} from '@/lib/message-format';
import {axisPercent,moneyDigits,number,percent,probability,signedMoneyDigits,signedPoints} from '@/lib/format';
import {SAFETY_TRADE_CAP,type FundingResult} from '@/lib/simulation/funding';
import {business,equationPrecision,fractionOfBudget,gaugeMax,riskSentence,riskTags,showLowSample,tolerance} from '@/lib/simulation/funding-view';
import type {Benchmark,RiskSweep} from '@/workers/funding-messages';

export type ResultInputs={accountSize:number;riskPct:number;fee:number;budget:number;maxLossPct:number;targetPct:number;splitPct:number;fundedMonths:number};

/** Risk levels keep at least two decimals (0.25 %, 1.00 %). */
export const riskLabel=(v:number)=>`${number(v,3,2)}\u00a0%`;
const pctOf=(n:number,d:number)=>d>0?n/d:0;

function Tip({label,text}:{label:string;text:string}){const {t}=useLanguage();return <InfoTip label={label} title={t('sim.r.how')} text={text}/>;}
function BlockTitle({title,sub,tip,id}:{title:string;sub?:string;tip:string;id:string}){
 return <header className="simr-head"><h2 id={id}>{title}<Tip label={title} text={tip}/></h2>{sub&&<p>{sub}</p>}</header>;
}
function Metric({label,tip,value,tone,sub,className=''}:{label:string;tip:string;value:ReactNode;tone?:string;sub?:ReactNode;className?:string}){
 return <div className={`simr-metric ${className}`}><div className="simr-label">{label}<Tip label={label} text={tip}/></div><div className={`simr-value ${tone?`t-${tone}`:''}`}>{value}</div>{sub&&<div className="simr-sub">{sub}</div>}</div>;
}

export function FundingResults({result:r,sweep,benchmark,inputs,currency,usingTrades,busy,onUseRisk,budgetInput}:{
 result:FundingResult;sweep:RiskSweep|null;benchmark:Benchmark|undefined;inputs:ResultInputs;currency:string;usingTrades:boolean;busy:boolean;
 onUseRisk:(risk:number)=>void;budgetInput:ReactNode;
}){
 const {t}=useLanguage(),ids={a:useId(),b:useId(),c:useId(),d:useId(),e:useId()};
 const paths=number(r.paths,0),cur=currency;
 return <div className="simr">
  <Answer r={r} benchmark={benchmark} inputs={inputs} cur={cur} paths={paths} id={ids.a}/>
  <section className="simr-block" aria-labelledby={ids.b}>
   <BlockTitle id={ids.b} title={t('sim.r.know')} tip={t('sim.r.knowTip')}/>
   <div className="simr-two"><RealAccount r={r} inputs={inputs} cur={cur}/><Payouts r={r} inputs={inputs} cur={cur} paths={paths}/></div>
  </section>
  <Order r={r} inputs={inputs} cur={cur} id={ids.c}/>
  <Risk sweep={sweep} cur={cur} busy={busy} onUseRisk={onUseRisk} id={ids.d}/>
  <Business r={r} inputs={inputs} cur={cur} id={ids.e} budgetInput={budgetInput}/>
  <footer className="simr-footer">
   {showLowSample(usingTrades,r.sampleSize)&&<span className="simr-chip warning" role="status">{fill(t('sim.r.lowSample'),{n:number(r.sampleSize,0)})}</span>}
   <span>{fill(t('sim.r.footer'),{paths,margin:probability(r.margin.pp/100)})}<Tip label={t('sim.r.footer').split(' · ')[1]??''} text={fill(t(r.margin.method==='wilson'?'sim.r.marginTipWilson':'sim.r.marginTip'),{paths})}/></span>
  </footer>
 </div>;
}

/** Block 1 — La respuesta. */
function Answer({r,benchmark,inputs,cur,paths,id}:{r:FundingResult;benchmark:Benchmark|undefined;inputs:ResultInputs;cur:string;paths:string;id:string}){
 const {t}=useLanguage(),worth=r.ev>0,funded=r.funded.reached;
 const pass=Math.round(r.pPass*100),collect=Math.round(r.pCollect*100);
 const eq=equationPrecision(r.pPass,r.funded.avgPayout,inputs.fee,r.ev);
 const causes=fill(t('sim.r.causes'),{daily:probability(r.reasons.daily/r.paths),max:probability(r.reasons.max/r.paths),timeout:probability(r.reasons.timeout/r.paths)});
 const passTip=[fill(t('sim.r.pPassTip'),{paths}),...r.phases.map((p,i)=>fill(t('sim.r.phaseRate'),{n:i+1,rate:probability(p.rate)})),causes,
  ...(r.reasons.unresolved>0?[`${t('sim.reason.unresolved')}: ${probability(r.reasons.unresolved/r.paths)}. ${fill(t('sim.reasonTip.unresolved'),{cap:number(SAFETY_TRADE_CAP,0)})}`]:[])].join('\n');
 const head=fill(t('sim.r.headline'),{pass:'\u0000',collect:'\u0001'}).split(/(\u0000|\u0001)/);
 const benchSub=benchmark===undefined?<>{t('sim.r.pPassBenchWait')}</>:benchmark===null?<>{t('sim.r.pPassNoBench')}</>
  :<>{fill(t('sim.r.pPassSub'),{p0:probability(benchmark.pPass),diff:signedPoints((r.pPass-benchmark.pPass)*100)})}<Tip label={t('sim.r.noEdgeTip').split('(')[0]} text={fill(t('sim.r.noEdgeTip'),{p0:probability(benchmark.winRate)})}/></>;
 return <section className="simr-block" aria-labelledby={id} data-tour="sim-headline">
  <BlockTitle id={id} title={t('sim.r.answer')} tip={t('sim.r.answerTip')}/>
  <div className="simr-card simr-answer">
   <div className="simr-answer-top">
    <span className={`simr-badge ${worth?'profit':'loss'}`}><span aria-hidden="true">●</span> {t(worth?'sim.r.worth':'sim.r.notWorth')}</span>
    <p className="simr-sentence">{head.map((part,i)=>part==='\u0000'?<span key={i} className="t-primary">{fill(t('sim.r.headPass'),{n:pass})}</span>:part==='\u0001'?<span key={i} className="t-profit">{fill(t('sim.r.headCollect'),{n:collect})}</span>:part)}</p>
   </div>
   <div className="simr-three">
    <Metric label={t('sim.r.pPass')} tip={passTip} value={probability(r.pPass)} tone="primary" sub={benchSub}/>
    <Metric label={t('sim.r.pCollect')} tip={fill(t('sim.r.pCollectTip'),{paths})} value={probability(r.pCollect)} tone="profit"
     sub={funded?fill(t('sim.r.pCollectSub'),{x:probability(pctOf(r.funded.withPayout,funded))}):t('sim.r.pCollectNone')}/>
    <Metric label={t('sim.r.ev')} tip={t('sim.r.evTip')} value={signedMoneyDigits(r.ev,cur,0)} tone={worth?'profit':'loss'}
     sub={inputs.fee>0?fill(t('sim.r.evSub'),{fee:moneyDigits(inputs.fee,cur,0)}):t('sim.r.evSubFree')}/>
   </div>
   <p className="simr-equation"><span className="t-muted">{t('sim.r.equation')}</span> {(()=>{
    const parts=fill(t('sim.r.equationText'),{pass:'\u0000',payout:'\u0001',fee:'\u0002',ev:'\u0003'}).split(/(\u0000|\u0001|\u0002|\u0003)/);
    const v:Record<string,ReactNode>={'\u0000':`${number(r.pPass*100,eq.pct,eq.pct)}\u00a0%`,'\u0001':<b>{moneyDigits(r.funded.avgPayout,cur,eq.money)}</b>,'\u0002':moneyDigits(inputs.fee,cur,eq.money),'\u0003':<b className={worth?'profit':'loss'}>{signedMoneyDigits(r.ev,cur,eq.money)}</b>};
    return parts.map((p,i)=><span key={i}>{v[p]??p}</span>);})()}</p>
  </div>
 </section>;
}

/** Block 2, card A — Tu cuenta real. */
function RealAccount({r,inputs,cur}:{r:FundingResult;inputs:ResultInputs;cur:string}){
 const {t}=useLanguage(),loss=inputs.accountSize*inputs.maxLossPct/100,riskMoney=inputs.accountSize*inputs.riskPct/100;
 const frac=fractionOfBudget(inputs.riskPct,inputs.maxLossPct),N=tolerance(inputs.maxLossPct,inputs.riskPct);
 const fraction=frac===null?'—':frac.kind==='named'?t(`sim.r.frac.${frac.key}` as MessageKey):fill(t('sim.r.frac.pct'),{pct:percent(frac.value)});
 const text=fill(t('sim.r.realText'),{account:moneyDigits(inputs.accountSize,cur,0),loss:moneyDigits(loss,cur,0),pct:percent(inputs.maxLossPct),risk:percent(inputs.riskPct),riskMoney:moneyDigits(riskMoney,cur,0),fraction:'\u0000'}).split('\u0000');
 const {median,p95}=r.streak,max=gaugeMax(N,p95),at=(v:number)=>`${Math.min(100,v/max*100)}%`;
 const streak=fill(t('sim.r.streakText'),{normal:number(median,0),p95:number(p95,0)});
 return <div className="simr-card">
  <div className="simr-label">{t('sim.r.real')}<Tip label={t('sim.r.real')} text={t('sim.r.realTip')}/></div>
  <div className="simr-real"><span className="simr-value">{moneyDigits(loss,cur,0)}</span><s>{moneyDigits(inputs.accountSize,cur,0)}</s></div>
  <p className="simr-text">{text[0]}<b>{fraction}</b>{text[1]}</p>
  {N===null?<p className="simr-text">{t('sim.r.surviveNone')}</p>:<>
   <h3 className="simr-survive">{fill(t('sim.r.survive'),{n:'\u0000'}).split('\u0000').map((p,i)=>i?<span key={i}><span className="t-loss">{number(N,0)}</span>{p}</span>:<span key={i}>{p}</span>)}<Tip label={t('sim.r.streakTip').split('(')[0]} text={t('sim.r.streakTip')}/></h3>
   <div className="simr-gauge" role="img" aria-label={fill(t('sim.r.gaugeLabel'),{normal:number(median,0),p95:number(p95,0),n:number(N,0)})}>
    <span className="simr-gauge-fill" style={{width:at(N)}}/>
    <span className="simr-gauge-line" style={{left:at(N)}}><em className="above t-loss">{fill(t('sim.r.gaugeLost'),{n:number(N,0)})}</em></span>
    <span className="simr-gauge-dot warning" style={{left:at(median)}}><em className="below t-warning">{fill(t('sim.r.gaugeNormal'),{n:number(median,0)})}</em></span>
    <span className="simr-gauge-dot loss" style={{left:at(p95)}}><em className="below2 t-loss">{fill(t('sim.r.gauge95'),{n:number(p95,0)})}</em></span>
   </div>
   <p className="simr-text">{streak}{p95>N?<b className="loss">{t('sim.r.streakOver')}</b>:t('sim.r.streakUnder')}</p>
  </>}
 </div>;
}

/** Block 2, card B — Retiros en {n} meses fondeado. */
function Payouts({r,inputs,cur,paths}:{r:FundingResult;inputs:ResultInputs;cur:string;paths:string}){
 const {t}=useLanguage(),f=r.funded,months=number(inputs.fundedMonths,0);
 const perPayout=f.payoutEvents>0?f.traderTotal/f.payoutEvents:null;
 const bars:[MessageKey,number,string][]=[['sim.r.barPass',r.passed,'primary'],['sim.r.barCollect',f.withPayout,'profit'],['sim.r.bar3',f.with3,'profit']];
 return <div className="simr-card">
  <div className="simr-label">{fill(t('sim.r.payouts'),{months})}<Tip label={fill(t('sim.r.payouts'),{months})} text={t('sim.r.payoutsTip')}/></div>
  {f.reached===0?<p className="simr-text">{t('sim.r.noFunded')}</p>:<div className="simr-stats">
   <Stat value={number(f.payoutEvents/f.reached,1,1)} label={t('sim.r.avgCount')} tip={t('sim.r.avgCountTip')}/>
   <Stat value={perPayout===null?'—':moneyDigits(perPayout,cur,0)} label={fill(t('sim.r.perPayout'),{split:percent(inputs.splitPct)})} tip={t('sim.r.perPayoutTip')}/>
   <Stat value={f.medianFirstPayoutDays===null?'—':fill(t('sim.r.days'),{n:number(Math.round(f.medianFirstPayoutDays),0)})} label={t('sim.r.firstPayout')} tip={t('sim.r.firstPayoutTip')}/>
  </div>}
  <div className="simr-bars" aria-label={fill(t('sim.r.barsTip'),{paths})}>
   {bars.map(([key,n,tone])=>{const share=n/r.paths;return <div key={key} className="simr-bar"><span>{t(key)}</span><span className="simr-bar-track"><span className={tone} style={{width:`${share*100}%`}}/></span><b>{fill(t('sim.r.of100'),{n:Math.round(share*100)})}</b></div>;})}
  </div>
  {f.reached>0&&<p className="simr-text">{fill(t('sim.r.burnLead'),{pct:probability(f.failed/f.reached),months})} <b>{t('sim.r.burnAdvice')}</b>.</p>}
 </div>;
}
function Stat({value,label,tip}:{value:string;label:string;tip:string}){return <div className="simr-stat"><strong>{value}</strong><span>{label}<Tip label={label} text={tip}/></span></div>;}

/** Block 3 — El orden de tus trades decide. */
function Order({r,inputs,cur,id}:{r:FundingResult;inputs:ResultInputs;cur:string;id:string}){
 const {t}=useLanguage();
 const tone=(v:number)=>v>0?'profit':v<0?'loss':'';
 const mode=r.net.mode;
 return <section className="simr-block" aria-labelledby={id}>
  <BlockTitle id={id} title={t('sim.r.order')} sub={t('sim.r.orderSub')} tip={t('sim.r.orderTip')}/>
  <div className="simr-card simr-order">
   <ChartSwitch r={r} inputs={inputs}/>
   <div className="simr-order-side">
    <div className="simr-legend"><span><i className="profit"/>{t('sim.r.passed')}</span><span><i className="loss"/>{t('sim.r.lost')}</span>{r.sample.some(p=>p.end==='timeout'||p.end==='unresolved')&&<span><i className="muted"/>{t('sim.r.timedOut')}</span>}</div>
    <Metric className="row" label={t('sim.r.mode')} tip={fill(t('sim.r.modeTip'),{width:moneyDigits(r.net.binWidth,cur,0),fee:moneyDigits(inputs.fee,cur,0)})}
     value={mode<0?fill(t('sim.r.lose'),{amount:moneyDigits(-mode,cur,0)}):signedMoneyDigits(mode,cur,0)} tone={tone(mode)}/>
    <Metric className="row" label={t('sim.r.median')} tip={t('sim.r.medianTip')} value={signedMoneyDigits(r.net.median,cur,0)}/>
    <Metric className="row" label={t('sim.r.p95')} tip={t('sim.r.p95Tip')} value={signedMoneyDigits(r.net.p95,cur,0)} tone={r.net.p95>0?'profit':tone(r.net.p95)}/>
   </div>
  </div>
 </section>;
}
function ChartSwitch({r,inputs}:{r:FundingResult;inputs:ResultInputs}){
 const {t}=useLanguage(),[view,setView]=useState<'routes'|'bands'>('routes');
 return <div className="simr-chart-wrap">
  <div className="segmented small" role="radiogroup" aria-label={t('sim.r.view')}>{(['bands','routes'] as const).map(v=><button key={v} type="button" role="radio" aria-checked={view===v} className={view===v?'active':''} onClick={()=>setView(v)}>{t(v==='routes'?'sim.r.viewRoutes':'sim.r.viewBands')}</button>)}</div>
  {view==='routes'?<RoutesChart r={r} inputs={inputs}/>:<><p className="panel-note sim-chart-note">{t('sim.fanNote')}</p><FanChart fan={r.fan}/>
   {r.fanTruncated>0&&<p className="panel-note sim-chart-note">{fill(t('sim.fanWindow'),{days:number(r.fanWindow,0),share:probability(r.fanTruncated/r.paths)})}</p>}</>}
 </div>;
}

const axis={stroke:'var(--muted)',fontSize:12,tickLine:false,axisLine:false};
const lineColor={pass:'var(--profit)',loss:'var(--loss)',timeout:'var(--muted)',unresolved:'var(--muted)'} as const;
function RoutesChart({r,inputs}:{r:FundingResult;inputs:ResultInputs}){
 const {t}=useLanguage(),longest=Math.max(1,...r.sample.map(p=>p.points.length));
 const data=Array.from({length:longest},(_,d)=>{const row:Record<string,number|null>={day:d};r.sample.forEach((p,i)=>{row[`r${i}`]=d<p.points.length?p.points[d]:null;});return row;});
 const passed=r.sample.filter(p=>p.end==='pass').length,lost=r.sample.filter(p=>p.end==='loss').length;
 const lo=-inputs.maxLossPct,hi=inputs.targetPct,pad=Math.max(1,(hi-lo)*0.08);
 return <div className="sim-chart" role="img" aria-label={fill(t('sim.r.routesLabel'),{passed,lost})}><ResponsiveContainer width="100%" height={300}><LineChart data={data} margin={{top:16,right:16,left:0,bottom:18}}>
  <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false}/>
  <XAxis dataKey="day" {...axis} minTickGap={28} tickFormatter={v=>number(Number(v),0)}><Label value={t('sim.r.axisDays')} position="insideBottom" offset={-12} fill="var(--muted)" fontSize={12}/></XAxis>
  <YAxis {...axis} width={52} domain={[lo-pad,hi+pad]} ticks={[lo,0,hi]} tickFormatter={v=>axisPercent(Number(v))}/>
  <ReferenceLine y={0} stroke="var(--border-strong)"/>
  {r.sample.map((p,i)=><Line key={i} dataKey={`r${i}`} stroke={lineColor[p.end]} strokeOpacity={0.55} strokeWidth={1} dot={false} isAnimationActive={false} connectNulls={false}/>)}
  <ReferenceLine y={hi} stroke="var(--primary)" strokeDasharray="5 4"><Label value={t('sim.r.lineTarget')} position="insideTopRight" fill="var(--primary)" fontSize={12}/></ReferenceLine>
  <ReferenceLine y={lo} stroke="var(--loss)" strokeDasharray="5 4"><Label value={t('sim.r.lineLoss')} position="insideBottomRight" fill="var(--loss)" fontSize={12}/></ReferenceLine>
 </LineChart></ResponsiveContainer></div>;
}
export function FanChart({fan}:{fan:FundingResult['fan']}){
 const {t}=useLanguage(),data=fan.map(f=>({day:f.day,outer:[f.p5,f.p95],inner:[f.p25,f.p75],p50:f.p50}));
 return <div className="sim-chart" role="img" aria-label={t('sim.fanNote')}><ResponsiveContainer width="100%" height={280}><ComposedChart data={data} margin={{top:8,right:12,left:0,bottom:0}}>
  <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false}/>
  <XAxis dataKey="day" {...axis} minTickGap={28} tickFormatter={v=>number(Number(v),0)}/><YAxis {...axis} width={48} tickFormatter={v=>axisPercent(Number(v))}/>
  <ReferenceLine y={0} stroke="var(--muted)"/>
  <Tooltip contentStyle={{background:'var(--card)',border:'1px solid var(--border)',borderRadius:8}} labelFormatter={d=>fill(t('sim.day'),{n:number(Number(d),0)})} formatter={(v:unknown)=>Array.isArray(v)?`${percent(v[0] as number)} – ${percent(v[1] as number)}`:percent(Number(v))}/>
  <Area dataKey="outer" stroke="none" fill="var(--primary)" fillOpacity={0.12} isAnimationActive={false} name="5–95 %"/>
  <Area dataKey="inner" stroke="none" fill="var(--primary)" fillOpacity={0.25} isAnimationActive={false} name="25–75 %"/>
  <Line dataKey="p50" stroke="var(--primary)" strokeWidth={2} dot={false} isAnimationActive={false} name="50 %"/>
 </ComposedChart></ResponsiveContainer></div>;
}

/** Block 4 — ¿Cuánto arriesgar por trade? */
function Risk({sweep,cur,busy,onUseRisk,id}:{sweep:RiskSweep|null;cur:string;busy:boolean;onUseRisk:(risk:number)=>void;id:string}){
 const {t}=useLanguage();
 const days=(d:number|null)=>d===null?t('sim.r.never'):fill(t('sim.r.days'),{n:number(Math.round(d),0)});
 return <section className="simr-block" aria-labelledby={id} data-tour="sim-money">
  <BlockTitle id={id} title={t('sim.r.risk')} sub={t('sim.r.riskSub')} tip={t('sim.r.riskTip')}/>
  <div className="simr-card simr-risk">
   {!sweep?<p className="table-status" role="status">{busy?t('sim.r.comparing'):'—'}</p>:(()=>{
    const tags=riskTags(sweep.rows,sweep.current,sweep.best),maxEv=Math.max(1e-9,...sweep.rows.map(x=>Math.abs(x.ev))),sentence=riskSentence(sweep.rows,sweep.best);
    return <>
     <div className="table-scroll"><table className="simr-table"><thead><tr><th>{t('sim.r.col.risk')}</th><th className="numeric">{t('sim.r.col.losses')}</th><th className="numeric">{t('sim.r.col.pass')}</th><th className="numeric">{t('sim.r.col.days')}</th><th className="numeric">{t('sim.r.col.collect')}</th><th className="numeric">{t('sim.r.col.ev')}</th></tr></thead>
      <tbody>{sweep.rows.map(row=>{const tg=tags(row.riskPct);return <tr key={row.riskPct} className={tg.current?'current':tg.best?'best':''}>
       <td><span className="simr-risk-cell">{riskLabel(row.riskPct)}{tg.passive&&<em className="tag neutral">{t('sim.r.tag.passive')}</em>}{tg.current&&<em className="tag primary">{t('sim.r.tag.current')}</em>}{tg.best&&<em className="tag profit">{t('sim.r.tag.best')}</em>}{tg.aggressive&&<em className="tag neutral">{t('sim.r.tag.aggressive')}</em>}</span></td>
       <td className="numeric">{row.lossesToFail===null?'—':number(row.lossesToFail,0)}</td><td className="numeric">{probability(row.pPass)}</td><td className="numeric">{days(row.medianDaysToPass)}</td><td className="numeric">{probability(row.pCollect)}</td>
       <td className="numeric"><span className="simr-ev-cell"><span className="simr-ev-bar" aria-hidden="true"><span className={row.ev>=0?'profit':'loss'} style={{width:`${Math.abs(row.ev)/maxEv*100}%`}}/></span><b className={row.ev>0?'t-profit':row.ev<0?'t-loss':''}>{signedMoneyDigits(row.ev,cur,0)}</b></span></td>
      </tr>;})}</tbody></table></div>
     <div className="simr-risk-foot">
      {sentence&&<p>{fill(t(sentence.variant==='tradeoff'?'sim.r.riskTradeoff':sentence.variant==='same'?'sim.r.riskSame':'sim.r.riskOther'),{
       low:riskLabel(sentence.low.riskPct),lowPass:probability(sentence.low.pPass),lowDays:days(sentence.low.medianDaysToPass),
       best:riskLabel(sentence.top.riskPct),bestPass:probability(sentence.top.pPass),bestDays:days(sentence.top.medianDaysToPass),bestEv:signedMoneyDigits(sentence.top.ev,cur,0)})}</p>}
      {sweep.best!==sweep.current&&<Button type="button" disabled={busy} onClick={()=>onUseRisk(sweep.best)}>{fill(t('sim.r.useRisk'),{risk:riskLabel(sweep.best)})}</Button>}
     </div>
    </>;})()}
  </div>
 </section>;
}

/** Block 5 — Piénsalo como negocio. */
function Business({r,inputs,cur,id,budgetInput}:{r:FundingResult;inputs:ResultInputs;cur:string;id:string;budgetInput:ReactNode}){
 const {t}=useLanguage(),b=business(r.pCollect,inputs.fee,inputs.budget);
 return <section className="simr-block" id="bankroll" aria-labelledby={id}>
  <BlockTitle id={id} title={t('sim.r.business')} sub={t('sim.r.businessSub')} tip={t('sim.r.businessTip')}/>
  <div className="simr-card simr-business">
   <div className="simr-business-left">
    <div className="simr-label">{t('sim.r.nothing')}<Tip label={t('sim.r.nothing')} text={t('sim.r.businessTip')}/></div>
    {budgetInput}
    <p className="simr-text">{b.free?t('sim.r.budgetFree'):fill(t(b.spend===null?'sim.r.budgetNoPay':'sim.r.budgetText'),{budget:moneyDigits(inputs.budget,cur,0),n:number(b.attempts??0,0),p:probability(b.pNever),spend:b.spend===null?'—':moneyDigits(b.spend,cur,0)})}</p>
   </div>
   <div className="simr-cells" role="list" aria-label={t('sim.r.cellsLabel')}>
    {b.cells.map(c=><div key={c.n} role="listitem" className="simr-cell"><span>{fill(t(c.n===1?'sim.r.attempts':'sim.r.attemptsPlural'),{n:c.n,cost:moneyDigits(c.cost,cur,0)})}</span><strong className={`t-${c.tone}`}>{probability(c.pNone)}</strong><span>{t('sim.r.nothingShort')}</span></div>)}
   </div>
  </div>
 </section>;
}

