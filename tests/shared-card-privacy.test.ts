import {beforeEach,describe,expect,test,vi} from 'vitest';
vi.mock('server-only',()=>({}));

/**
 * Security tests #3 and #11 (Dec 22 prompt) on the real server code of a shared card (getSharedTrade /
 * getSharedEvidence), with an in-memory stand-in for the service client. The decision itself
 * (public.card_access) is tested in tests/community.test.ts; here: what leaves the server for each answer.
 */
type Share={id:string;trade_id:string;user_id:string;visibility:string;show_amounts:boolean;show_screenshot:boolean;note:string|null;moderation_status:string;enabled:boolean;token_hash:string};
const state={share:null as Share|null,access:'public' as string|null,downloads:[] as string[]};
const trade={accountId:'acc1',date:'2026-12-20',symbol:'XAUUSD',riskPercent:'0.01',pnl:'250.00',commission:'0',direction:'long',entryPrice:null,stopPrice:null,lots:null,pointValue:null,evidencePath:'owner/t1/a.png',additionalEvidencePaths:['owner/t1/b.png']};
const account={currency:'USD',breakEvenBand:'5',initialBalance:'10000',defaultRiskPercent:'0.01'};
function table(name:string){
 const row=name==='trade_shares'?state.share:name==='trades'?trade:name==='trading_accounts'?account:{name:'Owner',username:'owner'};
 const chain={select:()=>chain,eq:()=>chain,maybeSingle:async()=>({data:row,error:null})};return chain;
}
vi.mock('@/lib/server/supabase-admin',()=>({supabaseAdmin:()=>({
 from:table,
 rpc:async(name:string)=>({data:name==='card_access'?state.access:null,error:null}),
 storage:{from:()=>({download:async(path:string)=>{state.downloads.push(path);return {data:new Blob(['img'],{type:'image/png'}),error:null};}})},
})}));
const {getSharedTrade,getSharedEvidence}=await import('@/lib/server/shared-trade');
const TOKEN='a'.repeat(43);
const share=(x:Partial<Share>={}):Share=>({id:'s1',trade_id:'t1',user_id:'owner',visibility:'public',show_amounts:false,show_screenshot:true,note:'Entrada en el retesteo',moderation_status:'visible',enabled:true,token_hash:'h',...x});
beforeEach(()=>{state.share=share();state.access='public';state.downloads=[];});

describe('shared card: money (#3)',()=>{
 test('amounts hidden by the owner are not sent to others; R and result class still are',async()=>{
  const r=await getSharedTrade(TOKEN,'viewer');
  expect(r!.trade.result).toBeNull();expect(r!.trade.realizedR).toBeCloseTo(2.5,6);expect(r!.trade.outcome).toBe('win');
  expect(JSON.stringify(r!.trade)).not.toContain('250');
 });
 test('a friend sees no money either unless enabled; the owner always does',async()=>{
  state.access='friend';expect((await getSharedTrade(TOKEN,'friend'))!.trade.result).toBeNull();
  state.access='owner';expect((await getSharedTrade(TOKEN,'owner'))!.trade.result).toBe('250.00');
  state.share=share({show_amounts:true});state.access='public';expect((await getSharedTrade(TOKEN,null))!.trade.result).toBe('250.00');
 });
 test('anonymous visitors get no owner id',async()=>{expect((await getSharedTrade(TOKEN,null))!.trade.owner.id).toBeNull();});
});

describe('shared card: screenshots follow the card (#11)',()=>{
 test('visible card with screenshots on → the image is served',async()=>{
  expect((await getSharedTrade(TOKEN,null))!.trade.evidence).toEqual([true,true,false,false]);
  expect(await getSharedEvidence(TOKEN,1,null)).not.toBeNull();expect(state.downloads).toEqual(['owner/t1/a.png']);
 });
 test('no access (private, friends-only for a stranger, pending, hidden, blocked) → no card and no image, storage never read',async()=>{
  for(const access of [null,'none','pending','hidden','blocked']){state.access=access;
   expect(await getSharedTrade(TOKEN,'stranger')).toBeNull();expect(await getSharedEvidence(TOKEN,1,'stranger')).toBeNull();}
  expect(state.downloads).toEqual([]);
 });
 test('screenshots switched off → no image even with access; bad slots and tokens refused',async()=>{
  state.share=share({show_screenshot:false});
  expect((await getSharedTrade(TOKEN,null))!.trade.evidence).toEqual([false,false,false,false]);
  expect(await getSharedEvidence(TOKEN,1,null)).toBeNull();
  state.share=share();
  for(const slot of [0,5,1.5,NaN])expect(await getSharedEvidence(TOKEN,slot,null)).toBeNull();
  expect(await getSharedTrade('not-a-token',null)).toBeNull();
  expect(state.downloads).toEqual([]);
 });
});
