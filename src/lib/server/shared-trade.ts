import 'server-only';

import {classify} from '@/lib/analytics/journal';
import {realizedR} from '@/lib/analytics/risk';
import {evidencePathForSlot,EVIDENCE_SLOTS} from '@/lib/evidence';
import {supabaseAdmin} from '@/lib/server/supabase-admin';
import {hashShareToken,SHARE_TOKEN_PATTERN} from '@/lib/server/share-token';
import type {SharedTrade} from '@/types/shared-trade';

type SharedLookup={trade:SharedTrade;paths:[string,string,string,string]};

/**
 * Server-only capability lookup. Knowing the link is not enough: public.card_access decides with the
 * signed-in viewer (or none) — private cards only for their owner, "amigos" only for mutual follows, nothing
 * while in review or hidden, nothing between blocked users. The returned shape is an explicit allowlist.
 */
export async function getSharedTrade(token:string,viewerId:string|null):Promise<SharedLookup|null>{
 if(!SHARE_TOKEN_PATTERN.test(token))return null;
 const db=supabaseAdmin(),hash=hashShareToken(token);
 const share=await db.from('trade_shares').select('*').eq('token_hash',hash).eq('enabled',true).maybeSingle();
 if(share.error)throw share.error;if(!share.data)return null;
 const s=share.data as unknown as {id:string;trade_id:string;user_id:string;visibility:SharedTrade['visibility'];show_amounts:boolean;show_screenshot:boolean;note:string|null;moderation_status:SharedTrade['state']};
 const access=await (db.rpc as unknown as (n:string,a:Record<string,unknown>)=>Promise<{data:string|null;error:unknown}>)('card_access',{p_share:s.id,p_viewer:viewerId});
 if(access.error)throw access.error;
 if(access.data!=='owner'&&access.data!=='public'&&access.data!=='friend')return null;
 const result=await db.from('trades').select('accountId,date,symbol,riskPercent,pnl,commission,direction,entryPrice,stopPrice,lots,pointValue,evidencePath,additionalEvidencePaths').eq('id',s.trade_id).maybeSingle();
 if(result.error)throw result.error;if(!result.data)return null;
 const row=result.data as unknown as Record<string,unknown>&{accountId:string;date:string|null;symbol:string;pnl:string|null;direction:string};
 const account=await db.from('trading_accounts').select('currency,breakEvenBand,initialBalance,defaultRiskPercent').eq('id',row.accountId).maybeSingle();
 if(account.error)throw account.error;if(!account.data)return null;
 const owner=await db.from('profiles').select('name,username' as 'name').eq('id',s.user_id).maybeSingle() as unknown as {data:{name:string|null;username:string|null}|null};
 const paths=Array.from({length:EVIDENCE_SLOTS},(_,index)=>s.show_screenshot?evidencePathForSlot(row as never,index+1):'') as [string,string,string,string];
 const pnl=row.pnl===null?null:String(row.pnl);
 return {paths,trade:{
  shareId:s.id,access:access.data,visibility:s.visibility,state:s.moderation_status,date:row.date,symbol:row.symbol,direction:row.direction as SharedTrade['direction'],
  outcome:classify(pnl,String(account.data.breakEvenBand)),realizedR:realizedR(row as never,account.data as never),
  result:s.show_amounts||access.data==='owner'?pnl:null,currency:String(account.data.currency),note:s.note??'',
  evidence:paths.map(Boolean) as SharedTrade['evidence'],
  owner:{username:owner.data?.username??null,name:owner.data?.name||owner.data?.username||'Trader',id:viewerId?s.user_id:null},
 }};
}

export async function getSharedEvidence(token:string,slot:number,viewerId:string|null){
 if(!Number.isInteger(slot)||slot<1||slot>EVIDENCE_SLOTS)return null;
 const shared=await getSharedTrade(token,viewerId),path=shared?.paths[slot-1];
 if(!path)return null;
 const {data,error}=await supabaseAdmin().storage.from('trade-evidence').download(path);
 if(error||!data)return null;
 return data;
}
