import {createHash} from 'node:crypto';
import {beforeEach,describe,expect,test,vi} from 'vitest';
vi.mock('server-only',()=>({}));

/**
 * Part 0 (Dec 23): the share API (/api/trades/[id]/share) only hands out a link for "Público" cards and
 * replaces the link's key when a card leaves "Público". The database repeats the rule (tests/share-link-visibility).
 * Here: the real route handlers with an in-memory stand-in for the signed-in Supabase client.
 */
const OWNER='owner-1',TRADE='11111111-1111-4111-8111-111111111111';
type Row={trade_id:string;user_id:string;token_hash:string;enabled:boolean;visibility:string;show_amounts:boolean;show_screenshot:boolean;note:string|null;moderation_status:string};
const store={share:null as Row|null,user:OWNER as string|null};
function from(table:string){
 const filters:Record<string,unknown>={};let patch:Partial<Row>|null=null;
 const match=()=>{const r=store.share;if(!r)return null;for(const [k,v] of Object.entries(filters))if((r as unknown as Record<string,unknown>)[k]!==v)return null;return r;};
 const finish=()=>{
  if(table==='trades')return filters.id===TRADE&&filters.user_id===OWNER?{id:TRADE}:null;
  const r=match();if(r&&patch)Object.assign(r,patch);return r?{...r}:null;
 };
 const chain={
  select:()=>chain,eq:(k:string,v:unknown)=>{filters[k]=v;return chain;},
  update:(p:Partial<Row>)=>{patch=p;return chain;},
  upsert:(p:Row)=>{store.share={...(store.share??{}),...p,moderation_status:store.share?.moderation_status??'visible'};filters.trade_id=p.trade_id;return chain;},
  maybeSingle:async()=>({data:finish(),error:null}),single:async()=>({data:finish(),error:null}),
  then:(ok:(v:{error:null})=>void)=>{finish();ok({error:null});},
 };
 return chain;
}
vi.mock('@/lib/supabase/server',()=>({supabaseServer:async()=>({from})}));
vi.mock('@/lib/server/http',async()=>{const real=await vi.importActual<typeof import('@/lib/server/http')>('@/lib/server/http');
 return {...real,requireUser:async()=>{if(!store.user)throw new real.HttpError(401,'Sign in to continue.');return {id:store.user};},verifyOrigin:()=>{}};});
vi.mock('@/lib/server/analytics',()=>({recordAnalyticsEvent:async()=>{}}));
vi.mock('next/server',()=>({after:()=>{}}));
vi.mock('@/lib/server/app-url',()=>({appUrl:()=>'https://www.tradingdata.tech'}));
const route=await import('@/app/api/trades/[id]/share/route');

const ctx={params:Promise.resolve({id:TRADE})};
const call=async(method:'GET'|'POST'|'PATCH'|'DELETE',body?:unknown)=>{
 const request=new Request(`https://www.tradingdata.tech/api/trades/${TRADE}/share`,{method,...(body?{body:JSON.stringify(body),headers:{'content-type':'application/json'}}:{})});
 const res=await route[method](request,ctx);return {status:res.status,json:await res.json() as {url?:string;enabled:boolean;hasLink:boolean;visibility:string}};
};
const settings=(visibility:string)=>({visibility,showAmounts:false,showScreenshot:true,note:''});
const tokenIn=(url:string)=>url.split('/share/')[1];
const sha=(t:string)=>createHash('sha256').update(t).digest('hex');
beforeEach(()=>{store.share=null;store.user=OWNER;});

describe('share API: a public link only for "Público"',()=>{
 test('opening the dialog (GET) creates nothing',async()=>{
  const r=await call('GET');expect(r.json.enabled).toBe(false);expect(r.json.url).toBeUndefined();expect(store.share).toBeNull();
 });
 test('saving a "Solo yo" or "Amigos" card returns no link',async()=>{
  for(const v of ['private','friends']){store.share=null;const r=await call('POST',settings(v));
   expect(r.status).toBe(201);expect(r.json.url).toBeUndefined();expect(r.json.hasLink).toBe(false);expect(r.json.enabled).toBe(true);}
 });
 test('saving a "Público" card returns a link whose key is stored',async()=>{
  const r=await call('POST',settings('public'));expect(r.json.hasLink).toBe(true);
  expect(r.json.url).toMatch(/^https:\/\/www\.tradingdata\.tech\/share\/[A-Za-z0-9_-]{43}$/);
  expect(store.share!.token_hash).toBe(sha(tokenIn(r.json.url!)));
 });
 test('Público → Solo yo replaces the key; back to Público issues a different link',async()=>{
  const first=await call('POST',settings('public')),oldHash=sha(tokenIn(first.json.url!));
  const priv=await call('PATCH',settings('private'));expect(priv.json.url).toBeUndefined();expect(priv.json.hasLink).toBe(false);
  expect(store.share!.token_hash).not.toBe(oldHash);
  const again=await call('PATCH',settings('public'));expect(again.json.url).toBeDefined();
  expect(tokenIn(again.json.url!)).not.toBe(tokenIn(first.json.url!));expect(store.share!.token_hash).toBe(sha(tokenIn(again.json.url!)));
 });
 test('Público → Amigos replaces the key too; Público → Público keeps the link',async()=>{
  const first=await call('POST',settings('public')),h1=store.share!.token_hash;
  const same=await call('PATCH',{...settings('public'),note:'Nueva nota'});expect(same.json.url).toBeUndefined();expect(store.share!.token_hash).toBe(h1);expect(first.json.url).toBeDefined();
  await call('PATCH',settings('friends'));expect(store.share!.token_hash).not.toBe(h1);
 });
 test('someone else’s trade or no sign-in: refused',async()=>{
  store.user='intruder';expect((await call('POST',settings('public'))).status).toBe(404);expect((await call('PATCH',settings('public'))).status).toBe(404);
  store.user=null;expect((await call('GET')).status).toBe(401);
 });
});
