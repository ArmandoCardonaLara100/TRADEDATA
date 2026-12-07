import 'server-only';
import {z} from 'zod';
import {handle,HttpError,requireUser} from '@/lib/server/http';
import {friendSessionScreenshotPath} from '@/lib/server/repository';
import {supabaseAdmin} from '@/lib/server/supabase-admin';
import {SESSION_EVIDENCE_BUCKET} from '@/lib/session-evidence';
export const runtime='nodejs';
type Context={params:Promise<{id:string;sessionId:string}>};
/** A friend's premarket chart, only with sessions access (checked by the database). */
export const GET=(request:Request,context:Context)=>handle(async()=>{
 await requireUser();
 const {id,sessionId}=await context.params,friend=z.uuid().parse(id);
 const path=await friendSessionScreenshotPath(friend,z.uuid().parse(sessionId));
 if(!path||!path.startsWith(`${friend}/`))throw new HttpError(404,'Screenshot not found.');
 const {data,error}=await supabaseAdmin().storage.from(SESSION_EVIDENCE_BUCKET).download(path);
 if(error||!data)throw new HttpError(404,'Screenshot not found.');
 return new Response(data,{headers:{'Content-Type':data.type||'application/octet-stream','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
});
