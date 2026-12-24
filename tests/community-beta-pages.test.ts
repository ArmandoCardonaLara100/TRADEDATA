import {beforeEach,describe,expect,test,vi} from 'vitest';
vi.mock('server-only',()=>({}));

/** Part 2 (Dec 23): every /comunidad/* page except /comunidad/reglas is a 404 for a signed-in user without the beta (server-side). */
const beta={value:false};
vi.mock('@/lib/server/community-hub',()=>({
 hasCommunityBeta:async()=>beta.value,
 detail:async()=>{if(!beta.value){const e=new Error('Not found.') as Error&{status:number};e.status=404;throw e;}return {slug:'oro'};},
}));
vi.mock('@/features/community-hub/directory',()=>({CommunityDirectory:()=>null,HomeFeed:()=>null}));
vi.mock('@/features/community-hub/community-view',()=>({CommunityView:()=>null}));
const digest=async(run:()=>unknown)=>{try{await run();return 'rendered';}catch(e){return String((e as {digest?:string}).digest??e);}};
const directory=(await import('@/app/(workspace)/comunidad/page')).default;
const home=(await import('@/app/(workspace)/comunidad/inicio/page')).default;
const community=(await import('@/app/(workspace)/comunidad/[slug]/page')).default;
beforeEach(()=>{beta.value=false;});

describe('closed beta pages',()=>{
 test('without the beta: /comunidad, /comunidad/inicio and /comunidad/{slug} are 404',async()=>{
  for(const run of [()=>directory(),()=>home(),()=>community({params:Promise.resolve({slug:'oro'})})])expect(await digest(run)).toMatch(/NEXT_HTTP_ERROR_FALLBACK;404/);
 });
 test('with the beta they render; an unknown or malformed slug is still 404',async()=>{
  beta.value=true;
  for(const run of [()=>directory(),()=>home(),()=>community({params:Promise.resolve({slug:'oro'})})])expect(await digest(run)).toBe('rendered');
  expect(await digest(()=>community({params:Promise.resolve({slug:'../etc'})}))).toMatch(/404/);
 });
 test('/comunidad/reglas stays public and outside the beta check',async()=>{
  const {readFileSync}=await import('node:fs');
  expect(readFileSync('src/app/comunidad/reglas/page.tsx','utf8')).not.toMatch(/hasCommunityBeta|notFound/);
 });
});
