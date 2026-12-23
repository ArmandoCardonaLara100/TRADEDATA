import {createHash} from 'node:crypto';
import {afterAll,beforeAll,describe,expect,test} from 'vitest';
import {createSupabaseHarness} from './supabase-harness';

/**
 * Part 0 (Dec 23): a public link exists only for "Público" cards (migration 20261228120000).
 * The link is a token whose SHA-256 is trade_shares.token_hash; the shared page looks the card up by that hash
 * and then asks public.card_access. These tests run the real migrations in PGlite.
 */
const MIGRATION='20261228120000_share_link_visibility.sql';
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
const q=<T=Record<string,unknown>>(sql:string,p:unknown[]=[])=>h.db.query<T>(sql,p).then(r=>r.rows);
const as=<T,>(u:string,w:()=>Promise<T>)=>h.asUser(u,w);
const hash=(token:string)=>createHash('sha256').update(token).digest('hex');
const tokenOf=(n:number)=>`tok${n}`.padEnd(43,'x');
const trade=(u:string)=>as(u,async()=>{const acc=(await q<{id:string}>('select save_trading_account($1::jsonb) id',[JSON.stringify({name:'X',currency:'USD',initialBalance:'5000',breakEvenBand:'0'})]))[0].id;
 return (await q<{s:{id:string}}>('select save_trade($1::jsonb) s',[JSON.stringify({accountId:acc,date:'2026-12-02',tradeTime:'09:00',duration:5,grossPnl:'100',symbol:'XAUUSD',direction:'long'})]))[0].s.id;});
/** What the shared page does with a token: find the card by its hash, then ask who may see it. */
const open=async(token:string,viewer:string|null)=>{
 const row=(await q<{id:string}>('select id from public.trade_shares where token_hash=$1 and enabled',[hash(token)]))[0];
 return row?(await q<{a:string}>('select public.card_access($1,$2) a',[row.id,viewer]))[0].a:'not found';
};
const insert=(u:string,tradeId:string,vis:string,token:string)=>as(u,async()=>(await q<{id:string;token_hash:string}>(`insert into public.trade_shares(trade_id,user_id,token_hash,visibility) values($1,$2,$3,$4) returning id,token_hash`,[tradeId,u,hash(token),vis]))[0]);
const setVis=(u:string,id:string,vis:string,token?:string)=>as(u,()=>token?q('update public.trade_shares set visibility=$2,token_hash=$3 where id=$1',[id,vis,hash(token)]):q('update public.trade_shares set visibility=$2 where id=$1',[id,vis]));

let before:{priv:string;friends:string;pub:string};
beforeAll(async()=>{
 h=await createSupabaseHarness([A,B]);await h.migrate(file=>file<MIGRATION);
 await q(`insert into public.profiles(id,name) values($1,'Ana'),($2,'Beto') on conflict (id) do nothing`,[A,B]);
 for(const u of [A,B])await as(u,async()=>{await q('select public.confirm_age()');await q(`select public.accept_community_rules(public.community_rules_version(),'es')`);});
 // Cards that existed before this migration, each with a link someone may still hold.
 const [t1,t2,t3]=[await trade(A),await trade(A),await trade(A)];
 before={priv:(await insert(A,t1,'private',tokenOf(1))).id,friends:(await insert(A,t2,'friends',tokenOf(2))).id,pub:(await insert(A,t3,'public',tokenOf(3))).id};
 await h.migrate(file=>file>=MIGRATION);
},120000);
afterAll(async()=>{await h?.db.close?.();});

describe('existing cards when the migration runs',()=>{
 test('"Solo yo" and "Amigos" links stop working; "Público" links keep working',async()=>{
  expect(await open(tokenOf(1),A)).toBe('not found');expect(await open(tokenOf(1),null)).toBe('not found');
  expect(await open(tokenOf(2),B)).toBe('not found');
  expect(await open(tokenOf(3),null)).toBe('public');
 });
 test('nothing else changes: the rows, their settings and their trades are still there',async()=>{
  const rows=await q<{id:string;visibility:string;enabled:boolean}>('select id,visibility,enabled from public.trade_shares where id = any($1) order by visibility',[[before.priv,before.friends,before.pub]]);
  expect(rows.map(r=>[r.visibility,r.enabled])).toEqual([['friends',true],['private',true],['public',true]]);
  expect((await q<{n:number}>('select count(*)::int n from public.trades where user_id=$1',[A]))[0].n).toBe(3);
 });
});

describe('after the migration',()=>{
 test('Público → Solo yo: the old link is dead, also for the owner, and stays dead if the card goes public again',async()=>{
  const t=await trade(A),card=await insert(A,t,'public',tokenOf(10));
  expect(await open(tokenOf(10),null)).toBe('public');
  await setVis(A,card.id,'private');
  for(const viewer of [null,B,A])expect(await open(tokenOf(10),viewer)).toBe('not found');
  await setVis(A,card.id,'public');                       // back to public without a new link: still no old link
  expect(await open(tokenOf(10),null)).toBe('not found');
  await setVis(A,card.id,'public',tokenOf(11));           // the app issues a new link
  expect(await open(tokenOf(11),null)).toBe('public');expect(await open(tokenOf(10),null)).toBe('not found');
 });
 test('Público → Amigos also kills the link',async()=>{
  const t=await trade(A),card=await insert(A,t,'public',tokenOf(20));
  await setVis(A,card.id,'friends');expect(await open(tokenOf(20),B)).toBe('not found');expect(await open(tokenOf(20),null)).toBe('not found');
 });
 test('a "Solo yo" or "Amigos" card can never hold a known link, even written directly',async()=>{
  const t=await trade(A),card=await insert(A,t,'private',tokenOf(30));
  expect(card.token_hash).not.toBe(hash(tokenOf(30)));expect(card.token_hash).toMatch(/^[0-9a-f]{64}$/);
  await as(A,()=>q('update public.trade_shares set token_hash=$2 where id=$1',[card.id,hash(tokenOf(31))]));
  expect(await open(tokenOf(31),A)).toBe('not found');
  await setVis(A,card.id,'friends',tokenOf(32));expect(await open(tokenOf(32),A)).toBe('not found');
 });
 test('a changed card id or another user cannot get around it',async()=>{
  const t=await trade(A),card=await insert(A,t,'private',tokenOf(40));
  expect((await q<{a:string}>('select public.card_access($1,$2) a',[card.id,B]))[0].a).toBe('none');
  expect((await q<{a:string}>('select public.card_access($1,null) a',[card.id]))[0].a).toBe('none');
  await as(B,async()=>{expect(await q('select id from public.trade_shares where id=$1',[card.id])).toEqual([]);
   await q(`update public.trade_shares set visibility='public' where id=$1`,[card.id]);});
  expect((await q<{v:string}>('select visibility v from public.trade_shares where id=$1',[card.id]))[0].v).toBe('private');
 });
 test('the helper functions are not callable by visitors or users',async()=>{
  await as(A,async()=>{await expect(q('select public.random_share_hash()')).rejects.toThrow();});
 });
 test('safe to run again',async()=>{
  await h.migrate(file=>file===MIGRATION);
  expect(await open(tokenOf(11),null)).toBe('public');
 });
});
