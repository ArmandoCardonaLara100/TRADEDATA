import {readFileSync} from 'node:fs';
// Rerunning a migration reruns the later ones too, in order (each must be safe to repeat; later views add columns).
const rerunFrom=async(first:string)=>{await h.db.exec('drop view if exists public.account_stage_records');for(const f of h.files.filter(f=>f>=first))await h.db.exec(readFileSync(new URL(`../supabase/migrations/${f}`,import.meta.url),'utf8'));};
import {afterAll,beforeAll,describe,expect,test} from 'vitest';
import {createSupabaseHarness} from './supabase-harness';

/** Spec C12, tests A–G, plus the C8 actions. Synthetic data only; zone America/Mexico_City (UTC−6, no daylight saving). */
const FOLLOW_UP='20261222120000_phase_review.sql',PHASES='20261219120000_phase_boundaries.sql';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222',c='33333333-3333-4333-8333-333333333333';
let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
type Row=Record<string,unknown>;
type Change={token:string;moves:{tradeId:string;from:string;to:string}[];boundaryAt:string;moved?:number};
const rules=(target:string)=>({profitTarget:target,maxLossLimit:'10',dailyLossLimit:'5',drawdownType:'static'});
const stage=(extra:Row)=>({startingBalance:'5000',profitTargetPct:'5',maxLossPct:'10',dailyLossPct:'5',drawdownType:'static',...extra});
const account=async(name:string)=>{const id=(await h.db.query<{id:string}>('select save_trading_account($1::jsonb) id',[JSON.stringify({name,currency:'USD',initialBalance:'5000',breakEvenBand:'0',accountType:'challenge',currentPhase:1,rules:[{phaseNumber:1,...rules('8')},{phaseNumber:2,...rules('5')}]})])).rows[0].id;
 await h.db.query(`update public.account_stages set started_at='2026-12-01 00:00' where account_id=$1`,[id]);return id;};
/** A closed trade that opens at `open` and closes `minutes` later (local wall clock). */
const trade=async(accountId:string,date:string,open:string,minutes:number|null,pnl='10')=>(await h.db.query<{s:{id:string}}>('select save_trade($1::jsonb) s',[JSON.stringify({accountId,date,tradeTime:open,duration:minutes,grossPnl:pnl})])).rows[0].s.id;
const change=async(accountId:string,action:string,data:Row,confirm=false,token:string|null=null)=>(await h.db.query<{r:Change}>('select change_account_phase($1,$2,$3::jsonb,$4,$5::uuid[],$6) r',[accountId,action,JSON.stringify(data),confirm,[],token])).rows[0].r;
const apply=async(accountId:string,action:string,data:Row)=>{const p=await change(accountId,action,data);return change(accountId,action,data,true,p.token);};
const phase=async(id:string)=>(await h.db.query<{stage:string|null;status:string;review:string|null}>('select s.stage,t."phaseStatus" status,t."phaseReview" review from public.trades t left join public.account_stages s on s.id=t."phaseId" where t.id=$1',[id])).rows[0];
const iso=(v:unknown)=>new Date(v as string).toISOString();
const snapshot=async()=>(await h.db.query('select id,"accountId","phaseId","phaseStatus","phaseReview",version,sequence from public.trades order by id')).rows;
let legacy:Row={};

beforeAll(async()=>{
 h=await createSupabaseHarness([a,b,c]);await h.db.exec(`set timezone='UTC'`);
 // Test G starts before the phase migrations: a legacy account whose boundary was saved as a local wall clock.
 await h.migrate(f=>f<PHASES);
 await h.db.query(`insert into public.preferences(user_id,timezone) values($1,'America/Mexico_City'),($2,'UTC') on conflict(user_id) do update set timezone=excluded.timezone`,[a,c]);
 for(const [user,key] of [[a,'g'],[c,'gUtc']] as const)await h.asUser(user,async()=>{
  const id=await account(key);legacy[`${key}Account`]=id;
  legacy[`${key}Before`]=await trade(id,'2026-12-10','09:00',5);legacy[`${key}Day`]=await trade(id,'2026-12-14','15:00',null);legacy[`${key}After`]=await trade(id,'2026-12-15','09:00',5);
  await h.db.query('select transition_account_stage($1,$2::jsonb)',[id,JSON.stringify(stage({stage:'phase_2',startedAt:'2026-12-14 12:00'}))]);
 });
 legacy.stages=(await h.db.query('select id,started_at::text,ended_at::text from public.account_stages order by id')).rows;
 await h.migrate(f=>f>=PHASES);
 // Test G: the follow-up migration run a second time on the same data changes nothing.
 const first=[await snapshot(),(await h.db.query('select * from public.account_stages order by id')).rows];
 await rerunFrom(FOLLOW_UP);
 legacy.rerun=JSON.stringify([await snapshot(),(await h.db.query('select * from public.account_stages order by id')).rows])===JSON.stringify(first);
},90000);
afterAll(()=>h.db.close());

describe('Test C — local time to UTC (never server time)',()=>{
 test.each([['2026-12-14 10:00','2026-12-14T16:00:00.000Z'],['2026-12-14 17:00','2026-12-14T23:00:00.000Z'],['2026-12-14 20:00','2026-12-15T02:00:00.000Z']])('%s Mexico City → %s',async(local,utc)=>{
  await h.db.exec(`set timezone='Asia/Tokyo'`); // a server zone that would give a different answer
  expect(iso((await h.db.query<{v:string}>(`select public.local_to_utc($1::timestamp,'America/Mexico_City') v`,[local])).rows[0].v)).toBe(utc);
  await h.db.exec(`set timezone='UTC'`);
 });
});

describe('Test A — Phase 1 ends with the trade closing at 17:00',()=>{
 test('10:00 → Phase 1, the 17:00 trade → Phase 1, 20:00 → Phase 2',async()=>h.asUser(a,async()=>{
  const id=await account('A');
  const ten=await trade(id,'2026-12-14','09:50',10),five=await trade(id,'2026-12-14','16:30',30),eight=await trade(id,'2026-12-14','19:45',15);
  const r=await apply(id,'transition',stage({stage:'phase_2',boundaryTradeId:five}));
  expect(iso(r.boundaryAt)).toBe('2026-12-14T23:00:00.000Z');
  expect([(await phase(ten)).stage,(await phase(five)).stage,(await phase(eight)).stage]).toEqual(['phase_1','phase_1','phase_2']);
  expect(iso((await h.db.query<{v:string}>('select "closedAt" v from public.trades where id=$1',[eight])).rows[0].v)).toBe('2026-12-15T02:00:00.000Z');
 }));
});

describe('Test B — the trade that burned the account stays in Phase 2',()=>{
 test('09:00 → Phase 2, the 11:30 trade → Phase 2, 12:00 → after the burn',async()=>h.asUser(a,async()=>{
  const id=await account('B');await apply(id,'transition',stage({stage:'phase_2',startedAt:'2026-12-15 00:00'}));
  const nine=await trade(id,'2026-12-16','08:50',10,'-50'),burn=await trade(id,'2026-12-16','11:00',30,'-200'),noon=await trade(id,'2026-12-16','11:50',10,'-20');
  await apply(id,'transition',stage({stage:'breached',boundaryTradeId:burn}));
  expect([(await phase(nine)).stage,(await phase(burn)).stage,(await phase(noon)).stage]).toEqual(['phase_2','phase_2','breached']);
 }));
});

describe('Test D — imports',()=>{
 test('placed by the closing time; a boundary-day trade without one is not placed by its date; no duplicate membership',async()=>h.asUser(a,async()=>{
  const id=await account('D');await apply(id,'transition',stage({stage:'phase_2',startedAt:'2026-12-14 17:00'}));
  const job=(await h.db.query<{id:string}>(`insert into public.import_jobs(user_id,account_id,source,file_name,status) values($1,$2,'csv','d.csv','ready') returning id`,[a,id])).rows[0].id;
  const rows=[{shared:{date:'2026-12-14',tradeTime:'16:50:00',duration:'15',closedAt:'2026-12-14 17:05:00'},executions:[{accountId:id,grossPnl:'5'}]}, // opens before, closes after
   {shared:{date:'2026-12-14',tradeTime:'16:00:00',duration:'',closedAt:''},executions:[{accountId:id,grossPnl:'5'}]}];                                       // no closing time
  for(const [i,m] of rows.entries())await h.db.query(`insert into public.import_rows(job_id,user_id,row_index,raw,status,mapped) values($1,$2,$3,'{}','ready',$4::jsonb)`,[job,a,i,JSON.stringify(m)]);
  await h.db.query('select commit_import_batch($1)',[job]);
  await expect(h.db.query('select commit_import_batch($1)',[job])).rejects.toThrow(/cannot be imported now/); // the same import never runs twice
  const placed=(await h.db.query<{n:number;stage:string;status:string;closed:string|null}>(`select t.sequence n,s.stage,t."phaseStatus" status,t."closedAt"::text closed from public.trades t join public.account_stages s on s.id=t."phaseId" where t."accountId"=$1 order by t.sequence`,[id])).rows;
  expect(placed.map(p=>[p.stage,p.status])).toEqual([['phase_2','auto'],['phase_1','review']]);
  expect((await h.db.query<{n:number}>('select count(*)::int n from public.trades where "accountId"=$1',[id])).rows[0].n).toBe(2);
 }));
});

describe('Test E — boundary edits',()=>{
 test('preview lists exact moves, cancel changes nothing, confirm applies them, a stale preview is refused',async()=>h.asUser(a,async()=>{
  const id=await account('E');await apply(id,'transition',stage({stage:'phase_2',startedAt:'2026-12-14 12:00'}));
  const x=await trade(id,'2026-12-14','12:30',10),y=await trade(id,'2026-12-14','13:30',10);
  const before=await snapshot(),data=stage({startedAt:'2026-12-14 14:00'}),p=await change(id,'edit',data);
  expect(p.moves.map(m=>[m.tradeId,m.from,m.to]).sort()).toEqual([[x,'phase_2','phase_1'],[y,'phase_2','phase_1']].sort());
  expect(await snapshot()).toEqual(before); // cancel = never confirming
  await trade(id,'2026-12-14','13:00',5);
  await expect(change(id,'edit',data,true,p.token)).rejects.toThrow(/changed since the preview/);
  expect((await phase(x)).stage).toBe('phase_2');
  await apply(id,'edit',data);expect([(await phase(x)).stage,(await phase(y)).stage]).toEqual(['phase_1','phase_1']);
 }));
});

describe('Test G — migration of existing data',()=>{
 test('legacy boundaries become UTC in the user’s zone; the original values are kept',async()=>{
  const now=(await h.db.query('select id,started_at::text,ended_at::text from public.account_stages where id = any($1::uuid[]) order by id',[(legacy.stages as Row[]).map(s=>s.id)])).rows;
  expect(now).toEqual(legacy.stages);
  const g=(await h.db.query<{starts_at:string;needs_zone_review:boolean}>('select starts_at,needs_zone_review from public.account_stages where account_id=$1 and stage_order=2',[legacy.gAccount])).rows[0];
  expect([iso(g.starts_at),g.needs_zone_review]).toEqual(['2026-12-14T18:00:00.000Z',false]);
 });
 test('no trade is moved; every trade on the boundary day is flagged; a boundary without a saved zone is flagged',async()=>{
  expect(await phase(legacy.gBefore as string)).toMatchObject({stage:'phase_1',review:null});
  expect(await phase(legacy.gDay as string)).toMatchObject({stage:'phase_2',review:'boundary_day'});
  expect(await phase(legacy.gAfter as string)).toMatchObject({stage:'phase_2',review:null});
  expect((await h.db.query<{v:boolean}>('select needs_zone_review v from public.account_stages where account_id=$1 and stage_order=2',[legacy.gUtcAccount])).rows[0].v).toBe(true);
 });
 test('running the follow-up migration again changes nothing',()=>{expect(legacy.rerun).toBe(true);});
 test('confirming the trade or the boundary clears its review',async()=>h.asUser(a,async()=>{
  await h.db.query('select move_trade_to_phase($1,(select "phaseId" from public.trades where id=$1))',[legacy.gDay]);
  expect(await phase(legacy.gDay as string)).toEqual({stage:'phase_2',status:'manual',review:null});
  await h.asUser(c,async()=>{const s=(await h.db.query<{id:string}>('select id from public.account_stages where account_id=$1 and stage_order=2',[legacy.gUtcAccount])).rows[0].id;
   await h.db.query('select confirm_phase_boundary($1)',[s]);expect((await h.db.query<{v:boolean}>('select needs_zone_review v from public.account_stages where id=$1',[s])).rows[0].v).toBe(false);});
 }));
});

describe('Test G — the trade that ended a phase is never flagged',()=>{
 test('on a boundary day, the chosen trade stays out of the review; the others are listed',async()=>{
  const id=await h.asUser(a,async()=>{const id=await account('G anchor');const morning=await trade(id,'2026-12-18','09:00',5),pass=await trade(id,'2026-12-18','12:00',5);
   await apply(id,'transition',stage({stage:'phase_2',boundaryTradeId:pass}));legacy.morning=morning;legacy.pass=pass;return id;});
  await rerunFrom(FOLLOW_UP);
  expect([(await phase(legacy.pass as string)).review,(await phase(legacy.morning as string)).review]).toEqual([null,'boundary_day']);
  expect(id).toBeTruthy();
 });
});

describe('C8 — after the burn',()=>{
 let id='',other='',late='',kept='';
 beforeAll(async()=>h.asUser(a,async()=>{
  id=await account('Burned');other=await account('Next one');
  const burn=await trade(id,'2026-12-16','11:00',30,'-300');late=await trade(id,'2026-12-16','12:00',10,'15');kept=await trade(id,'2026-12-16','13:00',10,'5');
  await apply(id,'transition',stage({stage:'breached',boundaryTradeId:burn}));
 }));
 test('only a trade after the burn can leave the record; it stays in the journal and is never placed back',async()=>h.asUser(a,async()=>{
  const before=await trade(id,'2026-12-15','09:00',5);await h.db.query(`update public.trades set "phaseId"=(select id from public.account_stages where account_id=$1 and stage_order=1),"phaseStatus"='manual' where id=$2`,[id,before]);
  await expect(h.db.query('select set_trade_excluded($1,true)',[before])).rejects.toThrow(/after the burn/);
  await h.db.query('select set_trade_excluded($1,true)',[kept]);
  expect(await phase(kept)).toMatchObject({stage:null,status:'excluded'});
  await h.db.query(`select save_trade((select to_jsonb(r) from public.trade_records r where id=$1)||'{"notes":"edited"}'::jsonb,$1)`,[kept]);
  await apply(id,'edit',stage({boundaryTradeId:(await h.db.query<{t:string}>('select ended_by_trade_id t from public.account_stages where account_id=$1 and stage_order=1',[id])).rows[0].t}));
  expect(await phase(kept)).toMatchObject({stage:null,status:'excluded'});
  expect((await h.db.query('select 1 from public.trades where id=$1',[kept])).rows).toHaveLength(1);
  await h.db.query('select set_trade_excluded($1,false)',[kept]);expect((await phase(kept)).stage).toBe('breached');
 }));
 test('moved to another account: next number there, its phase there, everything else kept',async()=>h.asUser(a,async()=>{
  const was=(await h.db.query<Row>('select notes,pnl::text,"ideaId",version from public.trades where id=$1',[late])).rows[0];
  const r=(await h.db.query<{r:{sequence:number}}>('select move_trade_to_account($1,$2) r',[late,other])).rows[0].r;
  const now=(await h.db.query<Row>('select "accountId",sequence,notes,pnl::text,"ideaId",version from public.trades where id=$1',[late])).rows[0];
  expect(now).toMatchObject({accountId:other,sequence:r.sequence,notes:was.notes,pnl:was.pnl,ideaId:was.ideaId,version:(was.version as number)+1});
  expect((await phase(late)).stage).toBe('phase_1');
  await expect(h.db.query('select move_trade_to_account($1,$2)',[late,id])).rejects.toThrow(/after the burn/);
  expect((await h.db.query<{action:string}>(`select action from public.phase_changes where account_id=$1 order by created_at`,[id])).rows.map(x=>x.action)).toEqual(expect.arrayContaining(['exclude','include','account']));
 }));
 test('another user can do none of it',async()=>h.asUser(b,async()=>{
  for(const [fn,args] of [['set_trade_excluded',[kept,true]],['move_trade_to_account',[kept,other]],['move_trade_to_phase',[kept,other]]] as const)
   await expect(h.db.query(`select ${fn}($1,$2)`,args as unknown as unknown[])).rejects.toThrow(/not found/i);
  expect((await h.db.query('select * from public.phase_proposals($1)',[id])).rows).toHaveLength(0);
 }));
});
