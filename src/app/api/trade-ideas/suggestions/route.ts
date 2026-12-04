import {handle,requireUser} from '@/lib/server/http';
import {linkSuggestions} from '@/lib/server/repository';
export const GET=(request:Request)=>handle(async()=>{const user=await requireUser();return Response.json({suggestions:await linkSuggestions(user.id,new URL(request.url).searchParams)},{headers:{'Cache-Control':'private, no-store'}});});
