import {handle,requireUser} from '@/lib/server/http';
import {connections} from '@/lib/server/community';
export const GET=()=>handle(async()=>{await requireUser();return Response.json(await connections(),{headers:{'Cache-Control':'private, no-store'}});});
