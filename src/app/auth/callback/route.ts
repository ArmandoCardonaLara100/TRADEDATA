import {NextResponse, type NextRequest} from 'next/server';
import {supabaseServer} from '@/lib/supabase/server';
import {admitUser,CONSENT_COOKIE,consentCookieOptions} from '@/lib/server/legal-consent';
import {appUrl} from '@/lib/server/app-url';
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code');
  const failure = request.nextUrl.searchParams.get('flow') === 'google' ? 'oauth' : 'confirmation';
  const redirectUrl = (path: string) => new URL(path,appUrl());
  // The consent cookie is single-use: cleared whatever the outcome.
  const done = (url: URL) => {const response = NextResponse.redirect(url); response.cookies.set(CONSENT_COOKIE,'',{...consentCookieOptions,maxAge:0}); return response;};
  if (code) {
    const client = await supabaseServer();
    const {data,error} = await client.auth.exchangeCodeForSession(code);
    if (!error && data.user) {
      let admission;
      try { admission = await admitUser(client,data.user,request.cookies.get(CONSENT_COOKIE)?.value); }
      catch { return done(redirectUrl(`/login?authError=${failure}`)); }
      // A new account without consent is not created: send the person to /register to accept first.
      if (admission === 'consent_required') return done(redirectUrl('/register?authError=terms'));
      return done(redirectUrl('/dashboard'));
    }
  }
  return done(redirectUrl(`/login?authError=${failure}`));
}
