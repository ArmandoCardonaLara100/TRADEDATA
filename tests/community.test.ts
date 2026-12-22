import {afterAll,beforeAll,describe,expect,test} from 'vitest';
import {createSupabaseHarness} from './supabase-harness';
const D='55555555-5555-4555-8555-555555555555',A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',C='33333333-3333-4333-8333-333333333333',ADMIN='44444444-4444-4444-8444-444444444444';
let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
const q=<T=Record<string,unknown>>(sql:string,p:unknown[]=[])=>h.db.query<T>(sql,p).then(r=>r.rows);
const as=<T,>(u:string,w:()=>Promise<T>)=>h.asUser(u,w);
beforeAll(async()=>{h=await createSupabaseHarness([A,B,C,D,ADMIN]);await h.migrate(()=>true);
 for(const [u,n] of [[A,'ana'],[B,'beto'],[C,'caro'],[D,'dani'],[ADMIN,'admin']])await q(`insert into public.profiles(id,name,username) values($1,$2,$3) on conflict (id) do update set name=excluded.name,username=excluded.username`,[u,n,n]);
 await q(`insert into public.user_roles(user_id,role) values($1,'admin')`,[ADMIN]);
},120000);
afterAll(async()=>{await h?.db.close?.();});
/** A visitor who is not signed in: role anon, no user claim. */
const asAnon=async<T,>(w:()=>Promise<T>)=>{await h.db.exec(`set role anon; select set_config('request.jwt.claim.sub','',false)`);try{return await w();}finally{await h.db.exec('reset role');}};
const ready=async(u:string)=>as(u,async()=>{await q('select public.confirm_age()');await q(`select public.accept_community_rules(public.community_rules_version(),'es')`);});

describe('automatic filter',()=>{
 test('flags links, phones, t.me/, wa.me/, garantizado, señales VIP; leaves trading notes alone',async()=>{
  const flagged=['Únete: https://x.io','visita www.ejemplo.com','escríbeme t.me/grupo','WA.ME/521234','llama +52 55 1234 5678','Resultados GARANTIZADOS','Señales   VIP aquí','senales vip','mi canal: misenales.com','guaranteed profits'];
  const clean=['Entré en 2650.25 y salí en 2661.80, +2R','SL 1.08450 TP 1.08900','Esperé el retesteo del 61.8 %','Fecha 2026-12-22 a las 09:30','Garantía: ninguna, solo proceso'];
  for(const t of flagged)expect((await q<{r:boolean}>('select public.needs_review($1) r',[t]))[0].r,t).toBe(true);
  for(const t of clean)expect((await q<{r:boolean}>('select public.needs_review($1) r',[t]))[0].r,t).toBe(false);
 });
});

describe('rules, age and posting gate (server-side)',()=>{
 test('without rules or age a user cannot publish; the rules version is checked',async()=>{
  const st=await as(C,async()=>(await q<{s:Record<string,unknown>}>('select public.community_status() s'))[0].s);
  expect(st).toMatchObject({canPost:false,rulesAcceptedAt:null,ageConfirmedAt:null});
  await as(C,async()=>{await expect(q(`select public.accept_community_rules('2020-01-01','es')`)).rejects.toThrow(/changed/);
   await expect(q(`select public.save_community_profile('{"visibility":"public"}'::jsonb)`)).rejects.toThrow(/COMMUNITY_AGE/);});
  // A direct write of the age column is ignored.
  await as(C,async()=>{await q(`update public.profiles set age_confirmed_at=now() where id=$1`,[C]);});
  expect((await q<{a:string|null}>('select age_confirmed_at a from public.profiles where id=$1',[C]))[0].a).toBeNull();
  await as(C,async()=>{await q('select public.confirm_age()');await expect(q(`select public.save_community_profile('{"visibility":"public"}'::jsonb)`)).rejects.toThrow(/COMMUNITY_RULES/);});
  await as(C,async()=>{await q(`select public.accept_community_rules(public.community_rules_version(),'en')`);await q(`select public.accept_community_rules(public.community_rules_version(),'en')`);});
  expect((await q('select * from public.community_rules_acceptances where user_id=$1',[C])).length).toBe(1);
  expect((await as(C,async()=>(await q<{s:{canPost:boolean}}>('select public.community_status() s'))[0].s)).canPost).toBe(true);
 });
 test('internal checks cannot be called directly',async()=>{
  await as(A,async()=>{await expect(q('select public.blocked_between($1,$2)',[B,C])).rejects.toThrow();await expect(q('select public.can_post($1)',[B])).rejects.toThrow();await expect(q('select public.card_access($1,$2)',[A,B])).rejects.toThrow();});
 });
});

describe('blocks, follows, reports, moderation',()=>{
 test('follow needs a public profile; mutual follows are friends; self-follow and duplicates refused',async()=>{
  await ready(A);await ready(B);
  await as(A,async()=>{await expect(q('select public.follow_user($1,true)',[B])).rejects.toThrow(/not found/);});
  await as(B,async()=>{await q(`select public.save_community_profile('{"visibility":"public","methodology":["swing"]}'::jsonb)`);});
  await as(A,async()=>{expect((await q<{r:string}>('select public.follow_user($1,true) r',[B]))[0].r).toBe('following');expect((await q<{r:string}>('select public.follow_user($1,true) r',[B]))[0].r).toBe('following');
   await expect(q('select public.follow_user($1,true)',[A])).rejects.toThrow(/yourself/);});
  await as(A,async()=>{await q(`select public.save_community_profile('{"visibility":"public"}'::jsonb)`);});
  await as(B,async()=>{expect((await q<{r:string}>('select public.follow_user($1,true) r',[A]))[0].r).toBe('friends');});
  expect((await q('select * from public.follows where follower=$1 and followee=$2',[A,B])).length).toBe(1);
  // Methodology outside the list is refused.
  await as(B,async()=>{await expect(q(`select public.save_community_profile('{"visibility":"public","methodology":["magic"]}'::jsonb)`)).rejects.toThrow();});
 });
 test('a private profile is unavailable to others and anonymous visitors; public shows only its fields',async()=>{
  const view=(u:string|null,name:string)=>u?as(u,async()=>(await q<{p:Record<string,unknown>}>('select public.public_profile($1) p',[name]))[0].p):asAnon(async()=>(await q<{p:Record<string,unknown>}>(`select public.public_profile($1) p`,[name]))[0].p);
  expect(await view(A,'caro')).toEqual({status:'unavailable'});
  expect(await view(null,'beto')).toMatchObject({status:'ok',username:'beto',methodology:['swing'],relation:null});
  expect(Object.keys(await view(A,'beto'))).not.toContain('stats_account_id');
  expect(await view(C,'caro')).toMatchObject({status:'ok',mine:true,public:false});
  // Anonymous visitors cannot call anything else.
  await asAnon(async()=>{for(const sql of [`select public.community_status()`,`select public.follow_user('${B}',true)`,`select public.report_content('profile','${B}','spam')`,`select public.moderation_queue()`,'select * from public.community_profiles','select * from public.follows'])await expect(q(sql),sql).rejects.toThrow();});
 });
 test('blocking hides and stops interaction; follows end; friend requests refused',async()=>{
  await as(A,async()=>{await q('select public.block_user($1,true)',[B]);});
  expect((await q('select * from public.follows where (follower=$1 and followee=$2) or (follower=$2 and followee=$1)',[A,B])).length).toBe(0);
  await as(B,async()=>{await expect(q('select public.follow_user($1,true)',[A])).rejects.toThrow(/not found/);});
  expect((await as(B,async()=>(await q<{p:{status:string}}>('select public.public_profile($1) p',['ana']))[0].p)).status).toBe('unavailable');
  await as(B,async()=>{await expect(q(`select public.send_friend_request('ana')`)).rejects.toThrow();});
  await as(A,async()=>{await q('select public.block_user($1,false)',[B]);});
 });
 test('reports need a reason; one open report per person and target; not one’s own',async()=>{
  const r1=await as(A,async()=>(await q<{id:string}>(`select public.report_content('profile',$1,'spam','vende cursos') id`,[C]))[0].id);
  const r2=await as(A,async()=>(await q<{id:string}>(`select public.report_content('profile',$1,'spam',null) id`,[C]))[0].id);
  expect(r2).toBe(r1);
  await as(A,async()=>{await expect(q(`select public.report_content('profile',$1,'whatever',null)`,[C])).rejects.toThrow();await expect(q(`select public.report_content('profile',$1,'spam',null)`,[A])).rejects.toThrow(/own/);});
  // Reporters see only their own reports.
  expect((await as(B,async()=>q('select * from public.content_reports'))).length).toBe(0);
 });
 test('only moderators see the queue and act; every action is audited; suspension stops posting',async()=>{
  await as(A,async()=>{await expect(q('select public.moderation_queue()')).rejects.toThrow(/Moderators only/);await expect(q(`select public.moderate('suspend','user',$1,'spam')`,[C])).rejects.toThrow(/Moderators only/);});
  const queue=await as(ADMIN,async()=>(await q<{j:{reports:{targetId:string}[]}}>('select public.moderation_queue() j'))[0].j);
  expect(queue.reports.some(r=>r.targetId===C)).toBe(true);
  await as(ADMIN,async()=>{await expect(q(`select public.moderate('suspend','user',$1,'')`,[C])).rejects.toThrow(/reason/);
   await q(`select public.moderate('warn','user',$1,'Promesas de ganancias')`,[C]);await q(`select public.moderate('suspend','user',$1,'Venta de señales')`,[C]);});
  const audit=await q<{action:string;previous_state:string;new_state:string;admin_id:string}>('select action,previous_state,new_state,admin_id from public.moderation_actions where target_id=$1 order by created_at',[C]);
  expect(audit.map(a=>[a.action,a.previous_state,a.new_state])).toEqual([['warn','active','active'],['suspend','active','suspended']]);expect(audit.every(a=>a.admin_id===ADMIN)).toBe(true);
  expect((await q<{status:string}>(`select status from public.content_reports where target_id=$1`,[C]))[0].status).toBe('resolved');
  expect((await as(C,async()=>(await q<{s:{canPost:boolean;suspended:boolean;warnings:number}}>('select public.community_status() s'))[0].s))).toMatchObject({canPost:false,suspended:true,warnings:1});
  // Users cannot read the audit or change their own moderation state.
  await as(C,async()=>{await expect(q('select * from public.moderation_actions')).rejects.toThrow();await expect(q('update public.user_moderation set suspended_at=null where user_id=$1',[C])).rejects.toThrow();});
  await as(ADMIN,async()=>{await q(`select public.moderate('unsuspend','user',$1,'Apelación aceptada')`,[C]);});
 });
});

describe('content: cards, feed posts and comments',()=>{
 const trade=async(u:string,notes='')=>as(u,async()=>{const acc=(await q<{id:string}>('select save_trading_account($1::jsonb) id',[JSON.stringify({name:'X',currency:'USD',initialBalance:'5000',breakEvenBand:'0'})]))[0].id;
  return (await q<{s:{id:string;ideaId:string}}>('select save_trade($1::jsonb) s',[JSON.stringify({accountId:acc,date:'2026-12-02',tradeTime:'09:00',duration:5,grossPnl:'100',notes,symbol:'XAUUSD',direction:'long'})]))[0].s;});
 const share=(u:string,tradeId:string,vis:string,note:string|null=null)=>as(u,async()=>(await q<{id:string;moderation_status:string}>(`insert into public.trade_shares(trade_id,user_id,token_hash,visibility,note) values($1,$2,$3,$4,$5) returning id,moderation_status`,[tradeId,u,(Math.random().toString(16).slice(2)+'0'.repeat(64)).slice(0,64),vis,note]))[0]);
 test('a card for others needs the gate (direct insert refused); "solo yo" does not',async()=>{
  const t=await trade(D);
  await expect(share(D,t.id,'public')).rejects.toThrow(/COMMUNITY_AGE/);await expect(share(D,t.id,'friends')).rejects.toThrow(/COMMUNITY_AGE/);
  expect((await share(D,t.id,'private')).moderation_status).toBe('visible');
  // C passed both checks and is no longer suspended: allowed.
  const c=await trade(C);expect((await share(C,c.id,'public')).moderation_status).toBe('visible');
  // D cannot flip it to public afterwards either.
  await as(D,async()=>{await expect(q(`update public.trade_shares set visibility='public' where user_id=$1`,[D])).rejects.toThrow(/COMMUNITY/);});
 });
 test('cards: private by default; friends need a mutual follow; pending and hidden are not shown',async()=>{
  const t=await trade(A);
  const priv=await as(A,async()=>(await q<{id:string;visibility:string}>(`insert into public.trade_shares(trade_id,user_id,token_hash) values($1,$2,$3) returning id,visibility`,[t.id,A,'a'.repeat(64)]))[0]);
  expect(priv.visibility).toBe('private');
  const access=async(id:string,viewer:string|null)=>(await q<{a:string}>('select public.card_access($1,$2) a',[id,viewer]))[0].a;
  expect(await access(priv.id,B)).toBe('none');expect(await access(priv.id,null)).toBe('none');expect(await access(priv.id,A)).toBe('owner');
  await as(A,async()=>{await q(`update public.trade_shares set visibility='friends' where id=$1`,[priv.id]);});
  expect(await access(priv.id,B)).toBe('none');           // not mutual any more (blocked earlier)
  await as(A,async()=>{await q('select public.follow_user($1,true)',[B]);});await as(B,async()=>{await q('select public.follow_user($1,true)',[A]);});
  expect(await access(priv.id,B)).toBe('friend');expect(await access(priv.id,null)).toBe('none');
  await as(A,async()=>{await q(`update public.trade_shares set visibility='public',note='Mi canal t.me/senales' where id=$1`,[priv.id]);});
  expect((await q<{m:string}>('select moderation_status m from public.trade_shares where id=$1',[priv.id]))[0].m).toBe('pending');
  expect(await access(priv.id,null)).toBe('none');expect(await access(priv.id,A)).toBe('owner');
  await as(A,async()=>{await q(`update public.trade_shares set moderation_status='visible',note='Proceso' where id=$1`,[priv.id]);});
  expect((await q<{m:string}>('select moderation_status m from public.trade_shares where id=$1',[priv.id]))[0].m).toBe('pending');
  await as(ADMIN,async()=>{await q(`select public.moderate('approve','card',$1,'Nota corregida')`,[priv.id]);});
  expect(await access(priv.id,null)).toBe('public');
  await as(ADMIN,async()=>{await q(`select public.moderate('hide','card',$1,'Promoción externa')`,[priv.id]);});
  await as(A,async()=>{await q(`update public.trade_shares set note='otra' where id=$1`,[priv.id]);});
  expect(await access(priv.id,null)).toBe('none');
 });
 test('feed: posting needs the gate; filtered comments wait; blocked users see nothing of each other',async()=>{
  const t=await trade(A,'Sigo mi plan');
  await as(D,async()=>{await expect(q('select public.share_trade_idea($1)',[t.ideaId])).rejects.toThrow();});
  const post=await as(A,async()=>(await q<{id:string}>('select public.share_trade_idea($1) id',[t.ideaId]))[0].id);
  // A and B are friends with journal access (existing friendship model).
  await q(`insert into public.friendships(requester,addressee,status) values($1,$2,'accepted') on conflict do nothing`,[A,B]);
  await q(`insert into public.friend_permissions(owner,friend,journal) values($1,$2,true) on conflict (owner,friend) do update set journal=true`,[A,B]);
  await as(B,async()=>{await q(`select public.react_to_post($1,'comment','Buen trade')`,[post]);await q(`select public.react_to_post($1,'comment','Más en wa.me/5255')`,[post]);});
  const feedFor=async(u:string)=>as(u,async()=>(await q<{f:{id:string;comments:{body:string;state:string}[]}[]}>('select public.friend_feed() f'))[0].f);
  // The friend feed shows posts by friendship permissions; A sees B's clean comment only.
  const mine=(await feedFor(A)).find(p=>p.id===post)!;expect(mine.comments.map(c=>c.body)).toEqual(['Buen trade']);
  await as(A,async()=>{await q('select public.block_user($1,true)',[B]);});
  await as(B,async()=>{await expect(q(`select public.react_to_post($1,'like')`,[post])).rejects.toThrow();});
  expect((await feedFor(A)).find(p=>p.id===post)!.comments).toEqual([]);
  await as(A,async()=>{await q('select public.block_user($1,false)',[B]);});
  // The filtered comment waits for a moderator and is listed in the queue.
  const pending=await as(ADMIN,async()=>(await q<{j:{pending:{targetType:string;content:{text:string}}[]}}>('select public.moderation_queue() j'))[0].j.pending);
  expect(pending.some(p=>p.targetType==='comment'&&p.content.text.includes('wa.me'))).toBe(true);
 });
});
