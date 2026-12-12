/**
 * Where each column of an imported file goes, and how values are read.
 * Matching uses source presets, then English and Spanish header synonyms,
 * then the values themselves (a "1:3" column is a planned R:R, never a result).
 */
export const TARGETS=['openTime','openClock','closeTime','instrument','direction','entry','exit','stop','target','size','netPnl','grossPnl','commission','swap','rResult','plannedRR','setup','tags','emotions','notes','screenshots','account','session','outcome'] as const;
export type Target=typeof TARGETS[number];
export type MappingValue=Target|'ignore';
/** header -> target */
export type Mapping=Record<string,MappingValue>;
export const REQUIRED:Target[]=['openTime','instrument','direction'];
/** Columns that only one header may feed. */
const SINGLE:Target[]=TARGETS.filter(t=>!['tags','notes','screenshots'].includes(t));

import {readDirection,readOutcome} from './normalize';

export const fold=(s:string)=>s.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9%$:]+/g,' ').trim();

/** Header synonyms (folded). Exact matches first, then "contains" matches. */
const SYNONYMS:Record<Target,string[]>={
 openTime:['date','date and time','fecha','open date','open time','opened','opened at','entry date','entry time','fecha apertura','fecha de apertura','apertura','fecha entrada','open','datetime','date time','fecha y hora','time opened','trade date','dia'],
 openClock:['time','hora','hora entrada','hora de entrada','entry hour'],
 closeTime:['close date','close time','closed','closed at','exit date','exit time','fecha cierre','fecha de cierre','cierre','hora cierre','time closed'],
 instrument:['symbol','pair','par','activo','instrument','instrumento','ticker','asset','market','mercado','simbolo','divisa','underlying'],
 direction:['direction','direccion','side','lado','type','tipo','long short','long/short','buy sell','buy/sell','compra venta','compra/venta','position','posicion','action','accion','l s','operacion','tipo de operacion','tipo operacion','orden','order type','trade type','sentido'],
 entry:['entry','entrada','entry price','precio entrada','precio de entrada','open price','avg entry','average entry','price open','buy price','fill price'],
 exit:['exit','salida','exit price','precio salida','precio de salida','close price','avg exit','average exit','price close','sell price'],
 stop:['sl','stop inicial','stop','stop loss','stoploss','initial stop','initial stop loss','sl price','stop price'],
 target:['tp','take profit','takeprofit','target','objetivo','tp price','target price'],
 size:['lots','tamano lotes','size lots','lotes','lot','lote','size','tamano','volume','volumen','qty','quantity','cantidad','contracts','contratos','shares','position size','units'],
 netPnl:['p&l','p l neto $','net p l $','p l neto','net p l','pnl','p l','net p&l','net pnl','net p l','net','neto','profit','beneficio','ganancia','resultado','result $','result','resultado $','profit $','net profit','realized p&l','gain','return $','$'],
 grossPnl:['gross','gross p&l','gross pnl','gross p l','bruto','resultado bruto','gross profit'],
 commission:['commission','commissions','comision','comisiones','fees','fee','comm'],
 swap:['swap','swaps','rollover','financing'],
 rResult:['r','r multiple','r-multiple','r result','realized r','resultado r','result r','r realizado','net r'],
 plannedRR:['rr','r:r','r r','risk reward','risk:reward','riesgo beneficio','ratio','planned rr','planned r:r','rrr'],
 setup:['setup','strategy','estrategia','playbook','pattern','patron','model','modelo'],
 tags:['tags','tag','etiquetas','etiqueta','labels','mistakes','errores','errors'],
 emotions:['emotion','emotions','emocion','emociones','mood','feeling','feelings','mindset','psychology','psicologia','sentimiento'],
 notes:['notes','note','notas','nota','comment','comments','comentario','comentarios','description','descripcion','journal','review','analysis','analisis','page content','contenido'],
 screenshots:['screenshot','capturas links','screenshots links','screenshots','captura','capturas','image','images','imagen','imagenes','chart','grafico','files & media','files media','link','url','tradingview'],
 account:['account','cuenta','account name','account number','numero de cuenta','broker account'],
 session:['session','sesion','trading session','market session'],
 outcome:['outcome','win/loss','win loss','w/l','w l','won/lost','won lost','win or loss','ganada/perdida','ganada perdida','ganadora perdedora','ganado perdido','gano perdio','gano o perdio','ganada o perdida','resultado del trade','trade outcome','trade result type','g/p','g p','win/lose','win lose','won or lost','ganadora o perdedora'],
};

/** Header signature: the same set of columns gets the same remembered mapping. */
export function headerKey(headers:string[]){return headers.map(fold).join('|');}

export type ColumnStatus='matched'|'check'|'ignored';
export interface ColumnMatch{header:string;target:MappingValue;status:ColumnStatus;reason?:'planned_rr'|'ambiguous_result'|'not_numeric'|'not_dates'|'from_pdf'}

const ratio=(values:string[],test:(v:string)=>boolean)=>{const filled=values.filter(v=>v.trim());return filled.length?filled.filter(test).length/filled.length:0;};
const looksRR=(v:string)=>/^\s*1\s*[:/]\s*\d+(\.\d+)?\s*$/.test(v);

/** Suggested mapping for a table: saved mapping first, then synonyms, then value checks. */
export function suggestMapping(headers:string[],rows:string[][],saved?:Mapping|null,preset?:Partial<Record<string,MappingValue>>):ColumnMatch[]{
 const used=new Set<Target>();
 const sample=(i:number)=>rows.slice(0,200).map(r=>r[i]??'');
 const claim=(t:MappingValue)=>{if(t==='ignore')return true;if(SINGLE.includes(t)&&used.has(t))return false;used.add(t);return true;};
 const out:ColumnMatch[]=headers.map(header=>({header,target:'ignore',status:'ignored'}));
 // 1. Remembered and preset matches.
 headers.forEach((h,i)=>{const t=saved?.[h]??preset?.[h]??preset?.[fold(h)];if(t&&claim(t))out[i]={header:h,target:t,status:t==='ignore'?'ignored':'matched'};});
 // 2. Exact synonyms, then partial ones.
 for(const exact of [true,false])headers.forEach((h,i)=>{
  if(out[i].target!=='ignore'||saved?.[h]||preset?.[h]||preset?.[fold(h)])return;
  const f=fold(h);
  for(const t of TARGETS){
   const hit=SYNONYMS[t].some(s=>exact?f===s:s.length>2&&(f.startsWith(`${s} `)||f.endsWith(` ${s}`)||f.includes(` ${s} `)));
   if(hit&&claim(t)){out[i]={header:h,target:t,status:'matched'};break;}
  }
 });
 // 3. Value checks.
 // A times-only column that took the open slot, with an unmatched column of dates: swap them.
 const openIdx=out.findIndex(o=>o.target==='openTime');
 if(openIdx>=0&&ratio(sample(openIdx),v=>parseClock(v)!==null)>.8){
  const dateIdx=out.findIndex((o,k)=>k!==openIdx&&o.target==='ignore'&&ratio(sample(k),v=>parseDateTime(v,'auto')!==null)>.8);
  if(dateIdx>=0){out[dateIdx]={header:out[dateIdx].header,target:'openTime',status:'matched'};out[openIdx]={header:out[openIdx].header,target:'openClock',status:'matched'};used.add('openClock');}
 }
 out.forEach((m,i)=>{
  const values=sample(i);
  if(['netPnl','rResult','grossPnl'].includes(m.target)&&ratio(values,looksRR)>.5){
   used.delete(m.target as Target);
   out[i]=used.has('plannedRR')?{header:m.header,target:'ignore',status:'check',reason:'planned_rr'}:{header:m.header,target:'plannedRR',status:'check',reason:'planned_rr'};used.add('plannedRR');
  // A guessed planned R:R is always shown for a check: it must never be read as the result.
  }else if(m.target==='plannedRR'&&m.status==='matched'&&!saved?.[m.header]&&!preset?.[m.header]){out[i]={...m,status:'check',reason:'planned_rr'};}
  else if(['netPnl','grossPnl','entry','exit','stop','target','size','commission','swap','rResult'].includes(m.target)&&ratio(values,v=>parseNumber(v)!==null)<.6){out[i]={...m,status:'check',reason:'not_numeric'};}
  // A column of times only ("09:31") next to a date column is the open time of day.
  else if((m.target==='openTime'||m.target==='ignore'&&/time|hora/.test(fold(m.header)))&&ratio(values,v=>parseClock(v)!==null)>.8&&!used.has('openClock')&&out.some((o,k)=>k!==i&&o.target==='openTime')){
   if(m.target!=='ignore')used.delete('openTime');
   out[i]={header:m.header,target:'openClock',status:'matched'};used.add('openClock');
  }
  else if(m.target==='openTime'&&ratio(values,v=>parseDateTime(v,'auto')!==null)<.6){out[i]={...m,status:'check',reason:'not_dates'};}
 });
 // Columns whose header isn't recognised (or a "Resultado" column of Won/Lost words): read their values.
 out.forEach((m,i)=>{
  if(m.target!=='ignore'&&m.target!=='netPnl')return;
  if(saved?.[m.header]||preset?.[m.header]||preset?.[fold(m.header)])return;
  const values=sample(i);if(!values.some(v=>v.trim()))return;
  const numeric=ratio(values,v=>parseNumber(v)!==null);
  if(!used.has('outcome')&&numeric<.2&&ratio(values,v=>readOutcome(v).status==='ok')>=.8){
   if(m.target==='netPnl')used.delete('netPnl');
   out[i]={header:m.header,target:'outcome',status:'matched'};used.add('outcome');return;
  }
  if(m.target==='ignore'&&!used.has('direction')&&numeric<.2&&ratio(values,v=>readDirection(v).status==='ok')>=.8){out[i]={header:m.header,target:'direction',status:'matched'};used.add('direction');}
 });
 return out;
}

/** Numbers as people write them: $1,284.50 · (50.00) · −50 · 1.234,56 · 12% · +1.4R */
export function parseNumber(raw:string|undefined|null):number|null{
 if(raw===undefined||raw===null)return null;
 let s=String(raw).trim().replace(/−/g,'-').replace(/\s/g,'');
 if(!s||s==='-'||s==='—')return null;
 let negative=false;
 if(/^\(.*\)$/.test(s)){negative=true;s=s.slice(1,-1);}
 s=s.replace(/^[A-Z]{3}(?=[-+\d.,])/i,'').replace(/[$€£¥%R]|USD|EUR|MXN/gi,'');
 if(s.startsWith('-')){negative=!negative;s=s.slice(1);}else if(s.startsWith('+'))s=s.slice(1);
 if(!/^[\d.,]+$/.test(s))return null;
 const lastDot=s.lastIndexOf('.'),lastComma=s.lastIndexOf(',');
 if(lastDot>=0&&lastComma>=0)s=lastComma>lastDot?s.replace(/\./g,'').replace(',','.'):s.replace(/,/g,'');
 else if(lastComma>=0)s=/,\d{1,2}$/.test(s)&&(s.match(/,/g)||[]).length===1?s.replace(',','.'):s.replace(/,/g,'');
 else if((s.match(/\./g)||[]).length>1)s=s.replace(/\./g,'');
 const n=Number(s);
 return Number.isFinite(n)?(negative?-n:n):null;
}

export function parseDirection(raw:string):'long'|'short'|null{
 const f=fold(raw);
 if(/^(long|buy|compra|comprar|b|l|bull|largo|buy limit|buy stop)$/.test(f))return 'long';
 if(/^(short|sell|venta|vender|s|bear|corto|sell limit|sell stop)$/.test(f))return 'short';
 return null;
}

export type DateOrder='auto'|'mdy'|'dmy';
export interface WallTime{date:string;time:string|null;offsetMinutes:number|null}
const MONTHS:Record<string,number>={jan:1,ene:1,feb:2,mar:3,apr:4,abr:4,may:5,jun:6,jul:7,aug:8,ago:8,sep:9,set:9,oct:10,nov:11,dec:12,dic:12};
const pad=(n:number)=>String(n).padStart(2,'0');
const validDate=(y:number,m:number,d:number)=>m>=1&&m<=12&&d>=1&&d<=new Date(Date.UTC(y,m,0)).getUTCDate()&&y>=1990&&y<=2100;

/** A date (and time) as written in the file, without converting time zones. */
export function parseDateTime(raw:string,order:DateOrder):WallTime|null{
 // Notion date ranges ("start → end"): the start.
 const s=raw.split('→')[0].trim();if(!s)return null;
 let date:string|null=null,rest='';
 let m=/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s,]+(.*))?$/.exec(s);
 if(m){const [y,mo,d]=[+m[1],+m[2],+m[3]];if(validDate(y,mo,d)){date=`${y}-${pad(mo)}-${pad(d)}`;rest=m[4]??'';}}
 if(!date&&(m=/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:[T\s,]+(.*))?$/.exec(s))){
  let [a,b,y]=[+m[1],+m[2],+m[3]];if(y<100)y+=2000;
  const dmy=order==='dmy'||(order==='auto'&&a>12);
  const [mo,d]=dmy?[b,a]:[a,b];
  if(validDate(y,mo,d)){date=`${y}-${pad(mo)}-${pad(d)}`;rest=m[4]??'';}
 }
 if(!date&&(m=/^(?:[a-z]+,?\s+)?([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})(?:[T\s,]+(.*))?$/i.exec(s))){
  const mo=MONTHS[m[1].toLowerCase()],d=+m[2],y=+m[3];if(mo&&validDate(y,mo,d)){date=`${y}-${pad(mo)}-${pad(d)}`;rest=m[4]??'';}
 }
 if(!date&&(m=/^(\d{1,2})\s+(?:de\s+)?([a-z]{3})[a-z]*\.?\s+(?:de\s+)?(\d{4})(?:[T\s,]+(.*))?$/i.exec(s))){
  const mo=MONTHS[m[2].toLowerCase()],d=+m[1],y=+m[3];if(mo&&validDate(y,mo,d)){date=`${y}-${pad(mo)}-${pad(d)}`;rest=m[4]??'';}
 }
 // Spreadsheet serial day numbers (1900 system).
 if(!date&&/^\d{5}(\.\d+)?$/.test(s)){const n=Number(s);if(n>32874&&n<73051){const ms=Math.round((n-25569)*86400000),d=new Date(ms);date=d.toISOString().slice(0,10);const secs=Math.round((n%1)*86400);rest=secs?`${pad(Math.floor(secs/3600))}:${pad(Math.floor(secs/60)%60)}:${pad(secs%60)}`:'';}}
 if(!date)return null;
 const clock=parseClock(rest);
 return {date,time:clock?.time??null,offsetMinutes:clock?.offset??null};
}

/** "9:31", "09:31:07", "9:31 PM", "21:31:00.000Z", "09:31+02:00" */
export function parseClock(raw:string):{time:string;offset:number|null}|null{
 const m=/^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(am|pm|a\.m\.|p\.m\.)?\s*(z|utc|gmt|[+-]\d{2}:?\d{2})?$/i.exec(raw.trim());
 if(!m)return null;
 let h=+m[1];const min=+m[2],sec=+(m[3]??0),ap=m[4]?.toLowerCase().replace(/\./g,'');
 if(ap==='pm'&&h<12)h+=12;if(ap==='am'&&h===12)h=0;
 if(h>23||min>59||sec>59)return null;
 let offset:number|null=null;
 if(m[5]){const z=m[5].toLowerCase();if(z==='z'||z==='utc'||z==='gmt')offset=0;else{const o=/([+-])(\d{2}):?(\d{2})/.exec(z)!;offset=(o[1]==='-'?-1:1)*(+o[2]*60+ +o[3]);}}
 return {time:`${pad(h)}:${pad(min)}:${pad(sec)}`,offset};
}

/** Which day/month order a column uses: the first value that can only be read one way decides. */
export function detectDateOrder(values:string[]):{order:'mdy'|'dmy';certain:boolean}{
 for(const v of values){const m=/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/.exec(v.trim());if(!m)continue;if(+m[1]>12)return {order:'dmy',certain:true};if(+m[2]>12)return {order:'mdy',certain:true};}
 return {order:'mdy',certain:!values.some(v=>/^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}/.test(v.trim()))};
}

/** Minutes a time zone is ahead of UTC at a given instant. */
export function zoneOffset(timeZone:string,utcMs:number){
 const parts=new Intl.DateTimeFormat('en-US',{timeZone,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'}).formatToParts(new Date(utcMs));
 const g=(t:string)=>Number(parts.find(p=>p.type===t)?.value);
 return Math.round((Date.UTC(g('year'),g('month')-1,g('day'),g('hour')%24,g('minute'),g('second'))-utcMs)/60000);
}
/** A wall time in the file's zone (or with its own offset) as a wall time in the trader's zone. */
export function convertWallTime(w:WallTime,fromZone:string,toZone:string):{date:string;time:string|null}{
 if(!w.time||(w.offsetMinutes===null&&fromZone===toZone))return {date:w.date,time:w.time};
 const [y,mo,d]=w.date.split('-').map(Number),[h,mi,s]=w.time.split(':').map(Number),naive=Date.UTC(y,mo-1,d,h,mi,s);
 const utc=w.offsetMinutes!==null?naive-w.offsetMinutes*60000:naive-zoneOffset(fromZone,naive-zoneOffset(fromZone,naive)*60000)*60000;
 const local=new Date(utc+zoneOffset(toZone,utc)*60000).toISOString();
 return {date:local.slice(0,10),time:local.slice(11,19)};
}
