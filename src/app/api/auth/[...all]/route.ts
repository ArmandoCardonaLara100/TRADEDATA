import {supabaseServer} from '@/lib/supabase/server';
import {handle,verifyOrigin,readJson,HttpError} from '@/lib/server/http';
import {z} from 'zod';
import {appUrl} from '@/lib/server/app-url';
import {NextResponse} from 'next/server';
import {admitUser,consentCookieOptions,CONSENT_COOKIE,createConsentToken,recordAcceptance} from '@/lib/server/legal-consent';
import {supabaseAdmin} from '@/lib/server/supabase-admin';
export const runtime='nodejs';
const credentials=z.object({email:z.email().max(254),password:z.string().min(1).max(128),name:z.string().trim().min(1).max(80).optional(),acceptedTerms:z.boolean().optional(),ageConfirmed:z.boolean().optional()});
const googleStart=z.object({acceptedTerms:z.boolean().optional(),ageConfirmed:z.boolean().optional()});
const termsRequired=()=>new HttpError(422,'Accept the Terms and Conditions and the Privacy Notice to create your account.','TERMS_REQUIRED');
export const POST=(request:Request)=>handle(async()=>{
 verifyOrigin(request);
 const client=await supabaseServer(),path=new URL(request.url).pathname;
 if(path==='/api/auth/sign-out'){
  const {error}=await client.auth.signOut({scope:'local'});
  if(error)throw new HttpError(503,'Could not sign out. Please try again.');
  return Response.json({});
 }
 if(path==='/api/auth/sign-in/google'){
  const {acceptedTerms,ageConfirmed}=googleStart.parse(await readJson(request).catch(()=>({})));
  const callback=new URL('/auth/callback',appUrl());
  callback.searchParams.set('flow','google');
  const {data,error}=await client.auth.signInWithOAuth({provider:'google',options:{redirectTo:callback.href}});
  if(error||!data.url)throw new HttpError(503,'Google sign-in could not be started. Please try again.');
  const response=NextResponse.json({url:data.url});
  // Consent from /register rides along the Google redirect in a signed, HTTP-only cookie; sign-ins from /login carry none.
  if(acceptedTerms===true)response.cookies.set(CONSENT_COOKIE,createConsentToken(Date.now(),ageConfirmed===true),consentCookieOptions);
  else response.cookies.set(CONSENT_COOKIE,'',{...consentCookieOptions,maxAge:0});
  return response;
 }
 if(!['/api/auth/sign-in/email','/api/auth/sign-up/email'].includes(path))throw new HttpError(404,'Authentication route not found.');
 const data=credentials.parse(await readJson(request));
 if(path==='/api/auth/sign-up/email'){
  if(data.acceptedTerms!==true)throw termsRequired();
  if(data.password.length<12||!data.name)throw new HttpError(422,'Enter your name and a password of at least 12 characters.');
  const {data:result,error}=await client.auth.signUp({email:data.email,password:data.password,options:{
   data:{name:data.name},emailRedirectTo:new URL('/auth/callback',appUrl()).href,
  }});
  if(error){
   if(error.code==='over_email_send_rate_limit')throw new HttpError(429,'A confirmation email was requested too recently. Check your inbox or wait before trying again.','AUTH_EMAIL_RATE_LIMIT');
   if(error.status===429)throw new HttpError(429,'Too many authentication attempts. Wait a moment before trying again.','AUTH_RATE_LIMIT');
   throw new HttpError(400,'Registration could not be completed. Check your details and try again.','AUTH_REGISTRATION_FAILED');
  }
  const registrationCreated=Boolean(result.user&&(result.session||(result.user.identities?.length??0)>0));
  // A new account gets its acceptance at creation (server time). An address that is already registered gets nothing.
  if(registrationCreated&&result.user){
   try{await recordAcceptance(result.user,data.ageConfirmed===true);}
   catch{
    await client.auth.signOut({scope:'local'});
    await supabaseAdmin().auth.admin.deleteUser(result.user.id);
    throw new HttpError(503,'Registration could not be completed. Please try again.','AUTH_REGISTRATION_FAILED');
   }
  }
  return Response.json({requiresConfirmation:!result.session,registrationCreated});
 }
 const {data:session,error}=await client.auth.signInWithPassword({email:data.email,password:data.password});
 if(error){
  if(error.status===429)throw new HttpError(429,'Too many sign-in attempts. Wait a moment before trying again.','AUTH_RATE_LIMIT');
  if(error.code==='email_not_confirmed')throw new HttpError(401,'Confirm your email before signing in.','AUTH_EMAIL_NOT_CONFIRMED');
  throw new HttpError(401,'Unable to sign in. Check your email and password.','AUTH_INVALID_CREDENTIALS');
 }
 if(await admitUser(client,session.user)!=='ok')throw termsRequired();
 return Response.json({});
});
