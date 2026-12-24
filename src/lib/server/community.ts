import 'server-only';
import {z} from 'zod';
import {supabaseServer} from '@/lib/supabase/server';
import {HttpError} from './http';
import {check} from './repository';
import {MARKETS,METHODOLOGIES,PERIODS,PROFILE_METRICS,REPORT_REASONS,RULES_VERSION} from '@/lib/community/rules';

/** Every call runs as the signed-in user: the database functions take the actor from the session, never from the request. */
export async function call<T>(name:string,args:Record<string,unknown>={}):Promise<T>{
 const db=await supabaseServer(),result=await (db.rpc as unknown as (n:string,a:Record<string,unknown>)=>Promise<{data:unknown;error:{code:string;message:string}|null}>)(name,args);
 if(result.error){
  // Without the closed beta, community content does not exist for this user: 404, never a hint.
  if(/^COMMUNITY_BETA:/.test(result.error.message))throw new HttpError(404,'Not found.');
  const gate=/^(COMMUNITY_[A-Z_]+): (.*)$/.exec(result.error.message);if(gate)throw new HttpError(gate[1].startsWith('COMMUNITY_LIMIT')?429:403,gate[2],gate[1]);
  if(result.error.code==='P0002')throw new HttpError(404,result.error.message);
  if(result.error.code==='22023')throw new HttpError(422,result.error.message);
  if(result.error.code==='54000')throw new HttpError(429,result.error.message);
  if(result.error.code==='42501')throw new HttpError(403,result.error.message);
  check(result.error);
 }
 return result.data as T;
}
const uuid=z.uuid();
export const communityStatus=()=>call<Record<string,unknown>>('community_status');
export async function acceptRules(raw:unknown){const {version,language}=z.object({version:z.literal(RULES_VERSION),language:z.enum(['es','en'])}).parse(raw);return {acceptedAt:await call<string>('accept_community_rules',{p_version:version,p_language:language})};}
export const confirmAge=async()=>({confirmedAt:await call<string>('confirm_age')});
export async function report(raw:unknown){
 const d=z.object({targetType:z.enum(['profile','card','post','comment','community_post','community_comment']),targetId:uuid,reason:z.enum(REPORT_REASONS),details:z.string().max(500).optional()}).parse(raw);
 return {id:await call<string>('report_content',{p_type:d.targetType,p_id:d.targetId,p_reason:d.reason,p_details:d.details??null})};
}
export async function block(raw:unknown){const d=z.object({userId:uuid,block:z.boolean()}).parse(raw);return {blocked:await call<boolean>('block_user',{p_user:d.userId,p_block:d.block})};}
export async function follow(raw:unknown){const d=z.object({userId:uuid,follow:z.boolean()}).parse(raw);return {relation:await call<string>('follow_user',{p_user:d.userId,p_follow:d.follow})};}
export const connections=()=>call<Record<string,unknown>>('my_connections');
export const profileSchema=z.object({
 visibility:z.enum(['private','public']),country:z.string().regex(/^[A-Z]{2}$/).nullable(),
 markets:z.array(z.enum(MARKETS)).max(MARKETS.length),instruments:z.array(z.string().trim().min(1).max(20).regex(/^[A-Za-z0-9._/-]+$/)).max(12),
 methodology:z.array(z.enum(METHODOLOGIES)).max(METHODOLOGIES.length),statsAccountId:uuid.nullable(),statsPeriod:z.enum(PERIODS),
 statsMetrics:z.array(z.enum(PROFILE_METRICS)).max(PROFILE_METRICS.length),showMoney:z.boolean(),
});
export async function ownCommunityProfile(userId:string){
 const db=await supabaseServer(),r=await db.from('community_profiles' as never).select('*').eq('user_id',userId).maybeSingle();check(r.error);
 const row=(r.data??{}) as Record<string,unknown>;
 return {visibility:(row.visibility as string)??'private',country:(row.country as string)??null,markets:(row.markets as string[])??[],instruments:(row.instruments as string[])??[],methodology:(row.methodology as string[])??[],
  statsAccountId:(row.stats_account_id as string)??null,statsPeriod:(row.stats_period as string)??'all',statsMetrics:(row.stats_metrics as string[])??[],showMoney:row.show_money===true};
}
export async function saveCommunityProfile(userId:string,raw:unknown){await call('save_community_profile',{p_data:profileSchema.parse(raw)});return ownCommunityProfile(userId);}
export const moderationQueue=()=>call<Record<string,unknown>>('moderation_queue');
export async function moderate(raw:unknown){
 const d=z.object({action:z.enum(['hide','restore','approve','warn','suspend','unsuspend','dismiss']),targetType:z.enum(['profile','card','post','comment','user','community_post','community_comment']),targetId:uuid,
  reason:z.string().trim().min(3).max(500),reportId:uuid.optional(),days:z.union([z.literal(1),z.literal(7)]).nullable().optional()}).parse(raw);
 return call<Record<string,unknown>>('moderate',{p_action:d.action,p_type:d.targetType,p_id:d.targetId,p_reason:d.reason,p_report:d.reportId??null,p_days:d.days??null});
}
