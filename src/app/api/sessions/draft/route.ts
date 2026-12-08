import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {deleteDraft,getDraft,saveDraft} from '@/lib/server/repository';
export const GET=()=>handle(async()=>{const user=await requireUser();return Response.json({draft:await getDraft(user.id)},{headers:{'Cache-Control':'private, no-store'}});});
export const PUT=(request:Request)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();return Response.json(await saveDraft(user.id,await readJson(request)));});
export const DELETE=(request:Request)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();await deleteDraft(user.id);return Response.json({ok:true});});
