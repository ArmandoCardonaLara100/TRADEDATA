import 'server-only';

import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import type {SupabaseClient,User} from '@supabase/supabase-js';

import type {Database} from '@/lib/supabase/database';
import {ensureProfile} from '@/lib/supabase/profile';
import {CONSENT_REQUIRED_SINCE,LEGAL_VERSION} from '@/lib/legal/version';
import {supabaseAdmin} from './supabase-admin';

/** Short-lived, signed, HTTP-only cookie that carries the sign-up consent across the Google redirect. */
export const CONSENT_COOKIE='td_terms_consent';
export const CONSENT_COOKIE_PATH='/auth/callback';
export const CONSENT_MAX_AGE_SECONDS=15*60;

function consentKey(){
 const secret=process.env.SUPABASE_SECRET_KEY;
 if(!secret)throw new Error('SUPABASE_SECRET_KEY is required to record legal consent.');
 return createHash('sha256').update(`tradedata:legal-consent:v1:${secret}`).digest();
}
const sign=(payload:string)=>createHmac('sha256',consentKey()).update(payload).digest('base64url');

/** Value is version.issuedAt.nonce.age.signature: no personal data (age is 1 when the person confirmed 18+). */
export function createConsentToken(now=Date.now(),ageConfirmed=false){
 const payload=`${LEGAL_VERSION}.${now}.${randomBytes(16).toString('base64url')}.${ageConfirmed?1:0}`;
 return `${payload}.${sign(payload)}`;
}

export function verifyConsentToken(token:string|undefined,now=Date.now()){return readConsentToken(token,now).valid;}
/** The token's validity and whether it carries the 18+ confirmation. */
export function readConsentToken(token:string|undefined,now=Date.now()):{valid:boolean;ageConfirmed:boolean}{
 const no={valid:false,ageConfirmed:false};
 if(!token||token.length>200)return no;
 const parts=token.split('.');
 if(parts.length!==5)return no;
 const [version,issued,nonce,age,signature]=parts,payload=`${version}.${issued}.${nonce}.${age}`;
 const expected=Buffer.from(sign(payload)),given=Buffer.from(signature);
 if(expected.length!==given.length||!timingSafeEqual(expected,given))return no;
 const issuedAt=Number(issued);
 const valid=version===LEGAL_VERSION&&Number.isFinite(issuedAt)&&issuedAt<=now+60_000&&now-issuedAt<=CONSENT_MAX_AGE_SECONDS*1000;
 return {valid,ageConfirmed:valid&&age==='1'};
}

export const consentCookieOptions={httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax' as const,path:CONSENT_COOKIE_PATH,maxAge:CONSENT_MAX_AGE_SECONDS};

/** Accounts created before consent existed are never asked for it. */
export function requiresConsent(user:Pick<User,'created_at'>){
 const created=Date.parse(user.created_at);
 return !Number.isFinite(created)||created>=CONSENT_REQUIRED_SINCE.getTime();
}

function profileName(user:User){return String(user.user_metadata?.name||user.user_metadata?.full_name||user.email?.split('@')[0]||'Trader').slice(0,80);}

/** Records acceptance with the server's clock; an acceptance already recorded is never overwritten. */
export async function recordAcceptance(user:User,ageConfirmed=false){
 const db=supabaseAdmin(),acceptedAt=new Date().toISOString();
 const {error:insertError}=await db.from('profiles').upsert({id:user.id,name:profileName(user),terms_accepted_at:acceptedAt,terms_version:LEGAL_VERSION},{onConflict:'id',ignoreDuplicates:true});
 if(insertError)throw new Error('Could not record legal acceptance.');
 const {error}=await db.from('profiles').update({terms_accepted_at:acceptedAt,terms_version:LEGAL_VERSION}).eq('id',user.id).is('terms_accepted_at',null);
 if(error)throw new Error('Could not record legal acceptance.');
 // 18+ confirmed in the sign-up form (server clock, never overwritten).
 if(ageConfirmed){const {error:ageError}=await db.from('profiles').update({age_confirmed_at:acceptedAt,age_confirmation_source:'registration'} as never).eq('id',user.id).is('age_confirmed_at' as never,null);
  if(ageError)throw new Error('Could not record the age confirmation.');}
}

async function acceptance(client:SupabaseClient<Database>,userId:string){
 const {data,error}=await client.from('profiles').select('terms_version').eq('id',userId).maybeSingle();
 if(error)throw new Error('Could not check legal acceptance.');
 return {hasProfile:Boolean(data),accepted:Boolean(data?.terms_version)};
}

/** True when this user may use TradeData: created before consent existed, or accepted it. */
export async function hasAccepted(client:SupabaseClient<Database>,user:Pick<User,'id'|'created_at'>){
 if(!requiresConsent(user))return true;
 return (await acceptance(client,user.id)).accepted;
}

export type Admission='ok'|'consent_required';

/**
 * Lets a freshly signed-in user in. New accounts (created after consent became required) need a
 * recorded acceptance, or a valid consent token from /register to record one now. An account
 * created without consent (Google from the login page, or Supabase called directly) is removed
 * if it has no profile yet, so no unauthorized account is left behind.
 */
export async function admitUser(client:SupabaseClient<Database>,user:User,consentToken?:string):Promise<Admission>{
 if(!requiresConsent(user)){await ensureProfile(client,user);return 'ok';}
 const state=await acceptance(client,user.id);
 if(state.accepted)return 'ok';
 const consent=readConsentToken(consentToken);
 if(consent.valid){await recordAcceptance(user,consent.ageConfirmed);return 'ok';}
 await client.auth.signOut({scope:'local'});
 if(!state.hasProfile){
  const {error}=await supabaseAdmin().auth.admin.deleteUser(user.id);
  if(error)console.error('legal-consent: could not remove an account created without consent',{userId:user.id});
 }
 return 'consent_required';
}
