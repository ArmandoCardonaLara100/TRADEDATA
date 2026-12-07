import 'server-only';
import {z} from 'zod';
import {handle,HttpError,requireUser} from '@/lib/server/http';
import {friendEvidencePath} from '@/lib/server/repository';
import {supabaseAdmin} from '@/lib/server/supabase-admin';
export const runtime='nodejs';
type Context={params:Promise<{id:string}>};
/**
 * A friend's trade image. The database returns the path only when the viewer
 * is a friend with journal access; the file is then read with the server key,
 * which never reaches the browser.
 */
export const GET=(request:Request,context:Context)=>handle(async()=>{
 await requireUser();
 const params=new URL(request.url).searchParams,friend=z.uuid().parse((await context.params).id);
 const trade=z.uuid().parse(params.get('trade')),slot=z.coerce.number().int().min(1).max(4).parse(params.get('slot')||'1');
 const path=await friendEvidencePath(friend,trade,slot);
 if(!path||!path.startsWith(`${friend}/`))throw new HttpError(404,'Image not found.');
 const {data,error}=await supabaseAdmin().storage.from('trade-evidence').download(path);
 if(error||!data)throw new HttpError(404,'Image not found.');
 return new Response(data,{headers:{'Content-Type':data.type||'application/octet-stream','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
});
