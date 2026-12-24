import {handle,requireUser} from '@/lib/server/http';
import {directory} from '@/lib/server/community-hub';
const NO_STORE={'Cache-Control':'private, no-store'};
/** Official communities with membership (closed beta: 404 without it). ?q= searches names and descriptions. */
export const GET=(request:Request)=>handle(async()=>{await requireUser();return Response.json({items:await directory(new URL(request.url).searchParams.get('q')??'')},{headers:NO_STORE});});
