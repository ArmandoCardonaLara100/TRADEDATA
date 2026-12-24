import 'server-only';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {classify} from '@/lib/analytics/journal';
import {realizedR} from '@/lib/analytics/risk';
import {MAX_EVIDENCE_BYTES,evidenceExtension} from '@/lib/evidence';
import {supabaseAdmin} from '@/lib/server/supabase-admin';
import {supabaseServer} from '@/lib/supabase/server';
import {HttpError} from './http';
import {check} from './repository';
import {call} from './community';
import {THREAD_TAGS,type CommunityCard,type CommunityDetail,type CommunityInvite,type CommunityMember,type CommunityPost,type CommunityPostDetail,type CommunitySummary,type ShareableCard} from '@/types/community';

/**
 * Community Step 11 (closed beta). Every rule lives in the database functions of migration 20261229120000;
 * this module validates input shapes, handles images (type, size, private bucket) and builds trade cards from
 * the existing Compartir allowlist. A user without the beta gets 404 from every function (see call()).
 */
export const MEDIA_BUCKET='community-media';
const slug=z.string().regex(/^[a-z0-9-]{2,40}$/),uuid=z.uuid();

export async function hasCommunityBeta(){
 try{const s=await call<{beta?:boolean}|null>('community_status');return Boolean(s?.beta);}catch{return false;}
}
export async function requireCommunityBeta(){if(!await hasCommunityBeta())throw new HttpError(404,'Not found.');}

export const directory=(raw:unknown)=>call<CommunitySummary[]>('community_directory',{p_query:z.string().max(60).catch('').parse(raw)});
export const detail=(s:string)=>call<CommunityDetail>('community_detail',{p_slug:slug.parse(s)});
export async function setMembership(s:string,raw:unknown){const {join}=z.object({join:z.boolean()}).parse(raw);return call<{joined:boolean;members:number}>('join_community',{p_slug:slug.parse(s),p_join:join});}
export async function members(s:string,offset:unknown){return call<{total:number;items:CommunityMember[]}>('community_member_list',{p_slug:slug.parse(s),p_offset:z.coerce.number().int().min(0).catch(0).parse(offset),p_limit:30});}

const feedQuery=z.object({scope:z.enum(['community','home']).default('community'),slug:slug.optional(),kind:z.enum(['post','thread']).default('post'),sort:z.enum(['recent','top']).default('recent'),
 tag:z.enum(THREAD_TAGS as [string,...string[]]).optional(),filter:z.enum(['all','unanswered','resolved']).default('all'),before:z.iso.datetime({offset:true}).optional(),beforeId:uuid.optional(),offset:z.coerce.number().int().min(0).max(5000).default(0)});
export const FEED_PAGE=20;
export async function feed(params:Record<string,string|undefined>,viewerId:string){
 const d=feedQuery.parse(params);
 if(d.scope==='community'&&!d.slug)throw new HttpError(422,'Choose a community.');
 const raw=await call<(Omit<CommunityPost,'card'>&{card:{shareId:string;access:string}|null})[]>('community_feed',{p_scope:d.scope,p_slug:d.slug??null,p_kind:d.kind,p_sort:d.sort,p_tag:d.tag??null,
  p_filter:d.filter,p_before:d.before??null,p_before_id:d.beforeId??null,p_offset:d.offset,p_limit:FEED_PAGE});
 const items=await withCards(raw,viewerId);
 const last=items.at(-1);
 return {items,next:items.length<FEED_PAGE?null:d.sort==='top'?{offset:d.offset+items.length}:{before:last!.createdAt,beforeId:last!.id}};
}
export async function postDetail(id:string,viewerId:string){
 const raw=await call<Omit<CommunityPostDetail,'card'>&{card:{shareId:string;access:string}|null}>('community_post_detail',{p_id:uuid.parse(id)});
 return (await withCards([raw],viewerId))[0] as CommunityPostDetail;
}

/**
 * Cards for a page of posts in three queries (shares, trades, accounts), not one per post. The database already
 * decided the viewer's access (card_access); only owner/public/friend cards get details, the rest say unavailable.
 */
const OPEN=new Set(['owner','public','friend']);
async function withCards<T extends {card:{shareId:string;access:string}|null}>(posts:T[],viewerId:string):Promise<(Omit<T,'card'>&{card:CommunityCard|null})[]>{
 const open=posts.map(p=>p.card).filter((c):c is {shareId:string;access:string}=>Boolean(c&&OPEN.has(c.access)));
 const cards=new Map<string,CommunityCard>();
 if(open.length){
  const db=supabaseAdmin(),ids=[...new Set(open.map(c=>c.shareId))];
  const shares=await db.from('trade_shares').select('id,trade_id,user_id,show_amounts,note' as 'id').in('id',ids);if(shares.error)throw shares.error;
  const shareRows=(shares.data??[]) as unknown as {id:string;trade_id:string;user_id:string;show_amounts:boolean;note:string|null}[];
  const trades=await db.from('trades').select('id,accountId,date,symbol,riskPercent,pnl,commission,direction,entryPrice,stopPrice,lots,pointValue').in('id',shareRows.map(s=>s.trade_id));if(trades.error)throw trades.error;
  const tradeRows=(trades.data??[]) as unknown as (Record<string,unknown>&{id:string;accountId:string;date:string|null;symbol:string;pnl:string|null;direction:string})[];
  const accounts=await db.from('trading_accounts').select('id,currency,breakEvenBand,initialBalance,defaultRiskPercent').in('id',[...new Set(tradeRows.map(t=>t.accountId))]);if(accounts.error)throw accounts.error;
  const accountRows=(accounts.data??[]) as unknown as {id:string;currency:string;breakEvenBand:string;initialBalance:string;defaultRiskPercent:string|null}[];
  for(const c of open){
   const s=shareRows.find(x=>x.id===c.shareId),t=s&&tradeRows.find(x=>x.id===s.trade_id),a=t&&accountRows.find(x=>x.id===t.accountId);if(!s||!t||!a)continue;
   const pnl=t.pnl===null?null:String(t.pnl),balance=Number(a.initialBalance),access=c.access as 'owner'|'public'|'friend';
   cards.set(c.shareId,{shareId:c.shareId,available:true,access,symbol:t.symbol,date:t.date,direction:(t.direction==='long'||t.direction==='short'?t.direction:'') as 'long'|'short'|'',
    outcome:classify(pnl,String(a.breakEvenBand)),realizedR:realizedR(t as never,a as never),resultPct:pnl!==null&&balance>0?Number(pnl)/balance*100:null,
    result:s.show_amounts||access==='owner'||s.user_id===viewerId?pnl:null,currency:String(a.currency),note:s.note??''});
  }
 }
 // Each post uses its own access answer: details only when that answer allows them.
 return posts.map(p=>({...p,card:p.card?(OPEN.has(p.card.access)?cards.get(p.card.shareId):undefined)??{shareId:p.card.shareId,available:false}:null}));
}

/** The signed-in user's cards that can go into a post (Amigos or Público). */
export async function shareableCards(userId:string):Promise<ShareableCard[]>{
 const db=await supabaseServer();
 const r=await db.from('trade_shares').select('id,visibility,trade_id,updated_at' as 'id').eq('user_id',userId).eq('enabled',true).in('visibility' as never,['friends','public'] as never).order('updated_at' as never,{ascending:false}).limit(50);check(r.error);
 const rows=(r.data??[]) as unknown as {id:string;visibility:'friends'|'public';trade_id:string}[];if(!rows.length)return [];
 const t=await db.from('trades').select('id,symbol,date').in('id',rows.map(x=>x.trade_id));check(t.error);
 return rows.map(x=>{const tr=(t.data??[]).find(y=>y.id===x.trade_id);return {shareId:x.id,visibility:x.visibility,symbol:tr?.symbol??'',date:tr?.date??null};});
}

/** Images: PNG, JPEG or WebP (checked by their bytes), at most 4 MB, stored privately under the author's folder. */
const IMAGE_TYPES=new Set(['png','jpg','webp']);
async function uploadImages(userId:string,files:File[]){
 const paths:string[]=[];const db=supabaseAdmin();
 try{
  for(const file of files){
   if(file.size<1||file.size>MAX_EVIDENCE_BYTES)throw new HttpError(413,'Use images smaller than 4 MB.');
   const bytes=new Uint8Array(await file.arrayBuffer()),ext=evidenceExtension(file.type,bytes);
   if(!ext||!IMAGE_TYPES.has(ext))throw new HttpError(415,'Use PNG, JPEG or WebP images.');
   const path=`${userId}/${randomUUID()}.${ext}`;
   const up=await db.storage.from(MEDIA_BUCKET).upload(path,bytes,{contentType:file.type,upsert:false});if(up.error)throw up.error;
   paths.push(path);
  }
  return paths;
 }catch(error){await removeImages(paths);throw error;}
}
async function removeImages(paths:string[]){if(paths.length)await supabaseAdmin().storage.from(MEDIA_BUCKET).remove(paths).catch(()=>null);}
const files=(form:FormData,name:string)=>form.getAll(name).filter((f):f is File=>typeof f==='object'&&f!==null&&'arrayBuffer' in f&&(f as File).size>0);

const postForm=z.object({slug,kind:z.enum(['post','thread']),title:z.string().trim().max(140).optional(),body:z.string().trim().min(1).max(5000),
 tag:z.enum(THREAD_TAGS as [string,...string[]]).optional(),shareId:uuid.optional()});
export async function createPost(userId:string,form:FormData){
 const field=(k:string)=>{const v=form.get(k);return typeof v==='string'&&v!==''?v:undefined;};
 const d=postForm.parse({slug:field('slug'),kind:field('kind'),title:field('title'),body:field('body'),tag:field('tag'),shareId:field('shareId')});
 const images=files(form,'images');
 if(images.length>4)throw new HttpError(422,'Up to 4 images.');
 if(d.kind==='thread'&&(images.length||d.shareId))throw new HttpError(422,'Threads have text only.');
 if(d.kind==='post'&&d.body.length>2000)throw new HttpError(422,'Posts have up to 2,000 characters.');
 // Cheap checks first (beta, membership) so a refused post never uploads anything.
 await requireCommunityBeta();
 const paths=await uploadImages(userId,images);
 try{return await call<{id:string;state:string}>('create_community_post',{p_slug:d.slug,p_kind:d.kind,p_title:d.title??null,p_body:d.body,p_tag:d.tag??null,p_share:d.shareId??null,p_images:paths});}
 catch(error){await removeImages(paths);throw error;}
}
const commentForm=z.object({body:z.string().trim().min(1).max(2000),parentId:uuid.optional()});
export async function createComment(userId:string,postId:string,form:FormData){
 const field=(k:string)=>{const v=form.get(k);return typeof v==='string'&&v!==''?v:undefined;};
 const d=commentForm.parse({body:field('body'),parentId:field('parentId')}),images=files(form,'image');
 if(images.length>1)throw new HttpError(422,'One image per comment.');
 await requireCommunityBeta();
 const paths=await uploadImages(userId,images);
 try{return await call<{id:string;state:string}>('create_community_comment',{p_post:uuid.parse(postId),p_parent:d.parentId??null,p_body:d.body,p_image:paths[0]??null});}
 catch(error){await removeImages(paths);throw error;}
}
export async function react(postId:string,raw:unknown){const {on}=z.object({on:z.boolean()}).parse(raw);return call<{reacted:boolean;count:number}>('react_community_post',{p_post:uuid.parse(postId),p_on:on});}
export async function markUseful(postId:string,raw:unknown){const {commentId}=z.object({commentId:uuid.nullable()}).parse(raw);return call<{usefulCommentId:string|null;resolved:boolean}>('mark_useful_answer',{p_thread:uuid.parse(postId),p_comment:commentId});}
export async function redeemInvite(raw:unknown){const {code}=z.object({code:z.string().trim().min(1).max(40)}).parse(raw);return call<{status:'ok'|'already'|'invalid'|'limit'}>('redeem_community_invite',{p_code:code});}

/** An image of a post or comment, only for a viewer who may see that content now (hidden content: none). */
export async function media(kind:string,id:string,index:number,viewerId:string){
 if(!['post','comment'].includes(kind)||!uuid.safeParse(id).success||!Number.isInteger(index)||index<1||index>4)return null;
 const db=supabaseAdmin(),r=await (db.rpc as unknown as (n:string,a:Record<string,unknown>)=>Promise<{data:string|null;error:unknown}>)('community_media_path',{p_kind:kind,p_id:id,p_index:index,p_viewer:viewerId});
 if(r.error)throw r.error;if(!r.data)return null;
 const file=await db.storage.from(MEDIA_BUCKET).download(r.data);
 return file.error||!file.data?null:file.data;
}

// Administrators (each database function checks the role itself).
export const listInvites=()=>call<CommunityInvite[]>('admin_list_invites');
export async function createInvite(raw:unknown){
 const d=z.object({code:z.string().trim().max(32).optional(),note:z.string().trim().max(200).optional(),expiresAt:z.iso.datetime({offset:true}).nullable().optional(),maxUses:z.number().int().min(1).max(10000).nullable().optional()}).parse(raw);
 return call<{id:string;code:string}>('admin_create_invite',{p_code:d.code??'',p_note:d.note??null,p_expires:d.expiresAt??null,p_max_uses:d.maxUses??null});
}
export async function revokeInvite(raw:unknown){const {id}=z.object({id:uuid}).parse(raw);await call('admin_revoke_invite',{p_id:id});return {ok:true};}
export async function saveCommunity(raw:unknown){
 const d=z.object({slug,icon:z.string().regex(/^[a-z0-9-]{2,40}$/),nameEs:z.string().trim().min(2).max(60),nameEn:z.string().trim().min(2).max(60),descriptionEs:z.string().trim().max(160),descriptionEn:z.string().trim().max(160),
  rulesEs:z.string().trim().max(2000).nullable(),rulesEn:z.string().trim().max(2000).nullable(),sortOrder:z.number().int().min(0).max(1000)}).parse(raw);
 return {id:await call<string>('admin_save_community',{p_data:d})};
}
