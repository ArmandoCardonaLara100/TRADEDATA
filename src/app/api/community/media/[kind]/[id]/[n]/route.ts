import {currentUser} from '@/lib/server/http';
import {media} from '@/lib/server/community-hub';
export const runtime='nodejs';
type Context={params:Promise<{kind:string;id:string;n:string}>};
/** A post or comment image, only while the viewer may see that content (beta, visible, not blocked). Never cached. */
export async function GET(_r:Request,context:Context){
 const {kind,id,n}=await context.params,viewer=await currentUser().catch(()=>null);
 const image=viewer?await media(kind,id,Number(n),viewer.id).catch(()=>null):null;
 if(!image)return Response.json({error:'Not found.'},{status:404,headers:{'Cache-Control':'private, no-store'}});
 return new Response(image,{headers:{'Content-Type':image.type||'application/octet-stream','Cache-Control':'private, no-store, max-age=0','Content-Disposition':'inline','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow, noarchive'}});
}
