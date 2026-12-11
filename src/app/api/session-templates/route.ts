import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {listTemplates,saveTemplate,savedPlanRules} from '@/lib/server/repository';
export const GET=()=>handle(async()=>{const user=await requireUser();const [templates,planRules]=await Promise.all([listTemplates(user.id),savedPlanRules(user.id)]);return Response.json({templates,planRules},{headers:{'Cache-Control':'private, no-store'}});});
export const POST=(request:Request)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();return Response.json(await saveTemplate(user.id,await readJson(request)),{status:201});});
