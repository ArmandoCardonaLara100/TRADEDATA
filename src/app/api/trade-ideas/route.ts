import {after} from 'next/server';
import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {checkRiskAlerts,saveTradeIdea} from '@/lib/server/repository';
import {recordAnalyticsEvent} from '@/lib/server/analytics';
export const POST=(request:Request)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();const trades=await saveTradeIdea(user.id,await readJson(request));after(()=>Promise.all([recordAnalyticsEvent('trading_journal','trade_created'),checkRiskAlerts(user.id,[...new Set(trades.map(t=>t.accountId))])]));return Response.json(trades,{status:201});});
