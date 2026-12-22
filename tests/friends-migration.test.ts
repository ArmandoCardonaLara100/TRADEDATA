import {afterAll,beforeAll,describe,expect,test} from 'vitest';
import {createSupabaseHarness} from './supabase-harness';

const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222',c='33333333-3333-4333-8333-333333333333';
let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
const ids:Record<string,string>={};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json=Record<string,any>;
const call=async<T=Json>(user:string,sql:string,params:unknown[]=[])=>h.asUser(user,async()=>(await h.db.query<{r:T}>(`select ${sql} r`,params)).rows[0].r);

beforeAll(async()=>{
 h=await createSupabaseHarness([a,b,c]);
 await h.migrate(()=>true);
 for(const [user,name] of [[a,'Ana'],[b,'Beto'],[c,'Caro']] as const){
  await h.db.query('insert into public.profiles(id,name) values($1,$2)',[user,name]);
  // Part 4: sharing with others needs 18+ and the community rules.
  await h.asUser(user,async()=>{await h.db.query('select public.confirm_age()');await h.db.query(`select public.accept_community_rules(public.community_rules_version(),'es')`);});
  await h.asUser(user,async()=>{
   ids[name]=(await h.db.query<{save_trading_account:string}>('select save_trading_account($1::jsonb)',[JSON.stringify({name:`${name} FTMO`,currency:'USD',initialBalance:'10000',breakEvenBand:'15',accountType:'funded',currentPhase:null,rules:[{phaseNumber:null,profitTarget:'1',maxLossLimit:'10',dailyLossLimit:'5',drawdownType:'static'}]})])).rows[0].save_trading_account;
   await h.db.query('select save_trade($1::jsonb)',[JSON.stringify({accountId:ids[name],date:new Date().toISOString().slice(0,10),symbol:'GBPUSD',direction:'short',riskPercent:'0.005',grossPnl:name==='Ana'?'100':'-50',notes:'secret notes'})]);
  });
 }
});
afterAll(()=>h.db.close());

describe('requests',()=>{
 test('usernames are validated and unique; requests by @username or invite code',async()=>{
  await expect(call(a,'public.set_username($1)',['A!'])).rejects.toThrow(/letters, numbers/);
  expect(await call(a,'public.set_username($1)',['Ana_T'])).toBe('ana_t');
  await expect(call(b,'public.set_username($1)',['ana_t'])).rejects.toThrow(/taken/);
  await call(b,'public.set_username($1)',['beto']);
  await expect(call(a,'public.send_friend_request($1)',['@nobody'])).rejects.toThrow(/No user/);
  await expect(call(a,'public.send_friend_request($1)',['@ana_t'])).rejects.toThrow(/No user/); // yourself
  ids.ab=await call<string>(a,'public.send_friend_request($1)',['@beto']);
  const invite=(await h.db.query<{invite_code:string}>('select invite_code from public.profiles where id=$1',[a])).rows[0].invite_code;
  ids.ca=await call<string>(c,'public.send_friend_request($1)',[invite]);
  const overview=await call(b,'public.friends_overview()');
  expect(overview.incoming.map((r:Json)=>r.user.name)).toEqual(['Ana']);
  expect((await h.db.query(`select type,payload->>'kind' k from public.notifications where user_id=$1`,[b])).rows).toEqual([{type:'friend_request',k:'request'}]);
 });
 test('only the invited person answers; accepting notifies; rate limit applies',async()=>{
  await expect(call(a,'public.respond_friend($1,$2)',[ids.ab,'accept'])).rejects.toThrow(/Only the person invited/);
  await expect(call(c,'public.respond_friend($1,$2)',[ids.ab,'accept'])).rejects.toThrow(/not found/);
  await call(b,'public.respond_friend($1,$2)',[ids.ab,'accept']);
  expect((await h.db.query(`select payload->>'kind' k from public.notifications where user_id=$1 and type='friend_request' order by created_at`,[a])).rows).toEqual([{k:'request'},{k:'accepted'}]);
  // C already sent 1 request today; 19 more reach the daily cap of 20.
  for(let i=0;i<19;i++){const id=`99999999-9999-4999-8999-${String(i).padStart(12,'0')}`;await h.db.query('insert into auth.users(id) values($1)',[id]);await h.db.query('insert into public.friendships(requester,addressee) values($1,$2)',[c,id]);}
  await h.db.query('insert into auth.users(id) values($1)',['44444444-4444-4444-8444-444444444444']);
  await h.db.query(`insert into public.profiles(id,name,username) values('44444444-4444-4444-8444-444444444444','Dani','dani')`);
  await expect(call(c,'public.send_friend_request($1)',['@dani'])).rejects.toThrow(/Too many friend requests/);
 });
});

describe('permissions and feed',()=>{
 test('nothing is visible until the owner allows it; money stays hidden without show_amounts',async()=>{
  const ideaA=(await h.db.query<{ideaId:string}>('select "ideaId" from public.trades where user_id=$1',[a])).rows[0].ideaId;
  ids.post=await call<string>(a,'public.share_trade_idea($1)',[ideaA]);
  await call(a,'public.share_weekly_recap($1,$2)',[new Date().toISOString().slice(0,10),'Good week']);
  expect(await call(b,'public.friend_feed()')).toEqual([]);
  await expect(call(b,'public.friend_profile($1)',[c])).rejects.toThrow(/Friend not found/);
  const profile=await call(b,'public.friend_profile($1)',[a]);
  expect(Object.keys(profile).sort()).toEqual(['amounts','month','user']);
  await call(a,'public.set_friend_permissions($1,$2::jsonb)',[b,JSON.stringify({journal:true,statistics:true,accounts:true,calendar:true})]);
  const feed=await call<Json[]>(b,'public.friend_feed()');
  expect(feed.map(p=>p.kind).sort()).toEqual(['recap','trade']);
  const trade=feed.find(p=>p.kind==='trade')!;
  expect(trade.content).toMatchObject({symbol:'GBPUSD',r:2});
  expect('usd' in trade.content).toBe(false);
  expect('usd' in feed.find(p=>p.kind==='recap')!.content).toBe(false);
  const full=await call(b,'public.friend_profile($1)',[a]);
  expect(full.accounts[0]).toMatchObject({name:'Ana FTMO',stage:'funded',size:null});
  expect(full.compare.theirs).toMatchObject({ideas:1,winRate:1});
  expect('usd' in full.compare.theirs).toBe(false);
  expect(full.journal[0].notes).toBe('secret notes');
  await call(a,'public.set_friend_permissions($1,$2::jsonb)',[b,JSON.stringify({journal:true,statistics:true,showAmounts:true})]);
  expect((await call<Json[]>(b,'public.friend_feed($1)',['trade']))[0].content.usd).toBe(100);
  // C is not a friend of A (request pending): sees nothing, cannot react.
  expect(await call(c,'public.friend_feed()')).toEqual([]);
  await expect(call(c,'public.react_to_post($1,$2,$3)',[ids.post,'comment','hi'])).rejects.toThrow(/Post not found/);
  await expect(call(c,'public.set_friend_permissions($1,$2::jsonb)',[a,'{}'])).rejects.toThrow(/Friend not found/);
 });
 test('likes, comments and saves on visible posts; activity notifications follow preferences',async()=>{
  await call(b,'public.react_to_post($1,$2)',[ids.post,'like']);
  await call(b,'public.react_to_post($1,$2,$3)',[ids.post,'comment','Nice entry']);
  await call(b,'public.react_to_post($1,$2)',[ids.post,'save']);
  const post=(await call<Json[]>(a,'public.friend_feed($1)',['trade']))[0];
  expect(post).toMatchObject({likes:1,liked:false,commentCount:1});
  expect(post.comments[0]).toMatchObject({body:'Nice entry',author:{name:'Beto'}});
  expect((await h.db.query(`select count(*)::int n from public.notifications where user_id=$1 and type='friend_activity'`,[a])).rows[0]).toEqual({n:0});
  await h.db.query(`insert into public.notification_preferences(user_id,kind,enabled) values($1,'friend_activity',true)`,[a]);
  await call(b,'public.react_to_post($1,$2,$3)',[ids.post,'comment','Again']);
  expect((await h.db.query(`select count(*)::int n from public.notifications where user_id=$1 and type='friend_activity'`,[a])).rows[0]).toEqual({n:1});
 });
 test('a shared premarket appears for friends allowed to see premarkets',async()=>{
  await h.asUser(a,async()=>{await h.db.query('select start_trading_session($1::jsonb)',[JSON.stringify({localDate:'2026-12-04',markets:['london'],intention:'Patience',rules:{},shared:true,instruments:[{symbol:'XAUUSD',bias:'bullish',levels:'2,655'}],accounts:[{accountId:ids.Ana,riskPct:'0.5'}]})]);});
  expect((await call<Json[]>(b,'public.friend_feed($1)',['premarket']))).toEqual([]);
  await call(a,'public.set_friend_permissions($1,$2::jsonb)',[b,JSON.stringify({premarkets:true})]);
  expect((await call<Json[]>(b,'public.friend_feed($1)',['premarket']))[0].content).toMatchObject({intention:'Patience',instruments:[{symbol:'XAUUSD',bias:'bullish'}]});
 });
 test('blocking or removing cuts access and permissions both ways; tables stay private',async()=>{
  await call(b,'public.respond_friend($1,$2)',[ids.ab,'block']);
  expect(await call(b,'public.friend_feed()')).toHaveLength(0);
  await expect(call(b,'public.friend_profile($1)',[a])).rejects.toThrow(/Friend not found/);
  expect((await h.db.query('select count(*)::int n from public.friend_permissions where owner=$1',[a])).rows[0]).toEqual({n:0});
  await expect(call(a,'public.send_friend_request($1)',['@beto'])).rejects.toThrow(/No user/);
  await h.asUser(c,async()=>{
   for(const t of ['friendships','post_comments','post_likes','saved_posts'])await expect(h.db.query(`select * from public.${t}`)).rejects.toThrow(/permission denied/);
   expect((await h.db.query('select * from public.feed_posts')).rows).toHaveLength(0);
   await expect(h.db.query(`select public.friend_can($1,$2,'journal')`,[a,c])).rejects.toThrow(/permission denied/);
  });
 });
});
