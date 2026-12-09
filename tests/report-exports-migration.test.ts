import {afterAll,beforeAll,describe,expect,test} from 'vitest';
import {createSupabaseHarness} from './supabase-harness';

const MIGRATION='20261213120000_report_exports.sql';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
let id='';

beforeAll(async()=>{h=await createSupabaseHarness([a,b]);await h.migrate(file=>file<=MIGRATION);},120_000);
afterAll(async()=>{await h?.db.close();});

describe('report exports migration',()=>{
 test('a user creates a pending export with only a file name',async()=>{
  await h.asUser(a,async()=>{
   id=(await h.db.query<{id:string}>("insert into public.report_exports(file_name) values('TradeData_Sep09-Dec08_2026.pdf') returning id")).rows[0].id;
   expect((await h.db.query('select user_id,status,path,pages from public.report_exports where id=$1',[id])).rows).toEqual([{user_id:a,status:'pending',path:'',pages:null}]);
   // Status and path cannot be written directly.
   await expect(h.db.query("insert into public.report_exports(file_name,status) values('TradeData_x.pdf','ready')")).rejects.toThrow();
   await expect(h.db.query("update public.report_exports set status='ready' where id=$1",[id])).rejects.toThrow();
   await expect(h.db.query("insert into public.report_exports(file_name) values('../../evil.pdf')")).rejects.toThrow();
  });
 });
 test('another user cannot see or finish it',async()=>{
  await h.asUser(b,async()=>{
   expect((await h.db.query('select * from public.report_exports where id=$1',[id])).rows).toEqual([]);
   await h.db.query('select public.finish_report_export($1,true,10,1000)',[id]);
   expect((await h.db.query<{n:number}>("select count(*)::int n from public.notifications where payload->>'kind'='report_ready'")).rows[0].n).toBe(0);
  });
  await h.asUser(a,async()=>{expect((await h.db.query<{status:string}>('select status from public.report_exports where id=$1',[id])).rows[0].status).toBe('pending');});
 });
 test('finishing marks it ready once and sends one notification with the download link',async()=>{
  await h.asUser(a,async()=>{
   await h.db.query('select public.finish_report_export($1,true,63,204800)',[id]);
   await h.db.query('select public.finish_report_export($1,true,99,1)',[id]);
   expect((await h.db.query('select status,path,pages,bytes::int from public.report_exports where id=$1',[id])).rows).toEqual([{status:'ready',path:`${a}/${id}.pdf`,pages:63,bytes:204800}]);
   const n=(await h.db.query<{type:string;link:string;payload:{kind:string;pages:number;fileName:string}}>("select type,link,payload from public.notifications where payload->>'kind'='report_ready'")).rows;
   expect(n).toEqual([{type:'platform',link:`/api/report/exports/${id}`,payload:{kind:'report_ready',pages:63,fileName:'TradeData_Sep09-Dec08_2026.pdf'}}]);
  });
 });
 test('a failed export sends no notification',async()=>{
  await h.asUser(a,async()=>{
   const other=(await h.db.query<{id:string}>("insert into public.report_exports(file_name) values('TradeData_Jan01-Jan31_2026.pdf') returning id")).rows[0].id;
   await h.db.query('select public.finish_report_export($1,false,0,0)',[other]);
   expect((await h.db.query('select status,path from public.report_exports where id=$1',[other])).rows).toEqual([{status:'failed',path:''}]);
   expect((await h.db.query<{n:number}>("select count(*)::int n from public.notifications where payload->>'kind'='report_ready'")).rows[0].n).toBe(1);
  });
 });
 test('the file bucket is private and PDF-only',async()=>{
  expect((await h.db.query("select public,file_size_limit,allowed_mime_types from storage.buckets where id='report-exports'")).rows).toEqual([{public:false,file_size_limit:52428800,allowed_mime_types:['application/pdf']}]);
 });
});
