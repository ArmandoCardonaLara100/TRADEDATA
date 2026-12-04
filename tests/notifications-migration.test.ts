import {afterAll,beforeAll,describe,expect,test} from 'vitest';
import {createSupabaseHarness} from './supabase-harness';

const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
const ids:Record<string,string>={};
const run=async(now:string)=>(await h.db.query<{run_notification_jobs:number}>('select public.run_notification_jobs($1::timestamptz)',[now])).rows[0].run_notification_jobs;
const kinds=async(user:string)=>(await h.db.query<{kind:string}>(`select coalesce(payload->>'kind',type) kind from public.notifications where user_id=$1 order by created_at,kind`,[user])).rows.map(r=>r.kind);

beforeAll(async()=>{
 h=await createSupabaseHarness([a,b]);
 await h.migrate(()=>true);
 for(const [user,name] of [[a,'A'],[b,'B']] as const){
  await h.asUser(user,async()=>{ids[name]=(await h.db.query<{save_trading_account:string}>('select save_trading_account($1::jsonb)',[JSON.stringify({name,currency:'USD',initialBalance:'5000',breakEvenBand:'15',accountType:'demo',currentPhase:null,rules:[]})])).rows[0].save_trading_account;
   await h.db.query(`insert into public.preferences(user_id,timezone) values($1,$2)`,[user,user===a?'America/Mexico_City':'Europe/Madrid']);});
 }
});
afterAll(()=>h.db.close());

describe('reminders by local time',()=>{
 test('journal reminder 30 minutes after the last trade of the day when notes are missing, once',async()=>{
  await h.asUser(a,async()=>{await h.db.query('select save_trade($1::jsonb)',[JSON.stringify({accountId:ids.A,date:'2026-12-03',symbol:'GBPUSD',grossPnl:'50'})]);});
  await h.db.query(`update public.trades set created_at='2026-12-03T20:00:00Z' where user_id=$1`,[a]); // 14:00 in Mexico City
  await run('2026-12-03T20:20:00Z');
  expect(await kinds(a)).toEqual([]);
  await run('2026-12-03T20:35:00Z');await run('2026-12-03T20:40:00Z');
  expect(await kinds(a)).toEqual(['journal']);
 });
 test('premarket on a weekday from 06:30 local unless a session already started',async()=>{
  await run('2026-12-03T12:20:00Z'); // 06:20 in Mexico City
  expect((await kinds(a)).filter(k=>k==='premarket')).toHaveLength(0);
  await run('2026-12-03T12:40:00Z'); // 06:40
  expect((await kinds(a)).filter(k=>k==='premarket')).toHaveLength(1);
  // B is in Madrid: 13:40 there is outside the 3-hour window.
  expect((await kinds(b)).filter(k=>k==='premarket')).toHaveLength(0);
  await h.db.query(`insert into public.trading_sessions(user_id,local_date) values($1,'2026-12-04')`,[a]);
  await run('2026-12-04T12:40:00Z');
  expect((await kinds(a)).filter(k=>k==='premarket')).toHaveLength(1);
 });
 test('weekly recap on Friday from 16:00 local with the week\'s numbers',async()=>{
  await run('2026-12-04T21:50:00Z'); // Friday 15:50 local
  expect((await kinds(a)).includes('weekly_recap')).toBe(false);
  await run('2026-12-04T22:05:00Z');
  const recap=(await h.db.query<{payload:{ideas:number;net:string}}>(`select payload from public.notifications where user_id=$1 and payload->>'kind'='weekly_recap'`,[a])).rows[0];
  expect(recap.payload).toMatchObject({ideas:1,net:'50.00'});
 });
 test('high-impact news on my currencies, 15 minutes before, once; disabled kinds stay quiet',async()=>{
  await h.db.query(`insert into public.economic_events(id,provider,starts_at,currency,event,impact) values('fmp:nfp','fmp','2026-12-04T13:30:00Z','USD','Nonfarm Payrolls','high'),('fmp:cad','fmp','2026-12-04T13:30:00Z','CAD','Employment Change','high')`);
  await run('2026-12-04T13:10:00Z');
  expect((await kinds(a)).filter(k=>k==='news')).toHaveLength(0);
  await run('2026-12-04T13:16:00Z');await run('2026-12-04T13:21:00Z');
  expect((await h.db.query(`select payload->>'currency' c from public.notifications where user_id=$1 and type='news_alert'`,[a])).rows).toEqual([{c:'USD'}]);
  expect((await kinds(b)).filter(k=>k==='news')).toHaveLength(0); // B never traded USD instruments
  await h.asUser(a,async()=>{await h.db.query(`insert into public.notification_preferences(user_id,kind,enabled) values($1,'journal',false)`,[a]);});
  await h.asUser(a,async()=>{await h.db.query('select save_trade($1::jsonb)',[JSON.stringify({accountId:ids.A,date:'2026-12-07',symbol:'GBPUSD',grossPnl:'5'})]);});
  await h.db.query(`update public.trades set created_at='2026-12-07T15:00:00Z' where date='2026-12-07'`);
  await run('2026-12-07T16:00:00Z');
  expect((await kinds(a)).filter(k=>k==='journal')).toHaveLength(1);
 });
});

describe('row-level security',()=>{
 test('users read, mark and delete only their own; they can only create risk alerts about their own accounts',async()=>{
  await h.asUser(b,async()=>{
   expect((await h.db.query('select * from public.notifications')).rows).toHaveLength(0);
   expect((await h.db.query<{mark_notifications_read:number}>('select public.mark_notifications_read()')).rows[0].mark_notifications_read).toBe(0);
   await expect(h.db.query(`insert into public.notifications(user_id,type) values($1,'reminder')`,[b])).rejects.toThrow(/row-level/);
   await expect(h.db.query(`insert into public.notifications(user_id,type) values($1,'risk_alert')`,[a])).rejects.toThrow(/row-level/);
   await expect(h.db.query('select public.create_own_risk_alert($1::jsonb,$2)',[JSON.stringify({accountId:ids.A}),'x'])).rejects.toThrow(/Account not found/);
   expect((await h.db.query<{notification_enabled:boolean}>(`select public.notification_enabled($1,'news')`,[a])).rows[0].notification_enabled).toBe(false);
   expect((await h.db.query<{create_own_risk_alert:boolean}>('select public.create_own_risk_alert($1::jsonb,$2)',[JSON.stringify({accountId:ids.B,usedPct:72}),'stage:2026-12-04:70'])).rows[0].create_own_risk_alert).toBe(true);
   expect((await h.db.query<{create_own_risk_alert:boolean}>('select public.create_own_risk_alert($1::jsonb,$2)',[JSON.stringify({accountId:ids.B,usedPct:75}),'stage:2026-12-04:70'])).rows[0].create_own_risk_alert).toBe(false);
   await expect(h.db.query(`update public.notifications set payload='{}'`)).rejects.toThrow(/permission denied/);
   await expect(h.db.query('select public.run_notification_jobs()')).rejects.toThrow(/permission denied/);
  });
  await h.asUser(a,async()=>{
   const before=(await h.db.query<{n:number}>('select count(*)::int n from public.notifications where read_at is null')).rows[0].n;
   expect((await h.db.query<{mark_notifications_read:number}>('select public.mark_notifications_read()')).rows[0].mark_notifications_read).toBe(before);
   expect((await h.db.query('select * from public.notifications where user_id<>$1',[a])).rows).toHaveLength(0);
  });
 });
});
