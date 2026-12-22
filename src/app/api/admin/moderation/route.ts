import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {moderate,moderationQueue} from '@/lib/server/community';
/** Admins only: the database checks the role of the signed-in user (user_roles), never a client flag. */
export const GET=()=>handle(async()=>{await requireUser();return Response.json(await moderationQueue(),{headers:{'Cache-Control':'private, no-store'}});});
export const POST=(request:Request)=>handle(async()=>{verifyOrigin(request);await requireUser();return Response.json(await moderate(await readJson(request)));});
