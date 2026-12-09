import {z} from 'zod';
import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {fixImportRow,importRows} from '@/lib/server/repository';
export const runtime='nodejs';
type Context={params:Promise<{id:string}>};
export const GET=(request:Request,context:Context)=>handle(async()=>{const user=await requireUser();return Response.json(await importRows(user.id,z.uuid().parse((await context.params).id),new URL(request.url).searchParams));});
/** Fix now: values typed for one row (or skip it). */
export const PATCH=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();return Response.json(await fixImportRow(user.id,z.uuid().parse((await context.params).id),await readJson(request)));});
