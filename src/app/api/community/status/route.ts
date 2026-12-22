import {handle,requireUser} from '@/lib/server/http';
import {communityStatus} from '@/lib/server/community';
export const GET=()=>handle(async()=>{await requireUser();return Response.json(await communityStatus(),{headers:{'Cache-Control':'private, no-store'}});});
