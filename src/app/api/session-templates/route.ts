import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {listTemplates,saveTemplate} from '@/lib/server/repository';
export const GET=()=>handle(async()=>{const user=await requireUser();return Response.json({templates:await listTemplates(user.id)},{headers:{'Cache-Control':'private, no-store'}});});
export const POST=(request:Request)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();return Response.json(await saveTemplate(user.id,await readJson(request)),{status:201});});
