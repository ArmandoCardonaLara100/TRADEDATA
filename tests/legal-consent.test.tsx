import {describe,expect,test,vi,beforeAll,afterAll} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {readFileSync} from 'node:fs';

vi.mock('server-only',()=>({}));
import {Markdown,QuotedParagraph,linkTarget,parseMarkdown} from '@/lib/legal/markdown';
import {createConsentToken,requiresConsent,verifyConsentToken,CONSENT_MAX_AGE_SECONDS} from '@/lib/server/legal-consent';
import {CONSENT_REQUIRED_SINCE,LEGAL_VERSION} from '@/lib/legal/version';
import {createSupabaseHarness} from './supabase-harness';

const html=(source:string)=>renderToStaticMarkup(<Markdown source={source}/>);

describe('legal Markdown',()=>{
 test('headings, paragraphs, emphasis, lists and links',()=>{
  const out=html('# Aviso\n\nTexto con **negritas** y *cursivas*.\nSigue el párrafo.\n\n## 1. Datos\n\n- uno\n- dos con [enlace](https://example.com/a)\n\n1. primero\n2. segundo\n\nEscríbenos a hola@tradingdata.tech o visita tradingdata.tech/terminos.');
  expect(out).toContain('<h1>Aviso</h1>');
  expect(out).toContain('<p>Texto con <strong>negritas</strong> y <em>cursivas</em>. Sigue el párrafo.</p>');
  expect(out).toContain('<h2>1. Datos</h2>');
  expect(out).toContain('<ul><li>uno</li><li>dos con <a href="https://example.com/a" target="_blank" rel="noopener noreferrer">enlace</a></li></ul>');
  expect(out).toContain('<ol><li>primero</li><li>segundo</li></ol>');
  expect(out).toContain('<a href="mailto:hola@tradingdata.tech">hola@tradingdata.tech</a>');
  expect(out).toContain('<a href="/terminos">tradingdata.tech/terminos</a>.');
 });
 test('raw HTML stays text, unsafe links are not links, escapes are honoured',()=>{
  const out=html('<script>alert(1)</script> [x](javascript:alert(1)) \\[PROVEEDORES\\] snake_case_word');
  expect(out).not.toContain('<script>');
  expect(out).toContain('&lt;script&gt;');
  expect(out).not.toContain('href="javascript');
  expect(out).toContain('[PROVEEDORES]');
  expect(out).toContain('snake_case_word');
  expect(linkTarget('//evil.example')).toBeNull();
  expect(linkTarget('https://www.tradingdata.tech/aviso-de-privacidad')).toEqual({internal:true,href:'/aviso-de-privacidad'});
 });
 test('hard breaks, quotes, rules and tables',()=>{
  const blocks=parseMarkdown('a  \nb\n\n> citado\n\n---\n\n| A | B |\n|---|---|\n| 1 | 2 |');
  expect(blocks.map(b=>b.type)).toEqual(['paragraph','quote','rule','table']);
  expect(html('a  \nb')).toBe('<p>a<br/>b</p>');
 });
 test('the simplified notice renders only its quoted paragraph',()=>{
  const out=renderToStaticMarkup(<QuotedParagraph source={'# Aviso simplificado\n\n> TradeData usa tus datos. Consulta tradingdata.tech/aviso-de-privacidad.'}/>);
  expect(out).toBe('TradeData usa tus datos. Consulta <a href="/aviso-de-privacidad">tradingdata.tech/aviso-de-privacidad</a>.');
 });
});

describe('consent token',()=>{
 beforeAll(()=>{process.env.SUPABASE_SECRET_KEY??='test-secret-key-for-consent-tokens';});
 test('valid only while fresh, untampered and for the current version',()=>{
  const now=Date.now(),token=createConsentToken(now);
  expect(token.split('.')[0]).toBe(LEGAL_VERSION);
  expect(verifyConsentToken(token,now+1000)).toBe(true);
  expect(verifyConsentToken(token,now+CONSENT_MAX_AGE_SECONDS*1000+1)).toBe(false);
  expect(verifyConsentToken(token.replace(LEGAL_VERSION,'2020-01-01'),now)).toBe(false);
  expect(verifyConsentToken(token.slice(0,-2)+'xx',now)).toBe(false);
  expect(verifyConsentToken(undefined)).toBe(false);
  expect(verifyConsentToken('a.b.c')).toBe(false);
 });
 test('only accounts created after the cut-off need consent',()=>{
  expect(requiresConsent({created_at:new Date(CONSENT_REQUIRED_SINCE.getTime()-1).toISOString()})).toBe(false);
  expect(requiresConsent({created_at:new Date(CONSENT_REQUIRED_SINCE.getTime()+1).toISOString()})).toBe(true);
 });
});

describe('registration enforcement in code',()=>{
 const route=readFileSync('src/app/api/auth/[...all]/route.ts','utf8');
 test('sign-up rejects requests without explicit consent before calling Supabase',()=>{
  expect(route.indexOf("if(data.acceptedTerms!==true)throw termsRequired();")).toBeGreaterThan(-1);
  expect(route.indexOf("if(data.acceptedTerms!==true)")).toBeLessThan(route.indexOf('client.auth.signUp('));
 });
 test('CompleteRegistration is still tracked once, only after a successful sign-up',()=>{
  const form=readFileSync('src/features/auth/auth-form.tsx','utf8');
  expect(form.match(/trackCompleteRegistration\(\)/g)).toHaveLength(1);
  expect(form).toContain('if(register&&result.registrationCreated&&!registrationTracked.current){registrationTracked.current=true;trackCompleteRegistration();}');
  expect(readFileSync('src/components/meta-pixel.tsx','utf8')).toContain("const pixelId='2345370079554367';");
 });
});

describe('profiles.terms_* migration',()=>{
 const a='11111111-1111-4111-8111-111111111111';
 let h:Awaited<ReturnType<typeof createSupabaseHarness>>;
 beforeAll(async()=>{h=await createSupabaseHarness([a]);await h.migrate(()=>true);});
 afterAll(()=>h.db.close());
 test('a signed-in user cannot set, change or clear acceptance; the server records it once',async()=>{
  await h.asUser(a,()=>h.db.query(`insert into public.profiles(id,name,terms_accepted_at,terms_version) values($1,'Ana',now(),'forged')`,[a]));
  const read=async()=>(await h.db.query<{v:string|null;t:string|null}>('select terms_version v,terms_accepted_at::text t from public.profiles where id=$1',[a])).rows[0];
  expect(await read()).toEqual({v:null,t:null});
  await h.db.query(`update public.profiles set terms_accepted_at='2026-12-12T10:00:00Z',terms_version='2026-11-19' where id=$1`,[a]);
  const recorded=await read();
  expect(recorded.v).toBe('2026-11-19');
  await h.asUser(a,()=>h.db.query(`update public.profiles set terms_version=null,terms_accepted_at=null,name='Ana B' where id=$1`,[a]));
  expect(await read()).toEqual(recorded);
  await h.db.query(`update public.profiles set terms_accepted_at=now(),terms_version='9999-01-01' where id=$1`,[a]);
  expect(await read()).toEqual(recorded);
  expect((await h.db.query<{name:string}>('select name from public.profiles where id=$1',[a])).rows[0].name).toBe('Ana B');
 });
});

describe('the legal documents in /legal',()=>{
 const text=(html:string)=>html.replace(/<\/?(code|strong|em|a)\b[^>]*>/g,'').replace(/<[^>]+>/g,' ').replace(/&quot;/g,'"').replace(/&#x27;/g,"'").replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
 // The source with Markdown syntax removed: what a reader should see, word for word.
 const plain=(md:string)=>md.split('\n').map(l=>/^#{1,6}\s/.test(l)?l.replace(/^#{1,6}\s+/,''):l.replace(/^\s*[-*]\s+/,'').replace(/^\s*\d+\.\s+/,'').replace(/^>\s?/,'')).join(' ').replace(/\*\*|\*|`/g,'').replace(/\\([[\]])/g,'$1').replace(/\s+/g,' ').trim();
 for(const name of ['aviso-de-privacidad','terminos']){
  test(`${name}: every word of the source is rendered, in order`,()=>{
   const source=readFileSync(`legal/${name}.md`,'utf8');
   const out=renderToStaticMarkup(<Markdown source={source} promoteHeadings/>);
   const strip=(s:string)=>s.replace(/\s+([.,;:])/g,'$1');
   const got=strip(text(out)),want=strip(plain(source));
   let at=0;while(at<want.length&&got[at]===want[at])at++;
   expect(got.slice(Math.max(0,at-40),at+60)).toBe(want.slice(Math.max(0,at-40),at+60));
   expect(got).toBe(want);
   expect(out.match(/<h1>/g)).toHaveLength(1);
   expect(out).not.toContain('PROVEEDORES');
  });
 }
 test('the privacy notice names the providers in place of the placeholder',()=>{
  expect(readFileSync('legal/aviso-de-privacidad.md','utf8')).toContain('Google (inicio de sesión con Google) y Supabase (base de datos, autenticación y almacenamiento de archivos).');
 });
 test('the simplified notice: only its paragraph, with a link to the privacy page',()=>{
  const out=renderToStaticMarkup(<QuotedParagraph source={readFileSync('legal/aviso-simplificado.md','utf8')}/>);
  expect(out.startsWith('TradeData, usará tus datos')).toBe(true);
  expect(out).not.toContain('simplificado');
  expect(out).toContain('<a href="/aviso-de-privacidad">tradingdata.tech/aviso-de-privacidad</a>.');
  expect(out).toContain('<a href="mailto:tradedata.contact1@gmail.com">');
 });
 test('the registration notice has the exact approved text and full-address links',()=>{
  const out=renderToStaticMarkup(<QuotedParagraph origin="https://www.tradingdata.tech" source={readFileSync('legal/aviso-simplificado.md','utf8')}/>);
  const text=out.replace(/<[^>]+>/g,'');
  expect(text).toBe('TradeData, usará tus datos para crear tu cuenta, guardar tu diario de trading y prestarte el servicio. De forma adicional, y solo si no te opones, los usaremos para medir y mostrar anuncios mediante Meta y para enviarte novedades. Puedes oponerte o limitar su uso escribiendo a tradedata.contact1@gmail.com. Consulta el aviso completo en tradingdata.tech/aviso-de-privacidad.');
  expect(out).toContain('<a href="mailto:tradedata.contact1@gmail.com">tradedata.contact1@gmail.com</a>');
  expect(out).toContain('<a href="https://www.tradingdata.tech/aviso-de-privacidad">tradingdata.tech/aviso-de-privacidad</a>.');
 });
});

describe('18+ in the consent token (Part 4)',()=>{
 beforeAll(()=>{process.env.SUPABASE_SECRET_KEY??='test-secret-key-for-consent-tokens';});
 test('the age flag is signed: present only when confirmed, and cannot be flipped',async()=>{
  const {readConsentToken}=await import('@/lib/server/legal-consent');
  const now=Date.now(),yes=createConsentToken(now,true),no=createConsentToken(now);
  expect(readConsentToken(yes,now)).toEqual({valid:true,ageConfirmed:true});
  expect(readConsentToken(no,now)).toEqual({valid:true,ageConfirmed:false});
  const parts=no.split('.');parts[3]='1';
  expect(readConsentToken(parts.join('.'),now)).toEqual({valid:false,ageConfirmed:false});
  expect(verifyConsentToken(yes,now)).toBe(true);
 });
});
