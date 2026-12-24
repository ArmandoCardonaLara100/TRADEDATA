import {afterAll,beforeAll,describe,expect,test} from 'vitest';
import {createSupabaseHarness} from './supabase-harness';

/**
 * Part 2 (Dec 23) — Community Step 11, on the real migrations in PGlite: closed beta and invites, membership,
 * posts with cards, the filter, new-account and daily limits, reports and automatic hiding, moderation,
 * the forum's useful answer, suspensions, blocks, notifications and grants. Synthetic users only.
 */
const ADMIN='aaaaaaaa-0000-4000-8000-000000000001',A='aaaaaaaa-0000-4000-8000-0000000000a1',B='aaaaaaaa-0000-4000-8000-0000000000b1',C='aaaaaaaa-0000-4000-8000-0000000000c1',
 D='aaaaaaaa-0000-4000-8000-0000000000d1',N='aaaaaaaa-0000-4000-8000-0000000000e1',S='aaaaaaaa-0000-4000-8000-0000000000f1',X='aaaaaaaa-0000-4000-8000-000000000099';
let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
const q=<T=Record<string,unknown>>(sql:string,p:unknown[]=[])=>h.db.query<T>(sql,p).then(r=>r.rows);
const as=<T,>(u:string,w:()=>Promise<T>)=>h.asUser(u,w);
const one=async<T=unknown>(u:string,sql:string,p:unknown[]=[])=>as(u,async()=>(await q<{v:T}>(sql,p))[0].v);
const feed=(u:string,opts:{scope?:string;slug?:string|null;kind?:string;sort?:string;tag?:string|null;filter?:string}={})=>one<{id:string;state:string;title:string|null;resolved:boolean;card:{shareId:string;access:string}|null}[]>(u,
 'select public.community_feed($1,$2,$3,$4,$5,$6,null,null,0,50) v',[opts.scope??'community',opts.slug??'oro',opts.kind??'post',opts.sort??'recent',opts.tag??null,opts.filter??'all']);
const post=(u:string,body:string,extra:{slug?:string;kind?:string;title?:string|null;tag?:string|null;share?:string|null;images?:string[]}={})=>one<{id:string;state:string}>(u,
 'select public.create_community_post($1,$2,$3,$4,$5,$6,$7) v',[extra.slug??'oro',extra.kind??'post',extra.title??null,body,extra.tag??null,extra.share??null,extra.images??[]]);
const comment=(u:string,postId:string,body:string,parent:string|null=null,image:string|null=null)=>one<{id:string;state:string}>(u,'select public.create_community_comment($1,$2,$3,$4) v',[postId,parent,body,image]);
const trade=(u:string)=>as(u,async()=>{const acc=(await q<{id:string}>('select save_trading_account($1::jsonb) id',[JSON.stringify({name:'X',currency:'USD',initialBalance:'5000',breakEvenBand:'0'})]))[0].id;
 const t=(await q<{s:{id:string}}>('select save_trade($1::jsonb) s',[JSON.stringify({accountId:acc,date:'2026-12-02',tradeTime:'09:00',duration:5,grossPnl:'100',symbol:'XAUUSD',direction:'long'})]))[0].s;return {account:acc,trade:t.id};});
const invite=(code:string,extra:{expires?:string|null;max?:number|null}={})=>one<{id:string;code:string}>(ADMIN,'select public.admin_create_invite($1,null,$2,$3) v',[code,extra.expires??null,extra.max??null]);
const redeem=(u:string,code:string)=>one<{status:string}>(u,'select public.redeem_community_invite($1) v',[code]);
const notes=(u:string,kind?:string)=>q<{type:string;payload:Record<string,unknown>}>(`select type,payload from public.notifications where user_id=$1 ${kind?"and payload->>'kind'=$2":''} order by created_at`,kind?[u,kind]:[u]);
const age=(u:string,days:number)=>q('update public.profiles set created_at=now()-make_interval(days=>$2) where id=$1',[u,days]);

beforeAll(async()=>{
 h=await createSupabaseHarness([ADMIN,A,B,C,D,N,S,X]);await h.migrate(()=>true);
 const names:[string,string][]=[[ADMIN,'admin_demo'],[A,'ana_demo'],[B,'beto_demo'],[C,'carla_demo'],[D,'dani_demo'],[N,'nuevo_demo'],[S,'susp_demo'],[X,'fuera_demo']];
 for(const [id,u] of names)await q(`insert into public.profiles(id,name,username) values($1,$2,$2) on conflict (id) do update set username=excluded.username`,[id,u]);
 await q(`insert into public.user_roles(user_id,role) values($1,'admin')`,[ADMIN]);
 for(const [id] of names)await as(id,async()=>{await q('select public.confirm_age()');await q(`select public.accept_community_rules(public.community_rules_version(),'es')`);});
 // Established accounts: older than 7 days with 5 journal trades. N stays new.
 for(const u of [ADMIN,A,B,C,D,S,X]){await age(u,30);for(let i=0;i<5;i++)await trade(u);}
},180000);
afterAll(async()=>{await h?.db.close?.();});

describe('closed beta',()=>{
 test('without the beta every community function answers "not found"; administrators have it',async()=>{
  for(const sql of [`select public.community_directory('')`,`select public.community_detail('oro')`,`select public.join_community('oro',true)`,`select public.community_feed('home',null,'post','recent',null,'all',null,null,0,20)`])
   await as(A,async()=>{await expect(q(sql)).rejects.toThrow(/COMMUNITY_BETA/);});
  expect((await one<unknown[]>(ADMIN,`select public.community_directory('') v`)).length).toBe(9);
  expect((await one<{beta:boolean}>(A,'select public.community_status() v')).beta).toBe(false);
 });
 test('only administrators create, list and revoke invite codes; ordinary users cannot read them',async()=>{
  await as(A,async()=>{await expect(q(`select public.admin_create_invite('HACK-1234',null,null,null)`)).rejects.toThrow(/Moderators only/);
   await expect(q('select public.admin_list_invites()')).rejects.toThrow(/Moderators only/);await expect(q('select * from public.community_invites')).rejects.toThrow();});
  const auto=await invite('');expect(auto.code).toMatch(/^TD-[0-9A-F]{4}-[0-9A-F]{4}$/);
 });
 test('a valid code turns the beta on once; invalid, expired, revoked and used-up codes do not',async()=>{
  await invite('BETA-OK-01',{max:2});
  expect((await redeem(A,'beta-ok-01')).status).toBe('ok');expect((await one<{beta:boolean}>(A,'select public.community_status() v')).beta).toBe(true);
  expect((await redeem(A,'BETA-OK-01')).status).toBe('already');
  expect((await q<{uses:number}>(`select uses from public.community_invites where code='BETA-OK-01'`))[0].uses).toBe(1);
  expect((await redeem(B,'NOPE-0000')).status).toBe('invalid');
  await invite('BETA-EXP-01',{expires:new Date(Date.now()+3600e3).toISOString()});await q(`update public.community_invites set expires_at=now()-interval '1 minute' where code='BETA-EXP-01'`);
  expect((await redeem(B,'BETA-EXP-01')).status).toBe('invalid');
  const rev=await invite('BETA-REV-01');await as(ADMIN,()=>q('select public.admin_revoke_invite($1)',[rev.id]));expect((await redeem(B,'BETA-REV-01')).status).toBe('invalid');
  await invite('BETA-ONE-01',{max:1});expect((await redeem(B,'BETA-ONE-01')).status).toBe('ok');expect((await redeem(C,'BETA-ONE-01')).status).toBe('invalid');
  const list=await one<{code:string;state:string;redemptions:{username:string}[]}[]>(ADMIN,'select public.admin_list_invites() v');
  expect(list.find(i=>i.code==='BETA-ONE-01')).toMatchObject({state:'used',redemptions:[{username:'beto_demo'}]});
  expect(list.find(i=>i.code==='BETA-REV-01')!.state).toBe('revoked');expect(list.find(i=>i.code==='BETA-EXP-01')!.state).toBe('expired');
 });
 test('guessing is limited: 10 attempts an hour',async()=>{
  for(let i=0;i<9;i++)await redeem(X,`WRONG-${i}00000`);   // one attempt already counted above? X has none yet
  expect((await redeem(X,'WRONG-999999')).status).toBe('invalid');expect((await redeem(X,'WRONG-888888')).status).toBe('limit');
  await q('delete from public.community_invite_attempts where user_id=$1',[X]);
 });
 test('the rest of the test users get the beta through a code',async()=>{
  await invite('BETA-ALL-01');for(const u of [C,D,N,S])expect((await redeem(u,'BETA-ALL-01')).status).toBe('ok');
 });
});

describe('communities and membership',()=>{
 test('join and leave Oro (XAUUSD); counts follow; no duplicate rows',async()=>{
  const j=await one<{joined:boolean;members:number}>(A,`select public.join_community('oro',true) v`);expect(j).toEqual({joined:true,members:1});
  expect((await one<{members:number}>(A,`select public.join_community('oro',true) v`)).members).toBe(1);
  expect((await one<{members:number}>(A,`select public.join_community('oro',false) v`)).members).toBe(0);
  for(const u of [A,B,C,D,N,S,ADMIN])await one(u,`select public.join_community('oro',true) v`);
  expect((await one<{members:number}>(A,`select public.community_detail('oro') v`)).members).toBe(7);
  const dir=await one<{slug:string;joined:boolean}[]>(A,`select public.community_directory('XAU') v`);expect(dir.map(c=>c.slug)).toEqual(['oro']);
  expect((await one<{slug:string}[]>(A,`select public.community_directory('psicologia') v`)).map(c=>c.slug)).toEqual(['psicologia']);   // accents folded
  await as(A,async()=>{await expect(q('insert into public.community_members(community_id,user_id) select id,$1 from public.communities limit 1',[A])).rejects.toThrow();});
 });
});

let cardPost='';
describe('posts, cards, filter',()=>{
 test('a member publishes a text post with a shared card; it shows in Mi comunidad with the card’s access',async()=>{
  const t=await trade(A);
  const share=(await q<{id:string}>(`insert into public.trade_shares(trade_id,user_id,token_hash,visibility) values($1,$2,$3,'public') returning id`,[t.trade,A,'c'.repeat(64)]))[0].id;
  const p=await post(A,'Entrada en el retesteo de Londres.',{share});expect(p.state).toBe('visible');cardPost=p.id;
  const home=await feed(B,{scope:'home',slug:null});const item=home.find(x=>x.id===p.id)!;expect(item.card).toEqual({shareId:share,access:'public'});
  // "Solo yo" cards cannot be attached.
  const t2=await trade(A),priv=(await q<{id:string}>(`insert into public.trade_shares(trade_id,user_id,token_hash) values($1,$2,$3) returning id`,[t2.trade,A,'d'.repeat(64)]))[0].id;
  await expect(post(A,'otra',{share:priv})).rejects.toThrow(/COMMUNITY_CARD/);
  // Someone else's card cannot be attached either.
  await expect(post(B,'robada',{share})).rejects.toThrow(/COMMUNITY_CARD/);
 });
 test('you must be a member to publish; rules and 18+ are required',async()=>{
  await expect(post(A,'Hola',{slug:'forex'})).rejects.toThrow(/COMMUNITY_MEMBER/);
  await q(`delete from public.community_rules_acceptances where user_id=$1`,[D]);
  await expect(post(D,'Hola')).rejects.toThrow(/COMMUNITY_RULES/);
  await as(D,()=>q(`select public.accept_community_rules(public.community_rules_version(),'es')`));
 });
 test('t.me/ goes to review: not in anyone else’s feed, only its author sees it (as pending)',async()=>{
  const p=await post(B,'Únete a mi canal t.me/senales_vip');expect(p.state).toBe('pending');
  expect((await feed(C)).some(x=>x.id===p.id)).toBe(false);expect((await feed(C,{scope:'home',slug:null})).some(x=>x.id===p.id)).toBe(false);
  expect((await feed(B)).find(x=>x.id===p.id)!.state).toBe('pending');
  await as(C,async()=>{await expect(q('select public.community_post_detail($1)',[p.id])).rejects.toThrow(/not found/);});
  for(const text of ['garantizado 100%','Señales VIP aquí','escríbeme wa.me/5215555555555','llámame al 55 1234 5678'])expect((await post(C,text)).state).toBe('pending');
 });
 test('direct table access is refused (posts, comments, reactions)',async()=>{
  await as(B,async()=>{
   await expect(q(`insert into public.community_posts(community_id,author,kind,body) select id,$1,'post','x' from public.communities limit 1`,[B])).rejects.toThrow();
   await expect(q('select * from public.community_posts')).rejects.toThrow();
   await expect(q(`update public.community_posts set moderation_status='visible'`)).rejects.toThrow();
   await expect(q('insert into public.community_reactions(post_id,user_id) values($1,$2)',[cardPost,B])).rejects.toThrow();
  });
 });
});

describe('limits',()=>{
 test('a new account cannot publish links, cannot add images to comments, and publishes at most 3 posts or threads a day',async()=>{
  await expect(post(N,'mira www.ejemplo.com')).rejects.toThrow(/COMMUNITY_NEWLINK/);
  const img=`${N}/00000000-0000-4000-8000-00000000000e.png`;await q(`insert into storage.objects(bucket_id,name) values('community-media',$1)`,[img]);
  await expect(comment(N,cardPost,'buena',null,img)).rejects.toThrow(/COMMUNITY_NEWIMAGE/);
  await post(N,'uno');await post(N,'dos');await post(N,'tres',{kind:'thread',title:'Mi pregunta',tag:'question'});
  await expect(post(N,'cuatro')).rejects.toThrow(/COMMUNITY_LIMIT_NEW/);
  await expect(post(N,'cinco',{kind:'thread',title:'Otra pregunta',tag:'question'})).rejects.toThrow(/COMMUNITY_LIMIT_NEW/);
 });
 test('everyone: 20 posts or threads and 100 comments a day; the limit is not bypassed by the refused attempts',async()=>{
  const used=(await q<{posts:number}>(`select coalesce(sum(posts),0)::int posts from public.community_daily_usage where user_id=$1`,[D]))[0].posts;
  for(let i=used;i<20;i++)await post(D,`post ${i}`);
  await expect(post(D,'21')).rejects.toThrow(/COMMUNITY_LIMIT_POSTS/);await expect(post(D,'22')).rejects.toThrow(/COMMUNITY_LIMIT_POSTS/);
  expect((await q<{posts:number}>(`select posts from public.community_daily_usage where user_id=$1`,[D]))[0].posts).toBe(20);
  for(let i=0;i<100;i++)await comment(C,cardPost,`comentario ${i}`);
  await expect(comment(C,cardPost,'101')).rejects.toThrow(/COMMUNITY_LIMIT_COMMENTS/);
 });
 test('an established account may add an image it uploaded (and only its own, once)',async()=>{
  const img=`${B}/00000000-0000-4000-8000-0000000000b2.png`;await q(`insert into storage.objects(bucket_id,name) values('community-media',$1)`,[img]);
  expect((await comment(B,cardPost,'con imagen',null,img)).state).toBe('visible');
  await expect(comment(B,cardPost,'otra vez',null,img)).rejects.toThrow(/Image not found/);
  await expect(post(A,'ajena',{images:[img]})).rejects.toThrow(/Image not found/);
  await expect(post(A,'no existe',{images:[`${A}/00000000-0000-4000-8000-0000000000a9.png`]})).rejects.toThrow(/Image not found/);
  await expect(post(A,'cinco',{images:[1,2,3,4,5].map(i=>`${A}/00000000-0000-4000-8000-00000000000${i}.png`)})).rejects.toThrow(/Up to 4/);
 });
});

describe('reactions and comments',()=>{
 test('one Útil per user; it can be removed; not on your own post; Destacados counts the last 7 days',async()=>{
  expect(await one(B,'select public.react_community_post($1,true) v',[cardPost])).toEqual({reacted:true,count:1});
  expect(await one(B,'select public.react_community_post($1,true) v',[cardPost])).toEqual({reacted:true,count:1});
  await expect(one(A,'select public.react_community_post($1,true) v',[cardPost])).rejects.toThrow(/own post/);
  expect(await one(B,'select public.react_community_post($1,false) v',[cardPost])).toEqual({reacted:false,count:0});
  const older=await post(A,'antiguo'),newer=await post(A,'nuevo');
  for(const u of [B,C,D])await one(u,'select public.react_community_post($1,true) v',[older.id]);
  await one(B,'select public.react_community_post($1,true) v',[newer.id]);
  await q(`update public.community_reactions set created_at=now()-interval '8 days' where post_id=$1 and user_id<>$2`,[older.id,B]);   // two of three are old
  const top=(await feed(C,{sort:'top'})).map(x=>x.id);expect(top.indexOf(newer.id)).toBeLessThan(top.indexOf(older.id));   // 1 vs 1 this week → newest first
 });
 test('comments have one level of replies; replies notify the comment’s author, comments the post’s author',async()=>{
  const p=await post(A,'¿Qué opinan?');const c1=await comment(B,p.id,'Me gusta');const r1=await comment(D,p.id,'Coincido',c1.id);
  await expect(comment(D,p.id,'tercer nivel',r1.id)).rejects.toThrow(/one level/);
  expect((await notes(A,'community_comment')).some(n=>n.payload.username==='beto_demo')).toBe(true);
  expect((await notes(B,'community_reply')).some(n=>n.payload.username==='dani_demo')).toBe(true);
  // No notification for your own comment, and the reply did not also notify A as a comment.
  const before=(await notes(A)).length;await comment(A,p.id,'Gracias');expect((await notes(A)).length).toBe(before);
  // Turned off in Configuración → Avisos: none.
  await q(`insert into public.notification_preferences(user_id,kind,enabled) values($1,'community_comment',false)`,[A]);
  const n0=(await notes(A,'community_comment')).length;await comment(D,p.id,'Otro');expect((await notes(A,'community_comment')).length).toBe(n0);
 });
});

describe('forum',()=>{
 test('replies, the useful answer (author only, one at a time), Resuelta and Sin responder',async()=>{
  const th=await post(A,'¿Cómo manejan el drawdown diario?',{kind:'thread',title:'Drawdown diario',tag:'question'});
  expect((await feed(B,{kind:'thread',filter:'unanswered'})).some(x=>x.id===th.id)).toBe(true);
  const r1=await comment(B,th.id,'Cierro al 2 %'),r2=await comment(D,th.id,'Reduzco el riesgo');
  expect((await feed(B,{kind:'thread',filter:'unanswered'})).some(x=>x.id===th.id)).toBe(false);
  await expect(comment(D,th.id,'sub',r1.id)).rejects.toThrow(/one level/);   // forum replies are flat
  await as(B,async()=>{await expect(q('select public.mark_useful_answer($1,$2)',[th.id,r1.id])).rejects.toThrow(/Only the author/);});
  const mine=await comment(A,th.id,'Gracias a todos');await as(A,async()=>{await expect(q('select public.mark_useful_answer($1,$2)',[th.id,mine.id])).rejects.toThrow(/someone else/);});
  expect(await one(A,'select public.mark_useful_answer($1,$2) v',[th.id,r1.id])).toEqual({usefulCommentId:r1.id,resolved:true});
  expect((await notes(B,'community_useful')).length).toBe(1);
  await one(A,'select public.mark_useful_answer($1,$2) v',[th.id,r2.id]);
  const detail=await one<{usefulCommentId:string;commentList:{id:string;useful:boolean}[]}>(B,'select public.community_post_detail($1) v',[th.id]);
  expect(detail.usefulCommentId).toBe(r2.id);expect(detail.commentList.filter(c=>c.useful).map(c=>c.id)).toEqual([r2.id]);
  expect((await feed(B,{kind:'thread',filter:'resolved'})).some(x=>x.id===th.id)).toBe(true);
  expect((await feed(B,{kind:'thread',tag:'question'})).some(x=>x.id===th.id)).toBe(true);expect((await feed(B,{kind:'thread',tag:'analysis'})).some(x=>x.id===th.id)).toBe(false);
  // Hidden by moderation → no longer resolved.
  await as(ADMIN,()=>q(`select public.moderate('hide','community_comment',$1,'Contenido engañoso')`,[r2.id]));
  expect((await feed(B,{kind:'thread',filter:'resolved'})).some(x=>x.id===th.id)).toBe(false);
  expect((await one<{resolved:boolean}>(A,'select public.community_post_detail($1) v',[th.id])).resolved).toBe(false);
 });
});

describe('reports, automatic hiding and moderation',()=>{
 test('three reports from the same user count once; the author cannot report their own',async()=>{
  const p=await post(A,'Contenido para reportar una vez');
  for(let i=0;i<3;i++)await as(B,()=>q(`select public.report_content('community_post',$1,'spam')`,[p.id]));
  expect((await q<{n:number}>(`select count(*)::int n from public.content_reports where target_id=$1`,[p.id]))[0].n).toBe(1);
  expect((await feed(C)).some(x=>x.id===p.id)).toBe(true);
  await as(A,async()=>{await expect(q(`select public.report_content('community_post',$1,'spam')`,[p.id])).rejects.toThrow(/own content/);});
 });
 test('three different users hide it everywhere, it is logged and its author is told; a moderator restores it (logged)',async()=>{
  const p=await post(A,'Contenido que tres personas reportan');
  for(const u of [B,C,D])await as(u,()=>q(`select public.report_content('community_post',$1,'scam')`,[p.id]));
  expect((await feed(C)).some(x=>x.id===p.id)).toBe(false);expect((await feed(B,{scope:'home',slug:null})).some(x=>x.id===p.id)).toBe(false);
  expect((await feed(A)).find(x=>x.id===p.id)!.state).toBe('hidden');
  const auto=(await q<{action:string;admin_id:string|null;previous_state:string;new_state:string}>(`select action,admin_id,previous_state,new_state from public.moderation_actions where target_id=$1`,[p.id]))[0];
  expect(auto).toEqual({action:'auto_hide',admin_id:null,previous_state:'visible',new_state:'hidden'});
  expect((await notes(A,'content_hidden')).some(n=>n.type==='community'&&n.payload.auto===true)).toBe(true);
  const queue=await one<{reports:{targetId:string;reports:number;history:{hidden:number}}[]}>(ADMIN,'select public.moderation_queue() v');
  const item=queue.reports.find(r=>r.targetId===p.id)!;expect(item.reports).toBe(3);expect(item.history.hidden).toBeGreaterThanOrEqual(1);
  await as(ADMIN,()=>q(`select public.moderate('restore','community_post',$1,'Revisado: no es estafa')`,[p.id]));
  expect((await feed(C)).some(x=>x.id===p.id)).toBe(true);
  const logs=await q<{action:string;admin_id:string;reason:string;previous_state:string;new_state:string}>(`select action,admin_id,reason,previous_state,new_state from public.moderation_actions where target_id=$1 order by created_at`,[p.id]);
  expect(logs.at(-1)).toEqual({action:'restore',admin_id:ADMIN,reason:'Revisado: no es estafa',previous_state:'hidden',new_state:'visible'});
  expect((await q<{n:number}>(`select count(*)::int n from public.content_reports where target_id=$1 and status='open'`,[p.id]))[0].n).toBe(0);
 });
 test('restoring never skips the filter; a moderator hide tells the author the reason',async()=>{
  const p=await post(B,'canal t.me/x');expect(p.state).toBe('pending');
  await as(ADMIN,()=>q(`select public.moderate('hide','community_post',$1,'Promoción de señales')`,[p.id]));
  expect((await notes(B,'content_hidden')).some(n=>n.payload.reason==='Promoción de señales')).toBe(true);
  expect(await one(ADMIN,`select public.moderate('restore','community_post',$1,'Revisar de nuevo') v`,[p.id])).toEqual({previous:'hidden',new:'pending'});
  expect(await one(ADMIN,`select public.moderate('approve','community_post',$1,'Aprobado tras revisión') v`,[p.id])).toEqual({previous:'pending',new:'visible'});
 });
 test('only administrators moderate',async()=>{
  await as(B,async()=>{await expect(q(`select public.moderate('hide','community_post',$1,'yo no puedo')`,[cardPost])).rejects.toThrow(/Moderators only/);await expect(q('select public.moderation_queue()')).rejects.toThrow(/Moderators only/);});
 });
});

describe('suspensions',()=>{
 test('a suspended user can read but cannot post, comment, reply or react; a 1-day suspension ends by itself',async()=>{
  await as(ADMIN,()=>q(`select public.moderate('suspend','user',$1,'Spam repetido',null,1)`,[S]));
  expect((await feed(S)).length).toBeGreaterThan(0);
  await expect(post(S,'hola')).rejects.toThrow(/COMMUNITY_SUSPENDED/);await expect(comment(S,cardPost,'hola')).rejects.toThrow(/COMMUNITY_SUSPENDED/);
  await expect(one(S,'select public.react_community_post($1,true) v',[cardPost])).rejects.toThrow(/COMMUNITY_SUSPENDED/);
  expect((await one<{suspended:boolean;suspendedUntil:string}>(S,'select public.community_status() v')).suspendedUntil).not.toBeNull();
  await q(`update public.user_moderation set suspended_until=now()-interval '1 second' where user_id=$1`,[S]);
  expect((await post(S,'ya puedo')).state).toBe('visible');
  expect((await q<{n:number}>(`select count(*)::int n from public.moderation_actions where target_user=$1 and action='suspend'`,[S]))[0].n).toBe(1);   // history kept
 });
 test('7 days and permanent; a permanent one stays until an administrator lifts it; content is not deleted',async()=>{
  await as(ADMIN,async()=>{await expect(q(`select public.moderate('suspend','user',$1,'Duración rara',null,3)`,[S])).rejects.toThrow(/1 day, 7 days/);});
  await as(ADMIN,()=>q(`select public.moderate('suspend','user',$1,'Siete días',null,7)`,[S]));
  expect((await q<{d:number}>(`select round(extract(epoch from suspended_until-now())/86400)::int d from public.user_moderation where user_id=$1`,[S]))[0].d).toBe(7);
  await as(ADMIN,()=>q(`select public.moderate('suspend','user',$1,'Permanente')`,[S]));
  await q(`update public.user_moderation set suspended_at=now()-interval '400 days' where user_id=$1`,[S]);
  await expect(post(S,'¿y ahora?')).rejects.toThrow(/COMMUNITY_SUSPENDED/);
  expect((await q<{n:number}>(`select count(*)::int n from public.community_posts where author=$1`,[S]))[0].n).toBe(1);
  await as(ADMIN,()=>q(`select public.moderate('unsuspend','user',$1,'Apelación aceptada')`,[S]));
  expect((await post(S,'de vuelta')).state).toBe('visible');
 });
});

describe('blocks, members and grants',()=>{
 test('blocking hides each other’s posts and stops comments between them',async()=>{
  const p=await post(C,'Post de Carla');await as(D,()=>q('select public.block_user($1,true)',[C]));
  expect((await feed(D)).some(x=>x.id===p.id)).toBe(false);await expect(comment(D,p.id,'hola')).rejects.toThrow(/not found/);
  await as(D,()=>q('select public.block_user($1,false)',[C]));
 });
 test('members: public profiles (and yourself) are listed, the count includes everyone; the badge needs real statistics',async()=>{
  await as(B,()=>q(`select public.save_community_profile('{"visibility":"public"}'::jsonb)`));
  const m=await one<{total:number;items:{username:string;verified:boolean;me:boolean}[]}>(A,`select public.community_member_list('oro',0,30) v`);
  expect(m.total).toBe(7);expect(m.items.map(i=>i.username).sort()).toEqual(['ana_demo','beto_demo']);expect(m.items.every(i=>i.verified===false)).toBe(true);
  const acc=(await q<{id:string}>(`select id from public.trading_accounts where user_id=$1 order by "createdAt" limit 1`,[B]))[0].id;
  await q(`update public.trades set pnl=100 where "accountId"=$1`,[acc]);
  await as(B,()=>q(`select public.save_community_profile($1::jsonb)`,[JSON.stringify({visibility:'public',statsAccountId:acc,statsMetrics:['win_rate']})]));
  expect((await one<{items:{username:string;verified:boolean}[]}>(A,`select public.community_member_list('oro',0,30) v`)).items.find(i=>i.username==='beto_demo')!.verified).toBe(true);
 });
 test('internal helpers and service functions are not callable by users; visitors get nothing',async()=>{
  await as(A,async()=>{for(const sql of [`select public.has_community_beta($1)`,`select public.community_gate($1,'post','x',0)`,`select public.community_media_path('post',$1,1,$1)`,`select public.is_new_community_account($1)`,`select public.set_content_status('community_post',$1,'visible')`])
   await expect(q(sql,[A])).rejects.toThrow();});
  const anon=await q<{fn:string}>(`select p.proname fn from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and ((p.proname like 'community%' and p.proname<>'community_rules_version') or p.proname in ('redeem_community_invite','join_community','create_community_post','create_community_comment','react_community_post','mark_useful_answer','admin_create_invite','admin_list_invites','admin_revoke_invite','admin_save_community','moderate','report_content'))
   and has_function_privilege('anon',p.oid,'execute')`);
  expect(anon).toEqual([]);
 });
 test('safe to run again',async()=>{
  await h.migrate(f=>f.startsWith('20261229120000'));
  expect((await one<unknown[]>(ADMIN,`select public.community_directory('') v`)).length).toBe(9);
 });
});
