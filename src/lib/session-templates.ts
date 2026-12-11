/**
 * Trading-session templates: the questions a trader answers before trading
 * (pre-market) and after closing the session (post-market).
 *
 * A template is a list of blocks. A `section` block is a heading that groups
 * the blocks after it. Built-in blocks map to existing session columns so the
 * rest of the app (calendar, feed, live session, statistics) keeps working;
 * every other block stores its answer by block id. Sessions keep a snapshot
 * of the template they used, so editing a template never changes history.
 */
/** `media` = an uploaded image or a link; `markets` = Asia / London / New York (answered in the template, not the session column). */
export type FieldType='short_text'|'long_text'|'number'|'select'|'multi'|'checklist'|'rating'|'datetime'|'time'|'yes_no'|'instruments'|'image'|'link'|'media'|'markets';
export type PreBuiltin='markets'|'state'|'instruments'|'notes'|'scenarios'|'screenshot';
export type PostBuiltin='summary'|'rules_broken'|'bias_review'|'followed_plan'|'execution'|'went_well'|'to_improve'|'lesson';
export type BlockKind='section'|'field'|PreBuiltin|PostBuiltin;
/** Unit of a number block. */
export type NumberUnit='usd'|'pct'|'trades';
/** What a number answer means to the app, set by the trader (never guessed from the title). */
export type SemanticKey='daily_max_loss'|'daily_target'|'max_trades';
/** A checklist item the app can check against the journal. `accountId` ties an account limit to its account. */
export type RuleKey='maxTrades'|'riskPct'|'newsBufferMin'|'stopAfterLosses'|'allowedSetups'|'dailyLossPct'|'maxLossPct';
export interface PlanRule{key:RuleKey;value:number|string[];accountId?:string}
/**
 * `rules` sits beside `options` (same length) on checklist blocks of the plan:
 * an item with a rule is evaluated automatically, any other item is asked at close.
 */
export interface Block{id:string;kind:BlockKind;label:string;help?:string;type?:FieldType;required?:boolean;options?:readonly string[];
 unit?:NumberUnit;semanticKey?:SemanticKey;rules?:readonly (PlanRule|null)[]}
/** `plan` is missing on formats saved before the plan became editable: the default plan is used. */
export interface TemplateBody{name:string;pre:Block[];plan?:Block[]|null;post:Block[]}
export type Stage='pre'|'plan'|'post';

export const FIELD_TYPES:FieldType[]=['short_text','long_text','number','select','multi','checklist','rating','datetime','time','yes_no','instruments','image','link','media','markets'];
export const PRE_BUILTINS:PreBuiltin[]=['markets','state','instruments','notes','scenarios','screenshot'];
export const POST_BUILTINS:PostBuiltin[]=['summary','rules_broken','bias_review','followed_plan','execution','went_well','to_improve','lesson'];
/** Built-ins filled automatically from trades and rules. */
export const AUTO_BLOCKS:BlockKind[]=['summary','rules_broken'];
/** Answers of these built-ins live in session columns, not in the answers map. */
export const COLUMN_BLOCKS:BlockKind[]=['markets','state','instruments','notes','scenarios','screenshot','followed_plan','went_well','to_improve','lesson','execution'];
export const LIMITS={blocks:40,options:12,label:120,help:300,optionLength:60,name:60,
 /** The simplified builder: shorter instructions, 12 checklist items, 2–8 choices. */
 instruction:200,checklistItems:12,choiceMin:2,choiceMax:8};

let counter=0;
export const newBlockId=()=>`b${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2,6)}`;
const b=(kind:BlockKind,label:string,extra:Partial<Block>={}):Block=>({id:'',kind,label,...extra});
const f=(type:FieldType,label:string,extra:Partial<Block>={}):Block=>b('field',label,{type,...extra});
const s=(label:string)=>b('section',label);
/** Stable ids inside a preset so a preset is reproducible. */
const withIds=(prefix:string,blocks:Block[])=>blocks.map((block,i)=>({...block,id:`${prefix}${i}`}));

const POST_STANDARD=(lang:Lang)=>{const L=T[lang];return [
 s(L.marketReview),f('yes_no',L.asExpected),f('yes_no',L.scenarioHit),f('long_text',L.whatChanged),
 s(L.executionReview),b('followed_plan',L.followedPlan,{required:true}),b('rules_broken',L.rulesBroken),f('yes_no',L.impulsive),b('execution',L.rateExecution,{required:true}),
 s(L.performance),b('summary',L.summary),b('bias_review',L.biasReview),
 s(L.psychReview),f('multi',L.emotion,{options:L.emotions}),f('rating',L.discipline),f('long_text',L.psychMistakes),
 s(L.lessons),b('went_well',L.wentWell),b('to_improve',L.toImprove),b('lesson',L.lesson),
];};

type Lang='en'|'es';
export const TEMPLATE_TEXTS={
 en:{markets:'Which session will you trade?',state:'How are you arriving today?',instruments:'Instruments you’ll watch and your bias',notes:'Premarket notes',scenarios:'Scenarios',screenshot:'Chart screenshot',
  marketOverview:'Market overview',bias:'Trading bias',keyLevels:'Key levels',plan:'Trading plan',risk:'Risk management',personal:'Personal notes',calendar:'Economic calendar',
  htf:'Higher timeframe analysis',structure:'Market structure',sr:'Support and resistance',liquidity:'Where is the liquidity?',entries:'Entry scenarios',invalidation:'Invalidation levels',
  emotional:'Emotional state',confidence:'Confidence',discipline:'Discipline',goals:'Daily goals',rules:'Trading rules',conditions:'Market conditions',maxRisk:'Max risk today (%)',maxTrades:'Max trades today',
  newsToAvoid:'News to avoid today',sleep:'How did you sleep?',whatStopsMe:'What would keep you from trading today?',whatMustHappen:'What has to happen for you to enter?',checklist:['Plan written','News checked','Risk set'],
  marketReview:'Market review',asExpected:'Did the market behave as you expected?',scenarioHit:'Did your main scenario play out?',whatChanged:'What changed during the session?',
  executionReview:'Execution review',followedPlan:'Did you follow your plan?',rulesBroken:'Rules broken',impulsive:'Any impulsive trades?',rateExecution:'Rate your execution',
  performance:'Performance',summary:'Session summary',biasReview:'Was your bias right?',psychReview:'Psychological review',emotion:'Dominant emotion',emotions:['Calm','Confidence','Anxiety','Fear','Euphoria','Frustration'],
  psychMistakes:'Psychological mistakes',lessons:'Lessons learned',wentWell:'What did you do well?',toImprove:'What will you improve?',lesson:'Lesson for tomorrow',revenge:'Did you trade for revenge?',
  respectedStop:'Did you respect your stop?',weekReview:'How was the week?',
  notTradeToday:'What would make you not trade today?',htfBias:'Higher-timeframe bias (H4 / D1)',scenarioPlayed:'Did your scenario play out?',revengeTrade:'Did you revenge trade?',
  planToday:'My plan for today',dayRules:'Today’s rules',dayRulesHelp:'Checked automatically when you close the session.',intentionToday:'Today’s intention',intentionHelp:'One sentence. E.g.: execute my plan, don’t chase the result.',
  dailyTarget:'Daily target ($)',invalidates:'What invalidates your idea?',cutoff:'Trading cutoff time',expectedScenario:'What scenario do you expect today?'},
 es:{markets:'¿Qué sesión vas a operar?',state:'¿Cómo llegas hoy?',instruments:'Instrumentos que vas a vigilar y tu bias',notes:'Notas del premarket',scenarios:'Escenarios',screenshot:'Captura del gráfico',
  marketOverview:'Panorama del mercado',bias:'Bias del día',keyLevels:'Niveles clave',plan:'Plan de trading',risk:'Gestión del riesgo',personal:'Notas personales',calendar:'Agenda económica',
  htf:'Análisis de temporalidad mayor',structure:'Estructura del mercado',sr:'Soportes y resistencias',liquidity:'¿Dónde está la liquidez?',entries:'Escenarios de entrada',invalidation:'Niveles de invalidación',
  emotional:'Estado emocional',confidence:'Confianza',discipline:'Disciplina',goals:'Objetivos del día',rules:'Reglas de trading',conditions:'Condiciones del mercado',maxRisk:'Riesgo máximo hoy (%)',maxTrades:'Máximo de trades hoy',
  newsToAvoid:'Noticias que debes evitar',sleep:'¿Cómo dormiste?',whatStopsMe:'¿Qué te haría no operar hoy?',whatMustHappen:'¿Qué tiene que pasar para que entres?',checklist:['Plan escrito','Noticias revisadas','Riesgo definido'],
  marketReview:'Revisión del mercado',asExpected:'¿El mercado se comportó como esperabas?',scenarioHit:'¿Se cumplió tu escenario principal?',whatChanged:'¿Qué cambió durante la sesión?',
  executionReview:'Revisión de la ejecución',followedPlan:'¿Seguiste tu plan?',rulesBroken:'Reglas rotas',impulsive:'¿Hubo operaciones impulsivas?',rateExecution:'Califica tu ejecución',
  performance:'Rendimiento',summary:'Resumen de la sesión',biasReview:'¿Acertó tu bias?',psychReview:'Revisión psicológica',emotion:'Emoción dominante',emotions:['Calma','Confianza','Ansiedad','Miedo','Euforia','Frustración'],
  psychMistakes:'Errores psicológicos',lessons:'Lecciones aprendidas',wentWell:'¿Qué hiciste bien?',toImprove:'¿Qué vas a mejorar?',lesson:'Lección para mañana',revenge:'¿Operaste por revancha?',
  respectedStop:'¿Respetaste tu stop?',weekReview:'¿Cómo fue la semana?',
  notTradeToday:'¿Qué haría que no operes hoy?',htfBias:'Bias de temporalidad mayor (H4 / D1)',scenarioPlayed:'¿Se dio tu escenario?',revengeTrade:'¿Hiciste trading de revancha?',
  planToday:'Mi plan de hoy',dayRules:'Reglas del día',dayRulesHelp:'Se revisan solas al cerrar la sesión.',intentionToday:'Intención de hoy',intentionHelp:'Una frase. Ej.: ejecutar mi plan, no perseguir el resultado.',
  dailyTarget:'Objetivo del día ($)',invalidates:'¿Qué invalida tu idea?',cutoff:'Hora límite para operar',expectedScenario:'¿Qué escenario esperas hoy?'},
} as const;
const T=TEMPLATE_TEXTS;

export type PresetKey='standard'|'technical'|'psychology'|'minimal'|'smart_money'|'scalping'|'swing';
export const PRESET_KEYS:PresetKey[]=['standard','technical','psychology','minimal','smart_money','scalping','swing'];

export const PRESET_NAMES:Record<PresetKey,[string,string]>={standard:['Standard trading session','Sesión estándar'],technical:['Technical analysis','Análisis técnico'],psychology:['Psychological preparation','Preparación psicológica'],
 minimal:['Minimal journal','Diario mínimo'],smart_money:['Intraday · Smart Money','Intradía · Smart Money'],scalping:['Quick scalping','Scalping rápido'],swing:['Weekly swing','Swing semanal']};
/** Other system words used inside generated templates, as [English, Spanish]. */
export const EXTRA_TEXTS:[string,string][]=[['Bullish','Alcista'],['Bearish','Bajista'],['Range','Rango'],['Closing screenshot','Captura del cierre'],['Intraday','Intradía'],['Indicators','Indicadores'],['News','Noticias'],['Patience','Paciencia'],['Emotions','Emociones']];

/** Ready-made templates, in the user's language. Starting points, fully editable. */
export function preset(key:PresetKey,lang:Lang):TemplateBody{
 const L=T[lang],post=POST_STANDARD(lang);
 const core=[b('markets',L.markets),b('state',L.state,{required:true}),b('instruments',L.instruments,{required:true})];
 const pre:Record<PresetKey,Block[]>={
  standard:[...core,s(L.marketOverview),b('notes',L.notes),f('long_text',L.keyLevels),s(L.plan),b('scenarios',L.scenarios),s(L.risk),f('number',L.maxRisk),f('number',L.maxTrades),s(L.personal),f('long_text',L.personal),b('screenshot',L.screenshot)],
  technical:[...core,s(L.htf),f('long_text',L.htf),f('long_text',L.structure),s(L.sr),f('long_text',L.sr),f('long_text',L.liquidity),s(L.entries),b('scenarios',L.entries),f('long_text',L.invalidation),b('screenshot',L.screenshot)],
  psychology:[b('state',L.state,{required:true}),f('rating',L.sleep),s(L.emotional),f('rating',L.confidence),f('rating',L.discipline),f('long_text',L.whatStopsMe),s(L.goals),f('long_text',L.goals),f('checklist',L.rules,{options:L.checklist}),b('instruments',L.instruments),s(L.personal),b('notes',L.notes)],
  minimal:[b('instruments',L.instruments,{required:true}),f('short_text',L.conditions),f('long_text',L.keyLevels),b('scenarios',L.plan),b('notes',L.notes)],
  smart_money:[...core,f('select',L.htf+' (H4 / D1)',{options:lang==='es'?['Alcista','Bajista','Rango']:['Bullish','Bearish','Range']}),f('long_text',L.liquidity),f('long_text',L.whatMustHappen),f('short_text',L.newsToAvoid),b('notes',L.notes),b('screenshot',L.screenshot)],
  scalping:[b('instruments',L.instruments,{required:true}),b('state',L.state,{required:true}),f('number',L.maxTrades),f('short_text',L.newsToAvoid)],
  swing:[b('instruments',L.instruments,{required:true}),s(L.htf),f('long_text',L.htf),f('long_text',L.keyLevels),b('scenarios',L.scenarios),s(L.calendar),f('long_text',L.calendar),s(L.risk),f('number',L.maxRisk),f('long_text',L.goals),b('screenshot',L.screenshot)],
 };
 const postFor:Record<PresetKey,Block[]>={
  standard:post,technical:post,
  psychology:[b('summary',L.summary),b('followed_plan',L.followedPlan,{required:true}),f('multi',L.emotion,{options:L.emotions}),f('yes_no',L.revenge),f('rating',L.discipline),f('long_text',L.psychMistakes),b('went_well',L.wentWell),b('lesson',L.lesson)],
  minimal:[b('summary',L.summary),b('followed_plan',L.followedPlan,{required:true}),b('went_well',L.wentWell),b('to_improve',L.toImprove),b('lesson',L.lesson)],
  smart_money:[b('summary',L.summary),b('rules_broken',L.rulesBroken),b('bias_review',L.biasReview),b('followed_plan',L.followedPlan,{required:true}),b('execution',L.rateExecution,{required:true}),f('yes_no',L.scenarioHit),b('to_improve',L.toImprove),b('lesson',L.lesson)],
  scalping:[b('summary',L.summary),b('followed_plan',L.followedPlan,{required:true}),f('yes_no',L.respectedStop),b('lesson',L.lesson)],
  swing:[b('summary',L.summary),f('long_text',L.weekReview),b('bias_review',L.biasReview),b('followed_plan',L.followedPlan,{required:true}),b('went_well',L.wentWell),b('to_improve',L.toImprove),b('lesson',L.lesson)],
 };
 return {name:PRESET_NAMES[key][lang==='es'?1:0],pre:withIds(`${key}-pre-`,pre[key]),post:withIds(`${key}-post-`,postFor[key])};
}

/** The 3-question builder: trading style, analysis and focus → a tailored preset. */
export function suggestTemplate(style:'scalping'|'intraday'|'swing',analysis:'price_action'|'smart_money'|'indicators'|'news',focus:'discipline'|'patience'|'risk'|'emotions',lang:Lang):TemplateBody{
 const L=T[lang];
 const base:PresetKey=style==='scalping'?'scalping':style==='swing'?'swing':analysis==='smart_money'?'smart_money':analysis==='price_action'?'technical':'standard';
 const body=preset(base,lang);
 const extraPre:Block[]=[];
 if(analysis==='news'&&!body.pre.some(x=>x.label===L.newsToAvoid))extraPre.push(f('short_text',L.newsToAvoid));
 if(focus==='discipline')extraPre.push(f('checklist',L.rules,{options:L.checklist}));
 if(focus==='patience')extraPre.push(f('long_text',L.whatMustHappen));
 if(focus==='risk')extraPre.push(f('number',L.maxRisk));
 if(focus==='emotions')extraPre.push(f('rating',L.confidence));
 const extraPost:Block[]=focus==='emotions'?[f('multi',L.emotion,{options:L.emotions})]:focus==='risk'?[f('yes_no',L.respectedStop)]:focus==='patience'?[f('yes_no',L.impulsive)]:[];
 const name=`${style==='scalping'?'Scalping':style==='swing'?'Swing':lang==='es'?'Intradía':'Intraday'} · ${{price_action:'Price action',smart_money:'Smart Money',indicators:lang==='es'?'Indicadores':'Indicators',news:lang==='es'?'Noticias':'News'}[analysis]} · ${{discipline:L.discipline,patience:lang==='es'?'Paciencia':'Patience',risk:L.risk,emotions:lang==='es'?'Emociones':'Emotions'}[focus]}`;
 const ids=(list:Block[],prefix:string)=>list.map((x,i)=>({...x,id:x.id||`${prefix}${i}`}));
 return {name:name.slice(0,LIMITS.name),pre:ids([...body.pre,...extraPre],'q-pre-'),post:ids([...body.post.slice(0,-1),...extraPost,...body.post.slice(-1)],'q-post-')};
}

/** Labels of built-ins (used for the editor palette and legacy sessions). */
export const builtinLabel=(kind:BlockKind,lang:Lang)=>{const L=T[lang];return ({markets:L.markets,state:L.state,instruments:L.instruments,notes:L.notes,scenarios:L.scenarios,screenshot:L.screenshot,
 summary:L.summary,rules_broken:L.rulesBroken,bias_review:L.biasReview,followed_plan:L.followedPlan,execution:L.rateExecution,went_well:L.wentWell,to_improve:L.toImprove,lesson:L.lesson} as Record<string,string>)[kind]??'';};

/** Post-market blocks with the automatic ones first: trades and result, then broken rules (added when the format lacks them; display only). */
export function withAutoTop(post:Block[],lang:Lang):Block[]{
 const top=(['summary','rules_broken'] as const).filter(k=>!post.some(x=>x.kind===k)).map(k=>({id:`auto-${k}`,kind:k,label:builtinLabel(k,lang)}) as Block);
 return [...top,...post];
}

/** Template used to display sessions saved before templates existed. */
export function legacyTemplate(lang:Lang):TemplateBody{
 const L=T[lang];
 return {name:lang==='es'?'Formato original':'Original format',pre:withIds('legacy-pre-',[b('markets',L.markets),b('state',L.state),b('instruments',L.instruments),b('scenarios',L.scenarios),b('notes',L.notes),b('screenshot',L.screenshot)]),
  post:withIds('legacy-post-',[b('summary',L.summary),b('followed_plan',L.followedPlan),b('went_well',L.wentWell),b('to_improve',L.toImprove),b('lesson',L.lesson)])};
}

/** Five suggested questions per part, added with one click in the builder. */
export function suggestions(stage:Stage,lang:Lang):Block[]{
 const L=T[lang];
 if(stage==='plan')return [f('number',L.maxTrades,{unit:'trades',semanticKey:'max_trades'}),f('number',L.dailyTarget,{unit:'usd',semanticKey:'daily_target'}),f('long_text',L.invalidates),f('time',L.cutoff),f('long_text',L.expectedScenario)];
 return stage==='pre'?[f('long_text',L.whatMustHappen),f('long_text',L.notTradeToday),f('short_text',L.htfBias),f('rating',L.sleep),f('short_text',L.newsToAvoid)]
  :[f('yes_no',L.scenarioPlayed),f('yes_no',L.revengeTrade),f('yes_no',L.respectedStop),b('went_well',L.wentWell),b('to_improve',L.toImprove)];
}

export type InstrumentAnswer={instrumentId:string;symbol:string;bias:string|null;levels:string;note?:string;imagePath?:string|null};
/** One item of today's plan checklist: ticked items are today's rules. */
export type PlanItem={text:string;rule:PlanRule|null;on:boolean};
export type AnswerValue=string|number|boolean|string[]|InstrumentAnswer[]|PlanItem[]|Record<string,string>|null;
export type Answers=Record<string,AnswerValue>;

/** Required blocks still unanswered (auto blocks never block). */
export function missingRequired(blocks:Block[],answers:Answers,columns:Record<string,unknown>):Block[]{
 const empty=(v:unknown)=>v===null||v===undefined||v===''||(Array.isArray(v)&&(v.length===0||(typeof v[0]==='object'&&v[0]!==null&&'on' in v[0]&&!v.some(i=>(i as {on?:boolean}).on))))||(typeof v==='object'&&!Array.isArray(v)&&v!==null&&Object.keys(v).length===0);
 return blocks.filter(x=>x.required&&x.kind!=='section'&&!AUTO_BLOCKS.includes(x.kind)).filter(x=>{
  // Instruments count only once at least one of them has a bias.
  if(x.kind==='instruments'||x.type==='instruments'){const list=(x.kind==='instruments'?columns.instruments:answers[x.id]) as {bias?:string|null}[]|undefined;return !Array.isArray(list)||!list.some(i=>i.bias);}
  if(x.kind==='state'){const st=columns.state as {rest?:number|null;focus?:number|null;emotional?:number|null}|undefined;return !st||[st.rest,st.focus,st.emotional].some(v=>v===null||v===undefined);}
  return empty(COLUMN_BLOCKS.includes(x.kind)?columns[x.kind]:answers[x.id]);
 });
}
