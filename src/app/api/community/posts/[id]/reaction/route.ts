import {handle,readJson,requireUser,verifyOrigin} from '@/lib/server/http';
import {react} from '@/lib/server/community-hub';
type Context={params:Promise<{id:string}>};
export const POST=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);await requireUser();return Response.json(await react((await context.params).id,await readJson(request)));});
