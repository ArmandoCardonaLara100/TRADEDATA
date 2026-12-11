import {AuthForm} from '@/features/auth/auth-form';
import {currentUser} from '@/lib/server/http';
import {readLegalDocument} from '@/lib/legal/documents';
import {QuotedParagraph} from '@/lib/legal/markdown';
import {redirect} from 'next/navigation';
export const dynamic='force-dynamic';
export default async function Register({searchParams}:{searchParams:Promise<{authError?:string}>}){
 if(await currentUser())redirect('/dashboard');
 const params=await searchParams;
 const notice=<QuotedParagraph source={await readLegalDocument('aviso-simplificado')} origin="https://www.tradingdata.tech"/>;
 return <AuthForm register initialErrorKey={params.authError==='terms'?'auth.termsRequired':undefined} privacyNotice={notice}/>;
}
