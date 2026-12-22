import {readFileSync} from 'node:fs';
import {afterAll,beforeAll,describe,expect,test} from 'vitest';
import {createSupabaseHarness} from './supabase-harness';

/** Part 0 (spec 0.3, 0.4, 0.7). Synthetic accounts only; zone America/Mexico_City. */
const MIGRATION='20261223120000_stop_tracking.sql';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
type Row=Record<string,unknown>;
const stage=(x:Row)=>({startingBalance:'6000',profitTargetPct:'8',maxLossPct:'10',dailyLossPct:'5',drawdownType:'static',...x});
const make=async(name:string,type:string,extra:Row={})=>(await h.db.query<{id:string}>('select save_trading_account($1::jsonb) id',[JSON.stringify({name,currency:'USD',initialBalance:'6000',breakEvenBand:'0',accountType:type,currentPhase:type==='challenge'?1:null,
 rules:type==='challenge'?[{phaseNumber:1,profitTarget:'8',maxLossLimit:'10',dailyLossLimit:'5',drawdownType:'static'}]:type==='funded'?[{phaseNumber:null,profitTarget:'1',maxLossLimit:'10',dailyLossLimit:'5',drawdownType:'static'}]:[],...extra})])).rows[0].id;
const trade=async(accountId:string,date:string,open:string,pnl:string)=>(await h.db.query<{s:{id:string}}>('select save_trade($1::jsonb) s',[JSON.stringify({accountId,date,tradeTime:open,duration:5,grossPnl:pnl})])).rows[0].s.id;
const apply=async(accountId:string,action:string,data:Row)=>{const p=(await h.db.query<{r:{token:string}}>('select change_account_phase($1,$2,$3::jsonb) r',[accountId,action,JSON.stringify(data)])).rows[0].r;
 return (await h.db.query<{r:Row}>('select change_account_phase($1,$2,$3::jsonb,true,$4::uuid[],$5) r',[accountId,action,JSON.stringify(data),[],p.token])).rows[0].r;};
const phase=async(id:string)=>(await h.db.query<{stage:string|null}>('select s.stage from public.trades t left join public.account_stages s on s.id=t."phaseId" where t.id=$1',[id])).rows[0].stage;

beforeAll(async()=>{
 h=await createSupabaseHarness([a,b]);await h.db.exec(`set timezone='UTC'`);await h.migrate(()=>true);
 await h.db.query(`insert into public.preferences(user_id,timezone) values($1,'America/Mexico_City') on conflict(user_id) do update set timezone=excluded.timezone`,[a]);
},60000);
afterAll(()=>h.db.close());

describe('0.7 — pass with #2, burn with #3',()=>{
 test('#4 counts in no phase; the funded stage ends at +$400 and the account at $6,400',async()=>h.asUser(a,async()=>{
  const id=await make('Test 0.7','challenge');await h.db.query(`update public.account_stages set started_at='2026-12-01 00:00' where account_id=$1`,[id]);
  const t1=await trade(id,'2026-12-02','09:00','300'),t2=await trade(id,'2026-12-03','09:00','250'),t3=await trade(id,'2026-12-05','09:00','400'),t4=await trade(id,'2026-12-06','09:00','-150');
  await apply(id,'transition',stage({stage:'funded',boundaryTradeId:t2,profitTargetPct:''}));
  // A trade of an earlier phase can't burn the funded stage.
  await expect(apply(id,'transition',stage({stage:'breached',boundaryTradeId:t1}))).rejects.toThrow(/current phase/);
  await apply(id,'transition',stage({stage:'breached',boundaryTradeId:t3}));
  expect([await phase(t1),await phase(t2),await phase(t3),await phase(t4)]).toEqual(['phase_1','phase_1','funded','breached']);
  const funded=(await h.db.query<{net:string}>(`select sum(t.pnl)::text net from public.trades t join public.account_stages s on s.id=t."phaseId" where s.account_id=$1 and s.stage='funded'`,[id])).rows[0].net;
  expect(Number(funded)).toBe(400);expect(6000+Number(funded)).toBe(6400);
 }));
});

describe('0.3 — pickers accept only the phase that ends',()=>{
 test('passing with a trade of the next phase, or burning with one of an earlier phase, is refused',async()=>h.asUser(a,async()=>{
  const id=await make('Pickers','challenge',{rules:[{phaseNumber:1,profitTarget:'8',maxLossLimit:'10',dailyLossLimit:'5',drawdownType:'static'},{phaseNumber:2,profitTarget:'5',maxLossLimit:'10',dailyLossLimit:'5',drawdownType:'static'}]});
  await h.db.query(`update public.account_stages set started_at='2026-12-01 00:00' where account_id=$1`,[id]);
  const p1=await trade(id,'2026-12-02','09:00','300');await apply(id,'transition',stage({stage:'phase_2',boundaryTradeId:p1}));
  const p2=await trade(id,'2026-12-04','09:00','-100');
  await expect(apply(id,'transition',stage({stage:'breached',boundaryTradeId:p1}))).rejects.toThrow(/current phase/);
  // Correcting the Phase 1 → 2 boundary may pick either side of it.
  await apply(id,'edit',stage({boundaryTradeId:p2}));expect(await phase(p2)).toBe('phase_1');
 }));
});

describe('0.4 — Dejar de seguir etapas',()=>{
 test('back to the type it had before; trades and history are kept; it can start again',async()=>h.asUser(a,async()=>{
  const id=await make('Demo account','demo');const t=await trade(id,'2026-12-02','09:00','50');
  expect((await h.db.query<{typeBeforeStages:string|null}>('select "typeBeforeStages" from public.account_records where id=$1',[id])).rows[0].typeBeforeStages).toBeNull();
  await h.db.query('select start_account_stages($1,$2::jsonb)',[id,JSON.stringify(stage({stage:'phase_1',startedAt:'2026-12-01 00:00'}))]);
  expect((await h.db.query<Row>('select "accountType","typeBeforeStages" from public.account_records where id=$1',[id])).rows[0]).toEqual({accountType:'challenge',typeBeforeStages:'demo'});
  expect(await phase(t)).toBe('phase_1');
  const r=(await h.db.query<{r:Row}>('select stop_tracking_stages($1,$2) r',[id,'demo'])).rows[0].r;
  expect(r).toMatchObject({accountType:'demo',trades:1});
  expect((await h.db.query<Row>('select "accountType","currentPhase" from public.account_records where id=$1',[id])).rows[0]).toEqual({accountType:'demo',currentPhase:null});
  expect((await h.db.query('select * from public.account_stage_records where account_id=$1',[id])).rows).toHaveLength(0);
  expect((await h.db.query<{n:number}>('select count(*)::int n from public.trades where "accountId"=$1',[id])).rows[0].n).toBe(1);
  expect(await phase(t)).toBeNull();
  expect((await h.db.query<{action:string}>(`select action from public.phase_changes where account_id=$1 order by created_at desc limit 1`,[id])).rows[0].action).toBe('stop');
  // Starting again works and places the trade again.
  await h.db.query('select start_account_stages($1,$2::jsonb)',[id,JSON.stringify(stage({stage:'phase_1',startedAt:'2026-12-01 00:00'}))]);
  expect(await phase(t)).toBe('phase_1');
 }));
 test('the archived stages still exist for the record, hidden from the user and unchangeable',async()=>{
  const rows=(await h.db.query<{n:number}>(`select count(*)::int n from public.account_stages s join public.trading_accounts a on a.id=s.account_id where a.name='Demo account' and s.archived_at is not null`)).rows[0].n;
  expect(rows).toBe(1);
  await h.asUser(a,async()=>{const u=await h.db.query(`update public.account_stages set note='x' where archived_at is not null`);expect(u.affectedRows??0).toBe(0);});
 });
 test('withdrawals of archived stages are hidden with them',async()=>h.asUser(a,async()=>{
  const id=await make('Funded','funded');await h.db.query(`update public.account_stages set started_at='2026-12-01 00:00' where account_id=$1`,[id]);
  await trade(id,'2026-12-02','09:00','500');
  await h.db.query('select record_withdrawal($1,$2::jsonb)',[id,JSON.stringify({withdrawnAt:'2026-12-03 10:00',grossProfitWithdrawn:'100',amountReceived:'80',balanceBefore:'6500'})]);
  await h.db.query('select stop_tracking_stages($1,$2)',[id,'own_capital']);
  expect((await h.db.query('select * from public.withdrawal_records where account_id=$1',[id])).rows).toHaveLength(0);
  expect((await h.db.query<Row>('select "accountType" from public.account_records where id=$1',[id])).rows[0].accountType).toBe('own_capital');
 }));
 test('another user can’t stop it, and the type must be valid',async()=>{
  const id=await h.asUser(a,async()=>{const id=await make('Mine','challenge');return id;});
  await h.asUser(b,async()=>{await expect(h.db.query('select stop_tracking_stages($1,$2)',[id,'demo'])).rejects.toThrow(/Account not found/);});
  await h.asUser(a,async()=>{await expect(h.db.query('select stop_tracking_stages($1,$2)',[id,'casino'])).rejects.toThrow(/account type/);});
 });
 test('running the migrations again changes nothing',async()=>{
  const snap=async()=>JSON.stringify([(await h.db.query('select * from public.account_stages order by id')).rows,(await h.db.query('select id,"accountType","typeBeforeStages" from public.trading_accounts order by id')).rows]);
  // Every migration from this one on, run again in order (each must be safe to repeat).
  const before=await snap();for(const f of h.files.filter(f=>f>=MIGRATION))await h.db.exec(readFileSync(new URL(`../supabase/migrations/${f}`,import.meta.url),'utf8'));expect(await snap()).toBe(before);
 });
});

describe('Part 2 — drawdown types, minimum days and template sources',()=>{
 test('three drawdown types and minimum trading days are saved; old “trailing” is still accepted',async()=>h.asUser(a,async()=>{
  const id=await make('Step 6','challenge');await h.db.query(`update public.account_stages set started_at='2026-12-01 00:00' where account_id=$1`,[id]);
  for(const d of ['trailing_eod','trailing_intraday','trailing','static']){
   await apply(id,'edit',stage({startedAt:'2026-12-01 00:00',drawdownType:d,minTradingDays:'5'}));
   expect((await h.db.query<{drawdown_type:string;min_trading_days:number}>('select drawdown_type,min_trading_days from public.account_stage_records where account_id=$1',[id])).rows[0]).toEqual({drawdown_type:d,min_trading_days:5});
  }
  await expect(apply(id,'edit',stage({startedAt:'2026-12-01 00:00',drawdownType:'weekly'}))).rejects.toThrow(/Invalid stage rules/);
  await expect(apply(id,'edit',stage({startedAt:'2026-12-01 00:00',minTradingDays:'-1'}))).rejects.toThrow(/Invalid stage rules/);
 }));
 test('every template names its source and check date; unverified values are listed, never invented',async()=>h.asUser(a,async()=>{
  const rows=(await h.db.query<{id:string;source_urls:string[];verified_on:string|null;unverified:string[];funded:{profitSplitPct:number|null};phases:{minTradingDays:number}[]}>('select id,source_urls,verified_on::text,unverified,funded,phases from public.firm_templates order by sort_order')).rows;
  expect(rows.map(r=>r.id)).toEqual(['fundednext-stellar-2-step','fundednext-stellar-lite-2-step','ftmo-2-step']);
  for(const r of rows){expect(r.source_urls.length).toBeGreaterThan(0);expect(r.verified_on).toBe('2026-12-22');expect(r.phases.every(p=>Number.isInteger(p.minTradingDays))).toBe(true);}
  const ftmo=rows.find(r=>r.id==='ftmo-2-step')!;expect(ftmo.funded.profitSplitPct).toBeNull();expect(ftmo.unverified).toEqual(['funded.profitSplitPct']);
 }));
});

describe('Part 2 — Configuración: archive, picture, time zone',()=>{
 test('archiving keeps every trade; only the owner can archive',async()=>{
  const id=await h.asUser(a,async()=>{const id=await make('To archive','demo');await trade(id,'2026-12-02','09:00','120');return id;});
  // Another user's update matches no row (RLS).
  const other=await h.asUser(b,async()=>(await h.db.query(`update public.trading_accounts set archived_at=now() where id=$1 returning id`,[id])).rows.length);
  expect(other).toBe(0);
  await h.asUser(a,async()=>{
   const before=(await h.db.query('select * from public.trades where "accountId"=$1 order by id',[id])).rows;
   expect((await h.db.query(`update public.trading_accounts set archived_at=now() where id=$1 returning id`,[id])).rows.length).toBe(1);
   expect((await h.db.query('select * from public.trades where "accountId"=$1 order by id',[id])).rows).toEqual(before);
   await h.db.query(`update public.trading_accounts set archived_at=null where id=$1`,[id]);
  });
 });
 test('the profile picture must be a small JPG, PNG or WebP; nobody else can set it',async()=>{
  const ok='data:image/jpeg;base64,'+'A'.repeat(200);
  await h.asUser(a,async()=>{
   await h.db.query(`insert into public.profiles(id,name) values($1,'A') on conflict (id) do nothing`,[a]);
   expect((await h.db.query('update public.profiles set avatar_data=$1 where id=$2 returning id',[ok,a])).rows.length).toBe(1);
   await expect(h.db.query('update public.profiles set avatar_data=$1 where id=$2',['data:text/html;base64,PHNjcmlwdD4=',a])).rejects.toThrow(/avatar_data/);
   await expect(h.db.query('update public.profiles set avatar_data=$1 where id=$2',['data:image/png;base64,'+'A'.repeat(70000),a])).rejects.toThrow(/avatar_data/);
  });
  const touched=await h.asUser(b,async()=>(await h.db.query('update public.profiles set avatar_data=null where id=$1 returning id',[a])).rows.length);
  expect(touched).toBe(0);
 });
 test('time zone follows the browser by default',async()=>h.asUser(a,async()=>{
  await h.db.query(`insert into public.preferences(user_id) values($1) on conflict (user_id) do nothing`,[a]);
  expect((await h.db.query<{timezone_auto:boolean}>('select timezone_auto from public.preferences where user_id=$1',[a])).rows[0].timezone_auto).toBe(true);
 }));
});
