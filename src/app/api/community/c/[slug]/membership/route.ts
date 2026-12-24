import {handle,readJson,requireUser,verifyOrigin} from '@/lib/server/http';
import {setMembership} from '@/lib/server/community-hub';
type Context={params:Promise<{slug:string}>};
/** Unirme / Salir ({join:true|false}); the database checks the beta and keeps one row per member. */
export const POST=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);await requireUser();return Response.json(await setMembership((await context.params).slug,await readJson(request)));});
