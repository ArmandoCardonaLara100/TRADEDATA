import {z} from 'zod';
import {handle,requireUser} from '@/lib/server/http';
import {importReport} from '@/lib/server/repository';
export const runtime='nodejs';
type Context={params:Promise<{id:string}>};
/** Every row of the file with its state, problems and corrections (.csv). */
export const GET=(request:Request,context:Context)=>handle(async()=>{
 const user=await requireUser(),lang=new URL(request.url).searchParams.get('lang')==='en'?'en':'es';
 const {fileName,csv}=await importReport(user.id,z.uuid().parse((await context.params).id),lang);
 return new Response(csv,{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':`attachment; filename="${encodeURIComponent(fileName)}"`,'Cache-Control':'private, no-store'}});
});
