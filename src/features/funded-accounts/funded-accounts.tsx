'use client';
import {useAnalyticsView} from '@/lib/analytics/client';
import {AccountStagesView} from './account-stages';
/** Cuentas fondeadas: phases, limits and payouts. The bankroll planner moved to the Simulador de fondeo (Part 3). */
export function FundedAccounts(){
 useAnalyticsView('funded_accounts','funded_accounts_viewed');
 return <AccountStagesView/>;
}
