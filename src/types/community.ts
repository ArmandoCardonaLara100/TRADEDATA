import type {Outcome} from './trading';

/** Community Step 11 (closed beta). Shapes returned by the database functions, plus the server-built card. */
export type PublicName={name:string;username:string|null};
export interface CommunitySummary {id:string;slug:string;icon:string;nameEs:string;nameEn:string;descriptionEs:string;descriptionEn:string;members:number;joined:boolean}
export interface CommunityDetail extends CommunitySummary {rulesEs:string|null;rulesEn:string|null;canPost:boolean;newAccount:boolean;suspended:boolean}
export type ContentState='visible'|'pending'|'hidden';
export type ThreadTag='question'|'analysis'|'strategy'|'funding'|'psychology'|'other';
export const THREAD_TAGS:ThreadTag[]=['question','analysis','strategy','funding','psychology','other'];
export interface Author extends PublicName {id:string;verified:boolean;avatar:string|null}
/**
 * A trade card inside a post: the existing Compartir card's allowlist, decided by public.card_access for this
 * viewer. R and % of the account always; money only when the owner enabled it (or the viewer is the owner).
 */
export type CommunityCard={shareId:string;available:false}|{shareId:string;available:true;access:'owner'|'public'|'friend';symbol:string;date:string|null;direction:'long'|'short'|'';
 outcome:Outcome;realizedR:number|null;resultPct:number|null;result:string|null;currency:string;note:string};
export interface CommunityPost {
 id:string;kind:'post'|'thread';createdAt:string;title:string|null;body:string;tag:ThreadTag|null;state:ContentState;mine:boolean;
 community:{slug:string;icon:string;nameEs:string;nameEn:string};author:Author;images:number;card:CommunityCard|null;
 useful:number;reacted:boolean;comments:number;resolved:boolean;usefulCommentId:string|null;
}
export interface CommunityComment {id:string;parentId:string|null;body:string;image:boolean;state:ContentState;mine:boolean;createdAt:string;useful:boolean;author:Author}
export interface CommunityPostDetail extends CommunityPost {commentList:CommunityComment[]}
export interface CommunityMember extends PublicName {id:string;joinedAt:string;verified:boolean;avatar:string|null;me:boolean}
export interface CommunityInvite {id:string;code:string;note:string|null;createdAt:string;expiresAt:string|null;maxUses:number|null;uses:number;revokedAt:string|null;
 state:'active'|'revoked'|'expired'|'used';redemptions:(PublicName&{id:string;at:string})[]}
export interface ShareableCard {shareId:string;visibility:'friends'|'public';symbol:string;date:string|null}
