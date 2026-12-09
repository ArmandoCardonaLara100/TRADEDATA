import {z} from 'zod';
import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {importSymbols} from '@/lib/server/repository';
export const runtime='nodejs';
type Context={params:Promise<{id:string}>};
export const POST=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();return Response.json(await importSymbols(user.id,z.uuid().parse((await context.params).id),await readJson(request)));});
