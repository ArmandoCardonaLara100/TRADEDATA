import {z} from 'zod';
import {handle,HttpError,requireUser} from '@/lib/server/http';
import {reportExport} from '@/lib/server/repository';
export const runtime='nodejs';
type Context={params:Promise<{id:string}>};

/** A background export: `?status=1` reports progress; otherwise a ready file redirects to a short-lived download link. */
export const GET=(request:Request,context:Context)=>handle(async()=>{
 const user=await requireUser(),id=z.uuid().safeParse((await context.params).id);
 if(!id.success)throw new HttpError(404,'Export not found.');
 const r=await reportExport(user.id,id.data);
 if(new URL(request.url).searchParams.get('status')==='1')return Response.json({status:r.status,pages:r.pages});
 if(r.status==='expired')throw new HttpError(410,'This download link expired after 24 hours. Create the PDF again.');
 if(r.status!=='ready'||!r.url)throw new HttpError(409,r.status==='failed'?'The PDF could not be created. Try again.':'Your PDF is still being created.');
 return new Response(null,{status:302,headers:{Location:r.url,'Cache-Control':'private, no-store'}});
});
