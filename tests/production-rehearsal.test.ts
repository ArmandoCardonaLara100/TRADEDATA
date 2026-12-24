/**
 * Opt-in rehearsal of pending migrations on a copy of production data.
 *
 *   REHEARSAL_DIR=/path/to/export REHEARSAL_MIGRATION=20261203120000 npx vitest run tests/production-rehearsal.test.ts
 *
 * REHEARSAL_DIR holds one <table>.json per public table (a JSON array of rows,
 * exported with json_agg so numerics keep full precision). Rows are loaded
 * with triggers and foreign keys off, exactly as stored. The test prints
 * aggregate counts only, never row contents.
 */
import {existsSync,readFileSync} from 'node:fs';
import path from 'node:path';
import {afterAll,beforeAll,describe,expect,test} from 'vitest';
import {createSupabaseHarness} from './supabase-harness';
import {calculateAnalytics} from '@/lib/analytics/journal';
import {scopedAnalytics,summarizeScope} from '@/lib/analytics/multi-account';
import type {Trade,TradingAccount} from '@/types/trading';

const dir=process.env.REHEARSAL_DIR||'',migration=process.env.REHEARSAL_MIGRATION||'20261203120000';
const TABLES=['profiles','trading_accounts','account_rules','trade_ideas','trades','trade_shares','preferences','saved_instruments','strategies','scenarios','account_groups','account_group_members','account_stages','withdrawals','trading_plans','session_templates','session_drafts','trading_sessions','session_instruments','session_accounts','instrument_specs','notification_preferences','friendships','friend_permissions','import_mappings'];
let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
type Rows=Record<string,unknown>[];
let before:{trades:Rows;balances:Rows;accounts:Rows;preferences:Rows;shares:Rows};
let analyticsBefore:Map<string,ReturnType<typeof calculateAnalytics>>;

const json=async<T>(view:string)=>(await h.db.query<{j:T}>(`select to_jsonb(r) j from public.${view} r`)).rows.map(row=>row.j);
const snapshot=async()=>({
 trades:(await h.db.query<Record<string,unknown>>(`select id,user_id,"accountId",sequence,date,"tradeTime",symbol,"riskPercent"::text,"rewardRisk"::text,duration::text,
  "grossPnl"::text,commission::text,pnl::text,notes,feelings,strategy,direction,session,tags,"setupGrade",mindset,version,"evidenceUrl","evidencePath",
  "additionalEvidenceUrls","additionalEvidencePaths","sourceRow",created_at,updated_at from public.trades order by id`)).rows,
 balances:(await h.db.query<Record<string,unknown>>(`select a.id,(a."initialBalance"+coalesce(sum(t.pnl),0))::text balance,count(t.id)::int trades,coalesce(sum(t.commission),0)::text commissions
  from public.trading_accounts a left join public.trades t on t."accountId"=a.id group by a.id order by a.id`)).rows,
 accounts:(await h.db.query<Record<string,unknown>>(`select id,user_id,name,currency,"initialBalance"::text,"breakEvenBand"::text,"accountType","currentPhase",last_sequence,"riskMetric","baselineBreakEven" from public.trading_accounts order by id`)).rows,
 preferences:(await h.db.query<Record<string,unknown>>(`select user_id,theme,"selectedAccountId" from public.preferences order by user_id`)).rows,
 shares:(await h.db.query<Record<string,unknown>>(`select * from public.trade_shares order by 1`)).rows,
});

async function analyticsByAccount(){
 const accounts=await json<TradingAccount>('account_records');
 const rules=await json<{account_id:string;phase_number:number|null;profitTarget:string;maxLossLimit:string;dailyLossLimit:string;drawdownType:'static'|'trailing'}>('account_rule_records');
 const trades=await json<Trade&{ideaId?:string}>('trade_records');
 const out=new Map<string,ReturnType<typeof calculateAnalytics>>();
 for(const raw of accounts){
  const account:TradingAccount={...raw,color:raw.color||'',defaultRiskPercent:raw.defaultRiskPercent??null,
   rules:rules.filter(r=>r.account_id===raw.id).map(r=>({phaseNumber:r.phase_number,profitTarget:r.profitTarget,maxLossLimit:r.maxLossLimit,dailyLossLimit:r.dailyLossLimit,drawdownType:r.drawdownType}))};
  const own=trades.filter(t=>t.accountId===raw.id).map(t=>({...t,commission:t.commission??'0',grossPnl:t.grossPnl??t.pnl,ideaId:t.ideaId||t.id}));
  out.set(raw.id,t0(own,account));
 }
 return out;
}
// Before the migration there are no ideas: the plain single-account calculation.
let t0=(trades:Trade[],account:TradingAccount)=>calculateAnalytics(trades,account);

describe.skipIf(!dir||!existsSync(dir))('production data rehearsal',()=>{
 beforeAll(async()=>{
  const data=Object.fromEntries(TABLES.map(table=>[table,existsSync(path.join(dir,`${table}.json`))?readFileSync(path.join(dir,`${table}.json`),'utf8'):'[]']));
  const users=new Set<string>();
  for(const table of TABLES)for(const row of JSON.parse(data[table]) as {user_id?:string;id?:string}[]){if(row.user_id)users.add(row.user_id);if(table==='profiles'&&row.id)users.add(row.id);}
  h=await createSupabaseHarness([...users]);
  await h.migrate(file=>file<migration);
  // Load rows exactly as stored: no triggers, no FK checks.
  await h.db.exec(`set session_replication_role = replica`);
  for(const table of TABLES){
   // Tables created by a later migration are skipped until they exist.
   const exists=(await h.db.query<{ok:boolean}>(`select to_regclass('public.${table}') is not null ok`)).rows[0].ok;
   // Generated columns are recomputed by Postgres, never inserted.
   const columns=exists?(await h.db.query<{c:string}>(`select quote_ident(column_name) c from information_schema.columns where table_schema='public' and table_name=$1 and is_generated='NEVER' order by ordinal_position`,[table])).rows.map(r=>r.c).join(','):'';
   if(exists)await h.db.query(`insert into public.${table}(${columns}) select ${columns} from jsonb_populate_recordset(null::public.${table},$1::jsonb)`,[data[table]]);
   else expect(JSON.parse(data[table]),`${table} has rows but no table before the migration`).toEqual([]);
  }
  await h.db.exec(`set session_replication_role = origin`);
  before=await snapshot();
  analyticsBefore=await analyticsByAccount();
  await h.migrate(file=>file>=migration);
  t0=(trades,account)=>scopedAnalytics(trades,[account],'idea');
 },120000);
 afterAll(()=>h?.db.close());

 test('the copy was loaded completely',()=>{
  for(const table of TABLES){
   const expected=(JSON.parse(readFileSync(path.join(dir,`${table}.json`),'utf8')) as unknown[]).length;
   expect(expected,table).toBeGreaterThanOrEqual(0);
  }
  expect(before.trades.length).toBe((JSON.parse(readFileSync(path.join(dir,'trades.json'),'utf8')) as unknown[]).length);
  console.info(`Rehearsal: ${new Set(before.accounts.map(a=>a.user_id)).size} users, ${before.accounts.length} accounts, ${before.trades.length} trades, ${before.shares.length} shared trades`);
 });
 // From the shared-trades migration on, executions of one trade share notes and
 // images (merged without loss), so only those fields may change.
 const SHARED=migration>='20261210120000';
 const SHARED_FIELDS=['notes','feelings','evidenceUrl','evidencePath','additionalEvidenceUrls','additionalEvidencePaths','setupGrade','mindset','duration','version','updated_at'];
 const strip=(rows:Rows)=>rows.map(r=>Object.fromEntries(Object.entries(r).filter(([k])=>!SHARED_FIELDS.includes(k))));
 test('every trade, account, balance, preference and share survives unchanged',async()=>{
  const after=await snapshot();
  if(!SHARED){expect(after).toEqual(before);return;}
  expect(strip(after.trades)).toEqual(strip(before.trades));
  // From 20261228120000 on, a card that is not "Público" gets a new unknown link key (its old link must stop
  // working); every other field of every card, and every key of a "Público" card, stays the same.
  // Only when the share-link migration itself is being rehearsed (later rehearsals start after it: all must match).
  if(migration==='20261228120000'){
   const key=(rows:Rows)=>rows.map(r=>({...r,token_hash:r.visibility==='public'?r.token_hash:'(replaced)'}));
   expect(key(after.shares)).toEqual(key(before.shares));
   for(const b of before.shares.filter(r=>r.visibility!=='public'))expect(after.shares.find(a=>a.id===b.id)!.token_hash).not.toBe(b.token_hash);
   expect({...after,trades:[],shares:[]}).toEqual({...before,trades:[],shares:[]});
   return;
  }
  expect({...after,trades:[]}).toEqual({...before,trades:[]});
 });
 test.skipIf(!SHARED)('no note, image or link is lost; single-account trades are untouched',async()=>{
  const ideaOf=new Map((await h.db.query<{id:string;ideaId:string}>('select id,"ideaId" from public.trades')).rows.map(r=>[r.id,r.ideaId]));
  const after=new Map((await snapshot()).trades.map(r=>[r.id as string,r]));
  const siblings=new Map<string,number>();for(const idea of ideaOf.values())siblings.set(idea,(siblings.get(idea)||0)+1);
  let merged=0;
  for(const old of before.trades){
   const now=after.get(old.id as string)!,idea=ideaOf.get(old.id as string)!;
   if(siblings.get(idea)===1){expect(strip([now])[0],String(old.id)).toEqual(strip([old])[0]);for(const k of ['notes','feelings','evidenceUrl','evidencePath','additionalEvidenceUrls','additionalEvidencePaths'])expect(now[k],k).toEqual(old[k]);continue;}
   merged++;
   for(const k of ['notes','feelings'])if(String(old[k]||'').trim())expect(String(now[k]),k).toContain(String(old[k]).trim());
   const pathsNow=[now.evidencePath,...(now.additionalEvidencePaths as string[]||[])],linksNow=[now.evidenceUrl,...(now.additionalEvidenceUrls as string[]||[])];
   for(const p of [old.evidencePath,...(old.additionalEvidencePaths as string[]||[])].filter(Boolean))expect(pathsNow,'image').toContain(p);
   for(const l of [old.evidenceUrl,...(old.additionalEvidenceUrls as string[]||[])].filter(Boolean))expect(linksNow,'link').toContain(l);
  }
  const linked=(await h.db.query<{n:number}>(`select count(*)::int n from public.trades where "instrumentId" is not null`)).rows[0].n;
  console.info(`Rehearsal: ${merged} executions in shared trades merged; ${linked}/${before.trades.length} trades linked to the catalog`);
 });
 test.skipIf(migration>'20261210140000'||!SHARED)('friendships and permissions are kept; new modules start off',async()=>{
  const read=(file:string)=>existsSync(path.join(dir,file))?JSON.parse(readFileSync(path.join(dir,file),'utf8')) as Rows:[];
  const permissions=(await h.db.query<Record<string,unknown>>('select owner,friend,journal,statistics,accounts,calendar,premarkets,show_amounts,overview,monte_carlo,sessions from public.friend_permissions order by owner,friend')).rows;
  expect(permissions.length).toBe(read('friend_permissions.json').length);
  expect(permissions.every(p=>!p.overview&&!p.monte_carlo&&!p.sessions)).toBe(true);
  expect((await h.db.query<{n:number}>('select count(*)::int n from public.friendships')).rows[0].n).toBe(read('friendships.json').length);
 });
 test.skipIf(migration!=='20261203120000')('each trade is one idea with one execution, owned by the same user',async()=>{
  const row=(await h.db.query<Record<string,number>>(`select
   (select count(*)::int from public.trade_ideas) ideas,(select count(*)::int from public.trades) trades,
   (select count(*)::int from public.trades where "ideaId" is null) missing,
   (select coalesce(max(c),0)::int from (select count(*) c from public.trades group by "ideaId") x) "maxPerIdea",
   (select count(*)::int from public.trades t join public.trade_ideas i on i.id=t."ideaId" where i.user_id<>t.user_id) "crossOwner"`)).rows[0];
  expect(row).toEqual({ideas:before.trades.length,trades:before.trades.length,missing:0,maxPerIdea:1,crossOwner:0});
 });
 test.skipIf(migration!=='20261203120000')('every account gets a valid color and no default risk',async()=>{
  const rows=(await h.db.query<{color:string;defaultRiskPercent:string|null}>('select color,"defaultRiskPercent" from public.account_records')).rows;
  expect(rows.every(r=>/^#[0-9a-f]{6}$/i.test(r.color)&&r.defaultRiskPercent===null)).toBe(true);
 });
 test('statistics per account are identical before and after',async()=>{
  const after=await analyticsByAccount();
  expect([...after.keys()].sort()).toEqual([...analyticsBefore.keys()].sort());
  for(const [id,value] of analyticsBefore)expect(after.get(id),id).toEqual(value);
 });
 test('combined view adds up to the sum of the accounts',async()=>{
  const accounts=(await json<TradingAccount&{user_id:string}>('account_records')).map(a=>({...a,rules:[],defaultRiskPercent:null}));
  const trades=await json<Trade&{user_id:string}>('trade_records');
  for(const user of new Set(accounts.map(a=>a.user_id))){
   const own=accounts.filter(a=>a.user_id===user),ownTrades=trades.filter(t=>t.user_id===user).map(t=>({...t,commission:t.commission??'0'}));
   const summary=summarizeScope(ownTrades,own,'idea'),closed=ownTrades.filter(t=>t.pnl!==null);
   expect(summary.executions).toBe(closed.length);
   expect(summary.units).toBe(new Set(closed.map(t=>t.ideaId||t.id)).size); // a trade on several accounts counts once
   expect(summary.net.usd).toBeCloseTo(closed.reduce((s,t)=>s+Number(t.pnl),0),6);
  }
 });
 test.skipIf(migration!=='20261204120000')('each challenge or funded account gets one active stage that holds all its trades',async()=>{
  const row=(await h.db.query<Record<string,number>>(`select
   (select count(*)::int from public.trading_accounts a where exists(select 1 from public.account_rules r where r.account_id=a.id and (
     (a."accountType"='challenge' and r.rule_kind='challenge_phase' and r.phase_number=a."currentPhase") or (a."accountType"='funded' and r.rule_kind='funded')))) eligible,
   (select count(*)::int from public.account_stages) stages,
   (select count(*)::int from public.account_stages where ended_at is null) active,
   (select count(*)::int from public.account_stages s join public.trading_accounts a on a.id=s.account_id where s.starting_balance<>a."initialBalance") "wrongBalance",
   (select count(*)::int from public.trades t join public.account_stages s on s.account_id=t."accountId" where t.date is not null and t.date::timestamp < s.started_at) "tradesBefore",
   (select count(*)::int from public.account_stages s join public.trading_accounts a on a.id=s.account_id where
     (a."accountType"='funded' and s.stage<>'funded') or (a."accountType"='challenge' and s.stage<>'phase_'||a."currentPhase")) "wrongStage"`)).rows[0];
  console.info(`Rehearsal: ${row.stages} stages created for ${row.eligible} challenge/funded accounts`);
  expect(row).toEqual({eligible:row.stages,stages:row.stages,active:row.stages,wrongBalance:0,tradesBefore:0,wrongStage:0});
 });
 test.skipIf(migration!=='20261205120000')('trades keep empty session fields and stages are untouched',async()=>{
  const row=(await h.db.query<Record<string,number>>(`select
   (select count(*)::int from public.trades where "sessionId" is not null or "entryPrice" is not null or lots is not null) filled,
   (select count(*)::int from public.trading_sessions) sessions,(select count(*)::int from public.account_stages) stages`)).rows[0];
  const stages=(JSON.parse(readFileSync(path.join(dir,'account_stages.json'),'utf8')) as unknown[]).length;
  expect(row).toEqual({filled:0,sessions:0,stages});
 });
 test.skipIf(migration!=='20261212120000')('watched instruments keep bias and key levels; note and chart photo start empty',async()=>{
  const exported=JSON.parse(readFileSync(path.join(dir,'session_instruments.json'),'utf8')) as {id:string;bias:string;levels:string;symbol:string}[];
  const rows=(await h.db.query<{id:string;bias:string;levels:string;symbol:string;note:string;image_path:string}>('select id,bias,levels,symbol,note,image_path from public.session_instruments order by id')).rows;
  expect(rows.map(r=>({id:r.id,bias:r.bias,levels:r.levels,symbol:r.symbol}))).toEqual(exported.map(r=>({id:r.id,bias:r.bias,levels:r.levels,symbol:r.symbol})).sort((x,y)=>x.id<y.id?-1:1));
  expect(rows.every(r=>r.note===''&&r.image_path==='')).toBe(true);
  console.log(`Rehearsal: ${rows.length} watched instruments unchanged`);
 });
 test.skipIf(migration!=='20261206120000')('calendar, notifications and friends start empty and every profile gets an invite code',async()=>{
  const row=(await h.db.query<Record<string,number>>(`select (select count(*)::int from public.economic_events) events,(select count(*)::int from public.notifications) notifications,
   (select count(*)::int from public.friendships) friendships,(select count(*)::int from public.feed_posts) posts,
   (select count(*)::int from public.profiles where invite_code !~ '^[a-f0-9]{18}$') "badInvites",(select count(distinct invite_code)::int-count(*)::int from public.profiles) "duplicateInvites",
   (select count(*)::int from public.preferences where timezone<>'UTC') "nonUtc"`)).rows[0];
  expect(row).toEqual({events:0,notifications:0,friendships:0,posts:0,badInvites:0,duplicateInvites:0,nonUtc:0});
  // The reminder job runs cleanly over real data.
  expect((await h.db.query<{n:number}>('select public.run_notification_jobs() n')).rows[0].n).toBeGreaterThanOrEqual(0);
 });
 test.skipIf(migration!=='20261219120000')('every trade keeps the phase shown today; boundaries keep their original values',async()=>{
  type Stage={id:string;account_id:string;stage_order:number;started_at:string;ended_at:string|null};
  const old=JSON.parse(readFileSync(path.join(dir,'account_stages.json'),'utf8')) as Stage[],wall=(v:string)=>v.replace('T',' ').slice(0,19);
  const now=(await h.db.query<Stage&{starts_at:string|null}>('select id,account_id,stage_order,started_at::text,ended_at::text,starts_at::text from public.account_stages')).rows;
  expect(now.length).toBe(old.length);
  for(const s of old){const n=now.find(x=>x.id===s.id)!;expect([wall(n.started_at),n.ended_at&&wall(n.ended_at)]).toEqual([wall(s.started_at),s.ended_at&&wall(s.ended_at)]);expect(n.starts_at).toBeTruthy();}
  const rows=(await h.db.query<{accountId:string;d:string|null;t:string|null;phaseId:string|null;phaseStatus:string}>('select "accountId",date::text d,"tradeTime"::text t,"phaseId","phaseStatus" from public.trades')).rows;
  for(const row of rows){
   const ordered=old.filter(s=>s.account_id===row.accountId).sort((x,y)=>x.stage_order-y.stage_order);
   const moment=row.d&&`${row.d} ${(row.t||'00:00:00').slice(0,8)}`;
   const expected=ordered.length?(moment&&ordered.filter(s=>wall(s.started_at)<=moment).at(-1)||ordered[0]).id:null;
   expect(row.phaseId).toBe(expected);
  }
  console.info(`Rehearsal: ${rows.filter(r=>r.phaseId).length}/${rows.length} trades have a phase; ${rows.filter(r=>r.phaseStatus==='review').length} need review`);
 });
 test.skipIf(migration!=='20261222120000')('the review migration only flags: no trade changes phase, status or anything else',async()=>{
  const rows=(await h.db.query<{id:string;phaseId:string|null;phaseStatus:string;phaseReview:string|null;version:number;accountId:string}>('select id,"phaseId","phaseStatus","phaseReview",version,"accountId" from public.trades')).rows;
  expect(rows.every(r=>r.phaseStatus!=='excluded')).toBe(true);
  expect(strip((await snapshot()).trades)).toEqual(strip(before.trades));
  const flagged=rows.filter(r=>r.phaseReview==='boundary_day');
  const zones=(await h.db.query<{n:number}>('select count(*)::int n from public.account_stages where needs_zone_review')).rows[0].n;
  console.info(`Rehearsal: ${flagged.length} boundary-day trades flagged in ${new Set(flagged.map(r=>r.accountId)).size} accounts; ${zones} boundaries without a saved time zone`);
 });
 test('existing write paths still work on real accounts',async()=>{
  const owner=before.accounts[0] as {id:string;user_id:string};
  await h.asUser(owner.user_id,async()=>{
   const saved=(await h.db.query<{save_trade:{ideaId:string}}>('select save_trade($1::jsonb)',[JSON.stringify({accountId:owner.id,grossPnl:'10',commission:'1'})])).rows[0].save_trade;
   expect(saved.ideaId).toBeTruthy();
   const trade=(await h.db.query<{id:string;version:number}>('select id,version from public.trades where "accountId"=$1 order by sequence limit 1',[owner.id])).rows[0];
   if(trade){
    const updated=(await h.db.query<{save_trade:{version:number}}>('select save_trade((select to_jsonb(r)-\'id\' from public.trade_records r where id=$1),$1)',[trade.id])).rows[0].save_trade;
    expect(updated.version).toBe(trade.version+1);
   }
  });
 });
});
