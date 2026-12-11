import {afterAll,beforeAll,describe,expect,test} from 'vitest';
import {createSupabaseHarness} from './supabase-harness';

const MIGRATION='20261217120000_onboarding_tour_events.sql';
const a='11111111-1111-4111-8111-111111111111';
let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
const record=(feature:string,event:string,metadata:Record<string,unknown>={})=>h.db.query('select public.record_analytics_event($1,$2,$3::jsonb)',[feature,event,JSON.stringify(metadata)]);
let before:unknown[];

beforeAll(async()=>{
 h=await createSupabaseHarness([a]);
 await h.migrate(file=>file<MIGRATION);
 await h.asUser(a,async()=>{await record('trading_journal','import_completed');await record('monte_carlo','simulation_run',{simulation_size:500});});
 before=(await h.db.query('select feature,event_name,metadata from public.analytics_events order by id')).rows;
 await h.migrate(file=>file===MIGRATION);
},120_000);
afterAll(async()=>{await h?.db.close();});

describe('onboarding tour events',()=>{
 test('existing events are kept and still accepted',async()=>{
  expect((await h.db.query('select feature,event_name,metadata from public.analytics_events order by id')).rows).toEqual(before);
  await h.asUser(a,async()=>{await record('monte_carlo','simulation_run',{simulation_size:10});await record('news','news_filter_changed',{filter_name:'currency'});});
 });
 test('tour events with the tour and step are recorded',async()=>{
  await h.asUser(a,async()=>{
   for(const e of ['tour_started','tour_completed'])await record('onboarding',e,{tour_key:'full'});
   for(const e of ['tour_step_viewed','tour_skipped','tour_import_clicked','tour_target_missing'])await record('onboarding',e,{tour_key:'full',tour_step:3});
  });
  expect((await h.db.query<{n:number}>("select count(*)::int n from public.analytics_events where feature='onboarding'")).rows[0].n).toBe(6);
 });
 test('anything else is refused',async()=>{
  await h.asUser(a,async()=>{
   await expect(record('onboarding','journal_viewed')).rejects.toThrow();
   await expect(record('onboarding','tour_started',{tour_key:'Full Tour!'})).rejects.toThrow();
   await expect(record('onboarding','tour_step_viewed',{tour_key:'full',tour_step:1.5})).rejects.toThrow();
   await expect(record('onboarding','tour_step_viewed',{tour_key:'full',tour_step:99})).rejects.toThrow();
   await expect(record('statistics','statistics_viewed',{tour_key:'full'})).rejects.toThrow();
   await expect(record('onboarding','tour_started',{email:'x'})).rejects.toThrow();
  });
 });
});
