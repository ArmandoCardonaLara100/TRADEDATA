import {handle,readJson,requireUser,verifyOrigin} from '@/lib/server/http';
import {createInvite,listInvites,revokeInvite} from '@/lib/server/community-hub';
/** Administrators only: the database checks the role (user_roles). */
export const GET=()=>handle(async()=>{await requireUser();return Response.json({items:await listInvites()},{headers:{'Cache-Control':'private, no-store'}});});
export const POST=(request:Request)=>handle(async()=>{verifyOrigin(request);await requireUser();const body=await readJson(request) as {action?:string};
 return Response.json(body?.action==='revoke'?await revokeInvite(body):await createInvite(body),{status:body?.action==='revoke'?200:201});});
