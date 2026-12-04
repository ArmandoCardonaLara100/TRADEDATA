import {afterAll,beforeAll,expect,test} from 'vitest';
import {createSupabaseHarness} from './supabase-harness';

const a='11111111-1111-4111-8111-111111111111';
let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
beforeAll(async()=>{h=await createSupabaseHarness([a]);await h.migrate(()=>true);});
afterAll(()=>h.db.close());

test('events are readable by users but only writable by trusted server code',async()=>{
 await h.db.query(`insert into public.economic_events(id,provider,starts_at,currency,event,impact) values('fmp:1','fmp','2026-12-04 13:30Z','USD','Nonfarm Payrolls','high')`);
 await h.asUser(a,async()=>{
  expect((await h.db.query('select event from public.economic_events')).rows).toEqual([{event:'Nonfarm Payrolls'}]);
  await expect(h.db.query(`insert into public.economic_events(id,provider,starts_at,event,impact) values('x:1','x',now(),'Fake','high')`)).rejects.toThrow(/permission denied/);
  await expect(h.db.query(`update public.economic_events set actual='999K'`)).rejects.toThrow(/permission denied/);
  await expect(h.db.query('select * from public.economic_calendar_fetches')).rejects.toThrow(/permission denied/);
 });
});
test('timezone is stored per user and validated',async()=>{
 await h.asUser(a,async()=>{
  await h.db.query(`insert into public.preferences(user_id,timezone) values($1,'America/Mexico_City')`,[a]);
  await expect(h.db.query(`update public.preferences set timezone='x; drop table' where user_id=$1`,[a])).rejects.toThrow(/check/);
 });
});
