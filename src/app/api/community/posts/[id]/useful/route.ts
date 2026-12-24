import {handle,readJson,requireUser,verifyOrigin} from '@/lib/server/http';
import {markUseful} from '@/lib/server/community-hub';
type Context={params:Promise<{id:string}>};
/** "Respuesta útil": only the thread's author (checked in the database). */
export const POST=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);await requireUser();return Response.json(await markUseful((await context.params).id,await readJson(request)));});
