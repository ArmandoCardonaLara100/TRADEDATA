import {describe,expect,test,vi} from 'vitest';
vi.mock('server-only',()=>({}));
vi.mock('@/lib/supabase/server',()=>({supabaseServer:async()=>{throw new Error('not used');}}));
import {attachImportImages} from '@/lib/server/repository';

const U='11111111-1111-4111-8111-111111111111',JOB='33333333-3333-4333-8333-333333333333';
type Row={job_id:string;user_id:string;row_index:number;trade_id:string|null;raw:Record<string,unknown>};
/** Just enough of the Supabase client for attaching screenshots. */
function fakeDb(rows:Row[],trades:Record<string,{evidencePath:string;additionalEvidencePaths:string[]}>,files:Record<string,Uint8Array>){
 const calls:string[]=[];
 const query=(table:string)=>{
  const f:{eq:[string,unknown][];notNull?:string;range?:[number,number];patch?:Record<string,unknown>}={eq:[]};
  const result=()=>{
   if(table==='import_rows'){const list=rows.filter(r=>f.eq.every(([k,v])=>(r as unknown as Record<string,unknown>)[k]===v)&&(!f.notNull||(r as unknown as Record<string,unknown>)[f.notNull]!==null));
    if(f.patch){list.forEach(r=>Object.assign(r,f.patch));return {data:null,error:null};}
    return {data:f.range?list.slice(f.range[0],f.range[1]+1):list,error:null};}
   const id=f.eq.find(([k])=>k==='id')?.[1] as string;return {data:trades[id]??null,error:null};
  };
  const q={select:()=>q,update:(p:Record<string,unknown>)=>{f.patch=p;return q;},eq:(k:string,v:unknown)=>{f.eq.push([k,v]);return q;},not:(k:string)=>{f.notNull=k;return q;},order:()=>q,
   range:(a:number,b:number)=>{f.range=[a,b];return q;},maybeSingle:()=>Promise.resolve(result()),then:(res:(v:unknown)=>void)=>Promise.resolve(result()).then(res)};
  return q;
 };
 const db={from:query,
  storage:{from:(bucket:string)=>({
   download:async(path:string)=>{calls.push(`download ${bucket} ${path}`);const b=files[`${bucket}/${path}`];return b?{data:new Blob([b as BlobPart]),error:null}:{data:null,error:{message:'missing'}};},
   upload:async(path:string,b:Uint8Array)=>{calls.push(`upload ${bucket} ${path.replace(/[0-9a-f-]{36}\.jpg$/,'<uuid>.jpg')}`);files[`${bucket}/${path}`]=b;return {error:null};},
   remove:async(paths:string[])=>{calls.push(`remove ${bucket} ${paths.join(',')}`);paths.forEach(p=>delete files[`${bucket}/${p}`]);return {error:null};},
  })},
  rpc:async(name:string,a:{p_trade_id:string;p_slot:number;p_path:string})=>{calls.push(`${name} slot ${a.p_slot}`);const t=trades[a.p_trade_id];if(a.p_slot===1)t.evidencePath=a.p_path;else t.additionalEvidencePaths[a.p_slot-2]=a.p_path;return {data:'',error:null};},
 };
 return {db:db as never,calls};
}
const img=new Uint8Array([0xff,0xd8,0xff,0xe0]);

describe('attaching imported screenshots',()=>{
 test('images go to free evidence slots of the new trade; waiting copies are removed; nothing is attached twice',async()=>{
  const rows:Row[]=[
   {job_id:JOB,user_id:U,row_index:0,trade_id:'t1',raw:{c:[],images:[`${U}/${JOB}/images/0-0.jpg`,`${U}/${JOB}/images/0-1.jpg`]}},
   {job_id:JOB,user_id:U,row_index:1,trade_id:'t2',raw:{c:[]}},
   {job_id:JOB,user_id:U,row_index:2,trade_id:null,raw:{c:[],images:[`${U}/${JOB}/images/2-0.jpg`]}},
  ];
  // Trade 1 already has a screenshot in slot 1 (never overwritten).
  const trades={t1:{evidencePath:'existing.jpg',additionalEvidencePaths:['','','']},t2:{evidencePath:'',additionalEvidencePaths:['','','']}};
  const files={[`journal-imports/${U}/${JOB}/images/0-0.jpg`]:img,[`journal-imports/${U}/${JOB}/images/0-1.jpg`]:img,[`journal-imports/${U}/${JOB}/images/2-0.jpg`]:img};
  const {db,calls}=fakeDb(rows,trades,files);
  expect(await attachImportImages(db,U,JOB,Date.now()+10000)).toBe(0);
  expect(calls).toEqual([
   `download journal-imports ${U}/${JOB}/images/0-0.jpg`,`upload trade-evidence ${U}/t1/2-<uuid>.jpg`,'set_trade_evidence_path slot 2',
   `download journal-imports ${U}/${JOB}/images/0-1.jpg`,`upload trade-evidence ${U}/t1/3-<uuid>.jpg`,'set_trade_evidence_path slot 3',
   `remove journal-imports ${U}/${JOB}/images/0-0.jpg,${U}/${JOB}/images/0-1.jpg`,
  ]);
  expect(trades.t1.evidencePath).toBe('existing.jpg');
  expect(trades.t1.additionalEvidencePaths.slice(0,2).every(p=>p.startsWith(`${U}/t1/`))).toBe(true);
  expect((rows[0].raw.attached as string[])).toHaveLength(2);
  // The row without a trade yet waits; running again attaches nothing new.
  const again=fakeDb(rows,trades,files);
  expect(await attachImportImages(again.db,U,JOB,Date.now()+10000)).toBe(0);
  expect(again.calls).toEqual([]);
 });
 test('when time runs out, the rest is reported as pending for the next call',async()=>{
  const rows:Row[]=[{job_id:JOB,user_id:U,row_index:0,trade_id:'t1',raw:{c:[],images:['a.jpg']}}];
  const {db,calls}=fakeDb(rows,{t1:{evidencePath:'',additionalEvidencePaths:['','','']}},{});
  expect(await attachImportImages(db,U,JOB,Date.now()-1)).toBe(1);
  expect(calls).toEqual([]);
 });
});
