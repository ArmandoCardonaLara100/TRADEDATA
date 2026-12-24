import {beforeEach,describe,expect,test,vi} from 'vitest';
vi.mock('server-only',()=>({}));

/**
 * Part 2 (Dec 23): the server side of Community Step 11 with stand-ins for Supabase. The rules themselves are
 * tested on the real migrations (tests/community-step11.test.ts); here: what the server does around them.
 */
const state={rpc:[] as {name:string;args:Record<string,unknown>}[],rpcResult:{} as Record<string,{data?:unknown;error?:{code:string;message:string}|null}>,uploaded:[] as string[],removed:[] as string[],
 shares:[] as Record<string,unknown>[],trades:[] as Record<string,unknown>[],accounts:[] as Record<string,unknown>[]};
const rpc=async(name:string,args:Record<string,unknown>)=>{state.rpc.push({name,args});const r=state.rpcResult[name]??{data:null,error:null};return {data:r.data??null,error:r.error??null};};
vi.mock('@/lib/supabase/server',()=>({supabaseServer:async()=>({rpc})}));
const table=(name:string)=>{const rows=name==='trade_shares'?state.shares:name==='trades'?state.trades:state.accounts;let ids:unknown[]=[];
 const chain={select:()=>chain,in:(_c:string,v:unknown[])=>{ids=v;return chain;},then:(ok:(v:{data:unknown[];error:null})=>void)=>ok({data:rows.filter(r=>ids.includes(r.id)),error:null})};return chain;};
vi.mock('@/lib/server/supabase-admin',()=>({supabaseAdmin:()=>({from:table,rpc,storage:{from:()=>({
 upload:async(path:string)=>{state.uploaded.push(path);return {error:null};},remove:async(paths:string[])=>{state.removed.push(...paths);return {error:null};},download:async()=>({data:new Blob(['x']),error:null})})}})}));
const hub=await import('@/lib/server/community-hub');
const {HttpError}=await import('@/lib/server/http');
const PNG=new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,0]),GIF=new Uint8Array([71,73,70,56,57,97,0,0]);
const file=(bytes:Uint8Array,type:string,size?:number)=>{const f=new File([bytes as BlobPart],'x',{type});if(size)Object.defineProperty(f,'size',{value:size});return f;};
const form=(fields:Record<string,string>,images:File[]=[],key='images')=>{const f=new FormData();for(const [k,v] of Object.entries(fields))f.set(k,v);images.forEach(i=>f.append(key,i));return f;};
beforeEach(()=>{state.rpc=[];state.rpcResult={community_status:{data:{beta:true}}};state.uploaded=[];state.removed=[];state.shares=[];state.trades=[];state.accounts=[];});

describe('beta gate on the server',()=>{
 test('a COMMUNITY_BETA answer from the database becomes a plain 404 (no hint)',async()=>{
  state.rpcResult.community_directory={error:{code:'42501',message:'COMMUNITY_BETA: Not found'}};
  await expect(hub.directory('')).rejects.toMatchObject({status:404,message:'Not found.'});
  state.rpcResult.community_status={data:{beta:false}};expect(await hub.hasCommunityBeta()).toBe(false);
  await expect(hub.requireCommunityBeta()).rejects.toBeInstanceOf(HttpError);
 });
 test('limits become 429 with their code; other gates 403',async()=>{
  state.rpcResult.create_community_post={error:{code:'42501',message:'COMMUNITY_LIMIT_NEW: New accounts can publish 3 posts or threads a day.'}};
  await expect(hub.createPost('u1',form({slug:'oro',kind:'post',body:'hola'}))).rejects.toMatchObject({status:429,code:'COMMUNITY_LIMIT_NEW'});
  state.rpcResult.create_community_post={error:{code:'42501',message:'COMMUNITY_NEWLINK: New accounts cannot publish links yet.'}};
  await expect(hub.createPost('u1',form({slug:'oro',kind:'post',body:'www.x.com'}))).rejects.toMatchObject({status:403,code:'COMMUNITY_NEWLINK'});
 });
 test('without the beta nothing is uploaded',async()=>{
  state.rpcResult.community_status={data:{beta:false}};
  await expect(hub.createPost('u1',form({slug:'oro',kind:'post',body:'hola'},[file(PNG,'image/png')]))).rejects.toMatchObject({status:404});
  expect(state.uploaded).toEqual([]);
 });
});

describe('images',()=>{
 test('PNG/JPEG/WebP by their bytes, at most 4 MB, at most 4 per post and 1 per comment; stored under the author’s folder',async()=>{
  state.rpcResult.create_community_post={data:{id:'p1',state:'visible'}};
  await hub.createPost('u1',form({slug:'oro',kind:'post',body:'hola'},[file(PNG,'image/png'),file(PNG,'image/png')]));
  expect(state.uploaded).toHaveLength(2);expect(state.uploaded.every(p=>/^u1\/[0-9a-f-]{36}\.png$/.test(p))).toBe(true);
  expect(state.rpc.find(r=>r.name==='create_community_post')!.args.p_images).toEqual(state.uploaded);
  await expect(hub.createPost('u1',form({slug:'oro',kind:'post',body:'x'},[file(GIF,'image/gif')]))).rejects.toMatchObject({status:415});
  await expect(hub.createPost('u1',form({slug:'oro',kind:'post',body:'x'},[file(GIF,'image/png')]))).rejects.toMatchObject({status:415});   // wrong bytes for the type
  await expect(hub.createPost('u1',form({slug:'oro',kind:'post',body:'x'},[file(PNG,'image/png',5*1024*1024)]))).rejects.toMatchObject({status:413});
  await expect(hub.createPost('u1',form({slug:'oro',kind:'post',body:'x'},Array.from({length:5},()=>file(PNG,'image/png'))))).rejects.toMatchObject({status:422});
  await expect(hub.createComment('u1','00000000-0000-4000-8000-000000000001',form({body:'x'},[file(PNG,'image/png'),file(PNG,'image/png')],'image'))).rejects.toMatchObject({status:422});
 });
 test('if the database refuses the post, the uploaded images are removed',async()=>{
  state.rpcResult.create_community_post={error:{code:'42501',message:'COMMUNITY_MEMBER: Join the community to publish in it.'}};
  await expect(hub.createPost('u1',form({slug:'oro',kind:'post',body:'hola'},[file(PNG,'image/png')]))).rejects.toMatchObject({code:'COMMUNITY_MEMBER'});
  expect(state.removed).toEqual(state.uploaded);expect(state.uploaded).toHaveLength(1);
 });
 test('threads have text only; posts up to 2,000 characters',async()=>{
  await expect(hub.createPost('u1',form({slug:'oro',kind:'thread',title:'Tema',tag:'question',body:'x'},[file(PNG,'image/png')]))).rejects.toMatchObject({status:422});
  await expect(hub.createPost('u1',form({slug:'oro',kind:'post',body:'x'.repeat(2001)}))).rejects.toMatchObject({status:422});
 });
 test('an image is served only when the database gives its path for this viewer',async()=>{
  state.rpcResult.community_media_path={data:null};expect(await hub.media('post','00000000-0000-4000-8000-000000000001',1,'v')).toBeNull();
  state.rpcResult.community_media_path={data:'u1/a.png'};expect(await hub.media('post','00000000-0000-4000-8000-000000000001',1,'v')).not.toBeNull();
  expect(await hub.media('post','not-a-uuid',1,'v')).toBeNull();expect(await hub.media('other','00000000-0000-4000-8000-000000000001',1,'v')).toBeNull();expect(await hub.media('post','00000000-0000-4000-8000-000000000001',5,'v')).toBeNull();
 });
});

describe('cards in posts',()=>{
 const author={id:'a',name:'Ana',username:'ana',verified:false,avatar:null};
 const post=(card:{shareId:string;access:string}|null)=>({id:'p',kind:'post',createdAt:'2026-12-23T10:00:00Z',title:null,body:'x',tag:null,state:'visible',mine:false,community:{slug:'oro',icon:'coins',nameEs:'Oro',nameEn:'Gold'},author,images:0,card,useful:0,reacted:false,comments:0,resolved:false,usefulCommentId:null});
 beforeEach(()=>{
  state.shares=[{id:'s1',trade_id:'t1',user_id:'owner',show_amounts:false,note:'Retesteo'},{id:'s2',trade_id:'t1',user_id:'owner',show_amounts:true,note:''}];
  state.trades=[{id:'t1',accountId:'acc',date:'2026-12-20',symbol:'XAUUSD',riskPercent:'0.01',pnl:'250.00',commission:'0',direction:'long',entryPrice:null,stopPrice:null,lots:null,pointValue:null}];
  state.accounts=[{id:'acc',currency:'USD',breakEvenBand:'5',initialBalance:'10000',defaultRiskPercent:'0.01'}];
 });
 test('R and % of the account always; money only when the owner shows it; no access → unavailable',async()=>{
  state.rpcResult.community_feed={data:[post({shareId:'s1',access:'public'}),post({shareId:'s2',access:'friend'}),post({shareId:'s1',access:'none'}),post(null)]};
  const {items}=await hub.feed({scope:'community',slug:'oro'},'viewer');
  expect(items[0].card).toMatchObject({available:true,symbol:'XAUUSD',realizedR:2.5,resultPct:2.5,result:null});expect(JSON.stringify(items[0].card)).not.toContain('250');
  expect(items[1].card).toMatchObject({available:true,result:'250.00'});
  expect(items[2].card).toEqual({shareId:'s1',available:false});expect(items[3].card).toBeNull();
 });
 test('pagination: newest-first pages continue from the last item; Destacados by offset',async()=>{
  state.rpcResult.community_feed={data:Array.from({length:20},(_,i)=>({...post(null),id:`p${i}`,createdAt:`2026-12-23T10:${String(59-i).padStart(2,'0')}:00Z`}))};
  expect((await hub.feed({scope:'home'},'v')).next).toEqual({before:'2026-12-23T10:40:00Z',beforeId:'p19'});
  expect((await hub.feed({scope:'home',sort:'top',offset:'20'},'v')).next).toEqual({offset:40});
  state.rpcResult.community_feed={data:[post(null)]};expect((await hub.feed({scope:'home'},'v')).next).toBeNull();
  await expect(hub.feed({scope:'community'},'v')).rejects.toMatchObject({status:422});
 });
});
