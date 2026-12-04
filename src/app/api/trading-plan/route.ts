import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {saveTradingPlan} from '@/lib/server/repository';
export const PUT=(request:Request)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();return Response.json(await saveTradingPlan(user.id,await readJson(request)));});
