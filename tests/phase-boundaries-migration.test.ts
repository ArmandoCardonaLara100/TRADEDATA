import {afterAll,beforeAll,describe,expect,test} from 'vitest';
import {createSupabaseHarness} from './supabase-harness';

/** Synthetic accounts only. Zone: America/Mexico_City (UTC-6, no daylight saving). */
const MIGRATION='20261219120000_phase_boundaries.sql';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
const ids:Record<string,string>={};
type Row=Record<string,unknown>;
type Move={tradeId:string;from:string;to:string;certain:boolean;canKeep:boolean;futureDated:boolean};
type Change={token:string;moves:Move[];review:number;boundaryAt:string;saved:boolean;moved?:number};
const rules=(target:string)=>({profitTarget:target,maxLossLimit:'10',dailyLossLimit:'5',drawdownType:'static'});
const stage=(extra:Row)=>({startingBalance:'5000',profitTargetPct:'5',maxLossPct:'10',dailyLossPct:'5',drawdownType:'static',...extra});
const account=async(name:string)=>(await h.db.query<{id:string}>('select save_trading_account($1::jsonb) id',[JSON.stringify({name,currency:'USD',initialBalance:'5000',breakEvenBand:'15',accountType:'challenge',currentPhase:1,rules:[{phaseNumber:1,...rules('8')},{phaseNumber:2,...rules('5')}]})])).rows[0].id;
const trade=async(accountId:string,date:string|null,time:string|null,extra:Row={})=>(await h.db.query<{s:{id:string}}>('select save_trade($1::jsonb) s',[JSON.stringify({accountId,date,tradeTime:time,grossPnl:'10',...extra})])).rows[0].s.id;
const edit=async(id:string,extra:Row)=>h.db.query(`select save_trade((select to_jsonb(r) from public.trade_records r where id=$1)||$2::jsonb,$1)`,[id,JSON.stringify(extra)]);
const change=async(accountId:string,action:string,data:Row,confirm=false,keep:string[]=[],token:string|null=null)=>(await h.db.query<{r:Change}>('select change_account_phase($1,$2,$3::jsonb,$4,$5::uuid[],$6) r',[accountId,action,JSON.stringify(data),confirm,keep,token])).rows[0].r;
/** Preview, then confirm what was previewed. */
const apply=async(accountId:string,action:string,data:Row,keep:string[]=[])=>{const preview=await change(accountId,action,data);return change(accountId,action,data,true,keep,preview.token);};
const phase=async(id:string)=>(await h.db.query<{stage:string|null;status:string}>('select s.stage,t."phaseStatus" status from public.trades t left join public.account_stages s on s.id=t."phaseId" where t.id=$1',[id])).rows[0];
const stages=async(id:string)=>(await h.db.query<Row>('select stage,started_at,ended_at,starts_at,ends_at,started_after_trade_id,ended_by_trade_id from public.account_stage_records where account_id=$1 order by stage_order',[id])).rows;
const iso=(v:unknown)=>new Date(v as string).toISOString();
let before:unknown;
const snapshot=async()=>(await h.db.query('select id,date,"tradeTime",duration,pnl::text,version,updated_at from public.trades order by id')).rows;
const oldStages=async()=>(await h.db.query('select id,stage,stage_order,started_at::text,ended_at::text from public.account_stages order by id')).rows;

beforeAll(async()=>{
 h=await createSupabaseHarness([a,b]);
 await h.db.exec(`set timezone='UTC'`);
 await h.migrate(file=>file<MIGRATION);
 await h.db.query(`insert into public.preferences(user_id,timezone) values($1,'America/Mexico_City'),($2,'UTC') on conflict(user_id) do update set timezone=excluded.timezone`,[a,b]);
 await h.asUser(a,async()=>{
  ids.old=await account('Existing');
  await h.db.query('select update_active_stage($1,$2::jsonb)',[ids.old,JSON.stringify(stage({startedAt:'2026-11-01 00:00'}))]);
  ids.oldEarly=await trade(ids.old,'2026-12-07','09:00',{duration:'5'});
  ids.oldExact=await trade(ids.old,'2026-12-07','10:12',{duration:'0',grossPnl:'-60'});
  ids.oldNext=await trade(ids.old,'2026-12-08','09:00',{duration:'5'});
  ids.oldUndated=await trade(ids.old,null,null);
  await h.db.query('select transition_account_stage($1,$2::jsonb)',[ids.old,JSON.stringify(stage({stage:'phase_2',startedAt:'2026-12-07 10:12'}))]);
 });
 before=[await snapshot(),await oldStages()];
 await h.migrate(file=>file>=MIGRATION);
},60000);
afterAll(()=>h.db.close());

describe('existing data',()=>{
 test('trades and the original boundary values are untouched',async()=>{expect([await snapshot(),await oldStages()]).toEqual(before);});
 test('boundaries become UTC instants in the user\'s zone',async()=>{
  const [first,second]=await stages(ids.old);
  expect(iso(first.ends_at)).toBe('2026-12-07T16:12:00.000Z');expect(iso(second.starts_at)).toBe('2026-12-07T16:12:00.000Z');
 });
 test('no trade changes phase: the boundary trade and the undated one are only flagged',async()=>{
  expect(await phase(ids.oldEarly)).toEqual({stage:'phase_1',status:'auto'});
  expect(await phase(ids.oldExact)).toEqual({stage:'phase_2',status:'review'});
  expect(await phase(ids.oldNext)).toEqual({stage:'phase_2',status:'auto'});
  expect(await phase(ids.oldUndated)).toEqual({stage:'phase_1',status:'review'});
 });
 test('correcting the boundary with the trade that caused it',async()=>h.asUser(a,async()=>{
  const preview=await change(ids.old,'edit',stage({boundaryTradeId:ids.oldExact}));
  expect(preview.moves.map(m=>[m.tradeId,m.from,m.to])).toEqual([[ids.oldExact,'phase_2','phase_1']]);
  expect((await phase(ids.oldExact)).stage).toBe('phase_2'); // previewing saves nothing
  await apply(ids.old,'edit',stage({boundaryTradeId:ids.oldExact}));
  expect(await phase(ids.oldExact)).toEqual({stage:'phase_1',status:'auto'});
  expect((await phase(ids.oldNext)).stage).toBe('phase_2');
  const [first,second]=await stages(ids.old);
  expect([first.ended_by_trade_id,second.started_after_trade_id]).toEqual([ids.oldExact,ids.oldExact]);
 }));
});

describe('boundary set by a trade',()=>{
 test('the trade stays in the phase it ended; seconds, ties and later trades',async()=>h.asUser(a,async()=>{
  const id=await account('Ties');
  const earlier=await trade(id,'2026-12-10','09:00:10',{duration:'1'}),passed=await trade(id,'2026-12-10','09:00:40',{duration:'1'});
  const tie=await trade(id,'2026-12-10','09:00:40',{duration:'1'}),later=await trade(id,'2026-12-10','09:00:41',{duration:'1'});
  await h.db.query('update public.account_stages set started_at=$2 where account_id=$1',[id,'2026-12-01 00:00']);
  const result=await apply(id,'transition',stage({stage:'phase_2',boundaryTradeId:passed}));
  expect(iso(result.boundaryAt)).toBe('2026-12-10T15:01:40.000Z');expect(result.moved).toBe(1);
  expect((await phase(earlier))).toEqual({stage:'phase_1',status:'auto'});
  expect((await phase(passed))).toEqual({stage:'phase_1',status:'auto'});
  expect((await phase(tie))).toEqual({stage:'phase_1',status:'review'});
  expect((await phase(later))).toEqual({stage:'phase_2',status:'auto'});
  const [first,second]=await stages(id);expect(iso(first.ends_at)).toBe(iso(second.starts_at)); // no gap, no overlap
 }));
 test('placed by closing time, not opening time',async()=>h.asUser(a,async()=>{
  const id=await account('Closing');await h.db.query('update public.account_stages set started_at=$2 where account_id=$1',[id,'2026-12-01 00:00']);
  const overnight=await trade(id,'2026-12-10','23:30',{duration:'60'});
  await apply(id,'transition',stage({stage:'phase_2',startedAt:'2026-12-11 00:00'}));
  expect(await phase(overnight)).toEqual({stage:'phase_2',status:'auto'});
 }));
 test('manual boundary: at the boundary stays, strictly after moves',async()=>h.asUser(a,async()=>{
  const id=await account('Manual');await h.db.query('update public.account_stages set started_at=$2 where account_id=$1',[id,'2026-12-01 00:00']);
  const at=await trade(id,'2026-12-10','10:00',{duration:'5'}),after=await trade(id,'2026-12-10','10:00:01',{duration:'5'});
  await apply(id,'transition',stage({stage:'phase_2',startedAt:'2026-12-10 10:05'}));
  expect([(await phase(at)).stage,(await phase(after)).stage]).toEqual(['phase_1','phase_2']);
 }));
 test('an open trade or one without a time cannot set a boundary',async()=>h.asUser(a,async()=>{
  const id=await account('Open');const open=await trade(id,'2026-12-10','10:00',{grossPnl:''}),untimed=await trade(id,'2026-12-10',null);
  for(const t of [open,untimed])await expect(change(id,'transition',stage({stage:'breached',boundaryTradeId:t}))).rejects.toThrow(/closed operation/);
  await expect(change(id,'transition',stage({stage:'breached',boundaryTradeId:ids.oldExact}))).rejects.toThrow(/not found in this account/);
 }));
});

describe('assignment',()=>{
 let id='',boundary='';
 beforeAll(async()=>h.asUser(a,async()=>{
  id=await account('Assign');await h.db.query('update public.account_stages set started_at=$2 where account_id=$1',[id,'2026-12-01 00:00']);
  boundary=await trade(id,'2026-12-10','10:00',{duration:'5'});await apply(id,'transition',stage({stage:'phase_2',boundaryTradeId:boundary}));
 }));
 test('new trades are placed on save, without raising their version',async()=>h.asUser(a,async()=>{
  const old=await trade(id,'2026-12-09','09:00',{duration:'5'}),fresh=await trade(id,'2026-12-11','09:00',{duration:'5'});
  expect([await phase(old),await phase(fresh)]).toEqual([{stage:'phase_1',status:'auto'},{stage:'phase_2',status:'auto'}]);
  expect((await h.db.query<{version:number}>('select version from public.trades where id=$1',[fresh])).rows[0].version).toBe(1);
 }));
 test('what the data cannot settle is flagged: no time on the boundary day, or no closing time',async()=>h.asUser(a,async()=>{
  expect((await phase(await trade(id,'2026-12-10',null))).status).toBe('review');
  expect((await phase(await trade(id,'2026-12-10','09:30'))).status).toBe('review');
  expect((await phase(await trade(id,'2026-12-09',null))).status).toBe('auto');
 }));
 test('closing an open trade past the boundary asks instead of moving it',async()=>h.asUser(a,async()=>{
  const open=await trade(id,'2026-12-10','09:50',{grossPnl:''});
  expect(await phase(open)).toEqual({stage:'phase_1',status:'auto'});
  await h.db.query(`update public.trades set created_at=created_at-interval '1 day' where id=$1`,[open]);
  await edit(open,{grossPnl:'20',duration:'60'});
  expect(await phase(open)).toEqual({stage:'phase_1',status:'review'});
  await h.db.query('select move_trade_to_phase($1,(select id from public.account_stages where account_id=$2 and stage=\'phase_2\'))',[open,id]);
  expect(await phase(open)).toEqual({stage:'phase_2',status:'manual'});
 }));
 test('a trade placed by hand survives boundary changes',async()=>h.asUser(a,async()=>{
  const early=await trade(id,'2026-12-05','09:00',{duration:'5'});
  await h.db.query('select move_trade_to_phase($1,(select id from public.account_stages where account_id=$2 and stage=\'phase_2\'))',[early,id]);
  await apply(id,'edit',stage({startedAt:'2026-12-10 12:00'}));
  expect(await phase(early)).toEqual({stage:'phase_2',status:'manual'});
  await apply(id,'edit',stage({boundaryTradeId:boundary}));
 }));
 test('a rules-only edit keeps the exact boundary and its trade',async()=>h.asUser(a,async()=>{
  const was=(await stages(id))[1];
  await apply(id,'edit',stage({startedAt:String(was.started_at),profitTargetPct:'6'}));
  expect((await stages(id))[1]).toEqual(was);
 }));
 test('own-capital accounts have no phase',async()=>h.asUser(a,async()=>{
  const own=(await h.db.query<{id:string}>('select save_trading_account($1::jsonb) id',[JSON.stringify({name:'Own',currency:'USD',initialBalance:'100',breakEvenBand:'1',accountType:'own_capital',currentPhase:null,rules:[]})])).rows[0].id;
  expect(await phase(await trade(own,'2026-12-10','10:00'))).toEqual({stage:null,status:'auto'});
 }));
});

describe('preview and confirm',()=>{
 test('keep, stale preview, undo and history',async()=>h.asUser(a,async()=>{
  const id=await account('Confirm');await h.db.query('update public.account_stages set started_at=$2 where account_id=$1',[id,'2026-12-01 00:00']);
  const burned=await trade(id,'2026-12-10','10:00',{duration:'1',grossPnl:'-200'}),x=await trade(id,'2026-12-10','11:00',{duration:'1'}),y=await trade(id,'2026-12-10','12:00',{duration:'1'});
  const data=stage({stage:'breached',boundaryTradeId:burned}),preview=await change(id,'transition',data);
  expect(preview.moves.map(m=>m.tradeId)).toEqual([y,x]);expect(preview.saved).toBe(false);expect(await stages(id)).toHaveLength(1);
  const z=await trade(id,'2026-12-10','13:00',{duration:'1'});
  await expect(change(id,'transition',data,true,[],preview.token)).rejects.toThrow(/changed since the preview/);
  expect(await stages(id)).toHaveLength(1);
  const done=await apply(id,'transition',data,[x]);expect(done.moved).toBe(2);
  expect([await phase(burned),await phase(x),await phase(y),await phase(z)]).toEqual([{stage:'phase_1',status:'auto'},{stage:'phase_1',status:'manual'},{stage:'breached',status:'auto'},{stage:'breached',status:'auto'}]);
  await apply(id,'undo',{});
  expect((await phase(y))).toEqual({stage:'phase_1',status:'auto'});
  expect((await stages(id))[0]).toMatchObject({ended_at:null,ends_at:null,ended_by_trade_id:null});
  expect((await h.db.query<{action:string}>('select action from public.phase_changes where account_id=$1 order by created_at',[id])).rows.map(r=>r.action)).toEqual(['transition','undo']);
  // Deleting the boundary trade keeps the boundary; deleting the account still works.
  await apply(id,'transition',data);await h.db.query('delete from public.trades where id=$1',[burned]);
  expect((await stages(id))[1]).toMatchObject({started_after_trade_id:null,started_at:'2026-12-10 10:01:00'});
  await h.db.query('delete from public.trading_accounts where id=$1',[id]);
  expect((await h.db.query('select 1 from public.trades where id=$1',[y])).rows).toHaveLength(0);
 }));
 test('a trade dated after it was saved is marked',async()=>h.asUser(a,async()=>{
  const id=await account('Future');await h.db.query('update public.account_stages set started_at=$2 where account_id=$1',[id,'2026-12-01 00:00']);
  await trade(id,'2099-01-01','10:00',{duration:'1'});
  expect((await change(id,'transition',stage({stage:'phase_2',startedAt:'2026-12-10 10:00'}))).moves[0].futureDated).toBe(true);
 }));
});

test('imports keep the closing time to the second and can still be undone',async()=>h.asUser(a,async()=>{
 const id=await account('Import');
 await h.db.query('update public.account_stages set started_at=$2 where account_id=$1',[id,'2026-12-01 00:00']);
 const job=(await h.db.query<{id:string}>(`insert into public.import_jobs(user_id,account_id,source,file_name,status) values($1,$2,'csv','t.csv','ready') returning id`,[a,id])).rows[0].id;
 await h.db.query(`insert into public.import_rows(job_id,user_id,row_index,raw,status,mapped) values($1,$2,1,'{}','ready',$3::jsonb)`,[job,a,JSON.stringify({shared:{date:'2026-12-10',tradeTime:'10:00:05',duration:'3',closedAt:'2026-12-10 10:02:47'},executions:[{accountId:id,grossPnl:'5'}]})]);
 await h.db.query('select commit_import_batch($1)',[job]);
 const row=(await h.db.query<Row>('select "closedAt","phaseStatus",version from public.trades where "accountId"=$1',[id])).rows[0];
 expect(iso(row.closedAt)).toBe('2026-12-10T16:02:47.000Z');expect(row).toMatchObject({phaseStatus:'auto',version:1});
 await h.db.query('select undo_import_batch($1)',[job]);
 expect((await h.db.query('select 1 from public.trades where "accountId"=$1',[id])).rows).toHaveLength(0);
}));

test('another user cannot preview, move or read phase data',async()=>h.asUser(b,async()=>{
 await expect(change(ids.old,'undo',{})).rejects.toThrow(/Account not found/);
 await expect(h.db.query('select move_trade_to_phase($1,$2)',[ids.oldExact,ids.oldExact])).rejects.toThrow(/Operation not found/);
 expect((await h.db.query('select * from public.phase_changes')).rows).toHaveLength(0);
 await expect(h.db.query('insert into public.phase_changes(user_id,account_id,action) values($1,$2,\'move\')',[a,ids.old])).rejects.toThrow(/row-level/);
}));
