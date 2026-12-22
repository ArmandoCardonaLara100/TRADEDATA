'use client';

import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useRef,useState, type FormEvent, type ReactNode} from 'react';
import {ArrowLeft, ArrowRight, Eye, EyeOff, ShieldCheck} from 'lucide-react';

import {Button, ErrorMessage, Field} from '@/components/ui';
import {authClient} from '@/lib/auth-client';
import {useLanguage, type MessageKey} from '@/lib/i18n';
import {LanguageSelect, ThemeSelect} from '@/components/preference-controls';
import {Brand} from '@/components/app-shell';
import {trackCompleteRegistration} from '@/components/meta-pixel';
import {ConsentLabel, LegalLinks} from '@/components/legal-links';

function GoogleIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17"><path fill="#4285F4" d="M21.6 12.23c0-.71-.06-1.4-.18-2.07H12v3.91h5.38a4.6 4.6 0 0 1-2 3.02v2.54h3.24c1.9-1.75 2.98-4.33 2.98-7.4Z"/><path fill="#34A853" d="M12 22c2.7 0 4.97-.9 6.62-2.37l-3.24-2.54c-.9.6-2.05.96-3.38.96-2.6 0-4.81-1.76-5.6-4.13H3.06v2.62A10 10 0 0 0 12 22Z"/><path fill="#FBBC05" d="M6.4 13.92A6 6 0 0 1 6.08 12c0-.67.12-1.32.32-1.92V7.46H3.06A10 10 0 0 0 2 12c0 1.61.38 3.14 1.06 4.54l3.34-2.62Z"/><path fill="#EA4335" d="M12 5.95c1.47 0 2.79.5 3.83 1.5L18.7 4.57A9.62 9.62 0 0 0 12 2a10 10 0 0 0-8.94 5.46l3.34 2.62c.79-2.37 3-4.13 5.6-4.13Z"/></svg>;
}

export function AuthForm({register = false, initialErrorKey, privacyNotice}: {register?: boolean; initialErrorKey?: MessageKey; privacyNotice?: ReactNode}) {
  const router = useRouter();
  const {t} = useLanguage();
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState('');
  const [errorKey, setErrorKey] = useState<MessageKey|undefined>(initialErrorKey);
  const [show, setShow] = useState(false);
  const [notice, setNotice] = useState('');
  const [confirmationSent,setConfirmationSent]=useState(false);
  // Registration only: both sign-up buttons stay disabled until the Terms and the Privacy Notice are accepted (the server checks too).
  const [accepted,setAccepted]=useState(false);
  // 18+ (Part 4): optional at sign-up; without it the journal works but community posting stays closed.
  const [adult,setAdult]=useState(false);
  const blocked=register&&!accepted;
  const submitting=useRef(false);
  const registrationTracked=useRef(false);

  function authErrorKey(code?:string):MessageKey|undefined{
    return ({
      AUTH_EMAIL_RATE_LIMIT:'auth.emailRateLimit',
      AUTH_RATE_LIMIT:'auth.rateLimit',
      AUTH_EMAIL_NOT_CONFIRMED:'auth.emailNotConfirmed',
      AUTH_INVALID_CREDENTIALS:'auth.invalidCredentials',
      AUTH_REGISTRATION_FAILED:'auth.registrationFailure',
      TERMS_REQUIRED:'auth.termsRequired',
    } as Record<string,MessageKey>)[code||''];
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(submitting.current||confirmationSent||blocked)return;
    submitting.current=true;
    setBusy(true);
    setError('');
    setErrorKey(undefined);
    setNotice('');
    const form = new FormData(event.currentTarget);

    try {
      const credentials = {
        email: String(form.get('email')).trim(),
        password: String(form.get('password')),
      };
      const result = register
        ? await authClient.signUp.email({...credentials, name: String(form.get('name')).trim(), acceptedTerms: true, ageConfirmed: adult})
        : await authClient.signIn.email(credentials);
      if(result.error){const key=authErrorKey(result.error.code);if(key)setErrorKey(key);else setError(result.error.message||t('auth.signInFailure'));return;}
      if(register&&result.registrationCreated&&!registrationTracked.current){registrationTracked.current=true;trackCompleteRegistration();}
      if (result.requiresConfirmation) {setConfirmationSent(true);setNotice(t('auth.checkEmail'));return;}
      router.push('/dashboard');
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error?cause.message:t('auth.signInFailure'));
    } finally {
      submitting.current=false;
      setBusy(false);
    }
  }

  async function continueWithGoogle() {
    if (googleBusy || busy || blocked) return;
    setGoogleBusy(true);
    setError('');
    setErrorKey(undefined);
    setNotice('');
    const result = await authClient.signIn.google(register ? {acceptedTerms: true, ageConfirmed: adult} : undefined);
    if (result.error || !result.url) {
      setErrorKey('auth.googleError');
      setGoogleBusy(false);
      return;
    }
    window.location.assign(result.url);
  }

  return <div className="auth-page">
    <div className="auth-aside">
      <Link className="brand-home" href="/" aria-label={t('app.home')}><Brand/></Link>
      <div className="auth-statement">
        <span className="eyebrow">{t('auth.tagline')}</span>
        <h1>{t('auth.statement')}</h1>
        <p>{t('auth.support')}</p>
        <div className="auth-principles">{t('auth.principles').split('|').map(value=><span key={value}>{value}</span>)}</div>
      </div>
      <div className="auth-foot"><ShieldCheck size={17}/>{t('auth.private')}</div>
    </div>
    <main className="auth-main">
      <Link className="auth-home-link" href="/"><ArrowLeft size={15}/>{t('auth.home')}</Link>
      <div className="auth-preferences"><LanguageSelect compact/><ThemeSelect compact/></div><form className="auth-form" onSubmit={submit}>
        <div className="auth-mobile-brand">TRADEDATA</div>
        <span className="eyebrow">{register ? t('auth.start') : t('auth.welcome')}</span>
        <h2>{register ? t('auth.create') : t('auth.back')}</h2>
        <p>{register ? t('auth.createText') : t('auth.signInText')}</p>
        <ErrorMessage error={error || (errorKey ? t(errorKey) : '')}/>
        {notice && <p role="status">{notice}</p>}
        <Button type="button" variant="secondary" className="full-width oauth-button" loading={googleBusy} disabled={busy||blocked} aria-busy={googleBusy} onClick={continueWithGoogle}><GoogleIcon/>{googleBusy ? t('auth.googleLoading') : t('auth.google')}</Button>
        <div className="auth-divider"><span>{t('auth.orEmail')}</span></div>
        {register && <Field label={t('auth.name')}><input name="name" autoComplete="name" placeholder="Armando Cardona" required maxLength={80}/></Field>}
        <Field label={t('auth.email')}><input name="email" type="email" autoComplete="email" placeholder="you@example.com" required maxLength={254}/></Field>
        <div className="field">
          <label htmlFor="password">{t('auth.password')}</label>
          <div className="password-field">
            <input id="password" name="password" type={show ? 'text' : 'password'} autoComplete={register ? 'new-password' : 'current-password'} placeholder={register ? t('auth.passwordCreatePlaceholder') : t('auth.passwordPlaceholder')} minLength={register ? 12 : 1} maxLength={128} required/>
            {register && <small>{t('auth.passwordHint')}</small>}
            <button type="button" className="icon-button" aria-label={show ? t('common.hidePassword') : t('common.showPassword')} onClick={() => setShow(!show)}>{show ? <EyeOff size={18}/> : <Eye size={18}/>}</button>
          </div>
        </div>
        {register && <div className="consent-check"><input id="accept-terms" name="acceptedTerms" type="checkbox" checked={accepted} required onChange={event=>setAccepted(event.target.checked)}/><label htmlFor="accept-terms"><ConsentLabel/></label></div>}
        {register && <div className="consent-check"><input id="confirm-age" name="ageConfirmed" type="checkbox" checked={adult} onChange={event=>setAdult(event.target.checked)}/><label htmlFor="confirm-age">{t('auth.ageConfirm')}</label></div>}
        <Button loading={busy} disabled={googleBusy||confirmationSent||blocked} className="full-width">{confirmationSent?t('auth.confirmationSent'):(register ? t('auth.createButton') : t('auth.signIn'))}<ArrowRight size={17}/></Button>
        <p className="auth-switch">{register ? t('auth.existing') : t('auth.new')} <Link href={register ? '/login' : '/register'}>{register ? t('auth.signInLink') : t('auth.createLink')}</Link></p>
        {register && privacyNotice && <p className="auth-privacy-notice">{privacyNotice}</p>}
      </form>
      <div className="auth-main-foot"><span>{t('auth.disclaimer')}</span><LegalLinks/></div>
    </main>
  </div>;
}
