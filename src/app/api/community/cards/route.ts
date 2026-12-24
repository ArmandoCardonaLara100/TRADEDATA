import {handle,requireUser} from '@/lib/server/http';
import {requireCommunityBeta,shareableCards} from '@/lib/server/community-hub';
/** Your own Amigos/Público cards, to attach one to a post. */
export const GET=()=>handle(async()=>{const user=await requireUser();await requireCommunityBeta();return Response.json({items:await shareableCards(user.id)},{headers:{'Cache-Control':'private, no-store'}});});
