import {redirect} from 'next/navigation';
import {FundedAccounts} from '@/features/funded-accounts/funded-accounts';
/** The old bankroll tab (?tab=bankroll) now lives in the Simulador de fondeo. */
export default async function Page({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 if((await searchParams).tab==='bankroll')redirect('/funding-simulator#bankroll');
 return <FundedAccounts/>;
}
