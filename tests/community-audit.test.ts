import {afterAll,beforeAll,describe,expect,test} from 'vitest';
import {createSupabaseHarness} from './supabase-harness';

/** Community foundation audit (Dec 22): reserved usernames and verified statistics that the owner cannot edit (#12). */
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',HOLDER='66666666-6666-4666-8666-666666666666';
let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
const q=<T=Record<string,unknown>>(sql:string,p:unknown[]=[])=>h.db.query<T>(sql,p).then(r=>r.rows);
const as=<T,>(u:string,w:()=>Promise<T>)=>h.asUser(u,w);
beforeAll(async()=>{h=await createSupabaseHarness([A,B,HOLDER]);await h.migrate(()=>true);
 await q(`insert into public.profiles(id,name,username) values($1,'Ana','ana'),($2,'Beto',null),($3,'Holder','soporte') on conflict (id) do update set username=excluded.username`,[A,B,HOLDER]);
},120000);
afterAll(async()=>{await h?.db.close?.();});

describe('usernames for /@usuario',()=>{
 test('reserved names are refused for new choices; similar ordinary names are fine',async()=>{
  for(const name of ['admin','Soporte','MODERACION','tradedata','tradedata_mx','TradingData1','api','comunidad'])
   await as(B,async()=>{await expect(q('select public.set_username($1)',[name])).rejects.toThrow(/reserved/);});
  for(const name of ['badminton','ana_soporte_fx','trader_mx'])await as(B,async()=>{expect((await q<{v:string}>('select public.set_username($1) v',[name]))[0].v).toBe(name);});
 });
 test('format and uniqueness still apply; an existing holder keeps a now-reserved name and can save it again',async()=>{
  await as(B,async()=>{await expect(q(`select public.set_username('ana')`)).rejects.toThrow(/taken/);await expect(q(`select public.set_username('a!')`)).rejects.toThrow(/3 to 20/);});
  await as(HOLDER,async()=>{expect((await q<{v:string}>(`select public.set_username('soporte') v`))[0].v).toBe('soporte');});
  expect((await q<{u:string}>('select username u from public.profiles where id=$1',[HOLDER]))[0].u).toBe('soporte');
 });
 test('the reserved check is internal',async()=>{await as(A,async()=>{await expect(q(`select public.reserved_username('admin')`)).rejects.toThrow();});});
});

describe('verified statistics cannot be edited by the owner (#12)',()=>{
 test('no stored numbers: the profile row holds only choices (account, period, which metrics, money on/off)',async()=>{
  const cols=(await q<{c:string}>(`select column_name c from information_schema.columns where table_schema='public' and table_name='community_profiles' order by 1`)).map(r=>r.c);
  expect(cols).toEqual(['country','instruments','markets','methodology','show_money','stats_account_id','stats_metrics','stats_period','updated_at','user_id','visibility']);
 });
 test('direct writes are refused; extra fields in the save call are ignored; metric names are checked',async()=>{
  await as(A,async()=>{
   await expect(q(`insert into public.community_profiles(user_id) values($1)`,[A])).rejects.toThrow();
   await q(`select public.save_community_profile('{"visibility":"private","winRate":1,"profitFactor":99,"trades":5000}'::jsonb)`);
   await expect(q(`update public.community_profiles set show_money=true where user_id=$1`,[A])).rejects.toThrow();
   await expect(q(`select public.save_community_profile('{"statsMetrics":["win_rate","total_profit"]}'::jsonb)`)).rejects.toThrow();
   // The statistics configuration the server reads is service-role only.
   await expect(q('select public.profile_stats_config($1)',['ana'])).rejects.toThrow();
  });
  const row=(await q<Record<string,unknown>>('select to_jsonb(c) j from public.community_profiles c where user_id=$1',[A]))[0].j as Record<string,unknown>;
  expect(Object.keys(row)).not.toContain('winRate');expect(row.show_money).toBe(false);
 });
 test('a stats account must be the owner’s own',async()=>{
  const other=(await q<{id:string}>(`insert into public.trading_accounts(user_id,name,"initialBalance") values($1,'B',5000) returning id`,[B]))[0].id;
  const mine=(await q<{id:string}>(`insert into public.trading_accounts(user_id,name,"initialBalance") values($1,'A',5000) returning id`,[A]))[0].id;
  await as(A,async()=>{await expect(q(`select public.save_community_profile($1::jsonb)`,[JSON.stringify({statsAccountId:other})])).rejects.toThrow(/not found/);
   await q(`select public.save_community_profile($1::jsonb)`,[JSON.stringify({statsAccountId:mine,statsMetrics:['win_rate']})]);});
  expect((await q<{a:string}>('select stats_account_id a from public.community_profiles where user_id=$1',[A]))[0].a).toBe(mine);
 });
});
