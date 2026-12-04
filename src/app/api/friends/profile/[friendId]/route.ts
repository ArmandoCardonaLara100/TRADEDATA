import {z} from 'zod';
import {handle,requireUser} from '@/lib/server/http';
import {friendProfile} from '@/lib/server/repository';
type Context={params:Promise<{friendId:string}>};
export const GET=(request:Request,context:Context)=>handle(async()=>{await requireUser();return Response.json(await friendProfile(z.uuid().parse((await context.params).friendId),new URL(request.url).searchParams.get('month')),{headers:{'Cache-Control':'private, no-store'}});});
