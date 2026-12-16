import {handle,requireUser} from '@/lib/server/http';
import {tradeProvenance} from '@/lib/server/repository';

/** Where an imported trade came from: the file name and when it was imported (null for trades entered by hand). */
export const GET=(_request:Request,{params}:{params:Promise<{id:string}>})=>handle(async()=>{const user=await requireUser();const {id}=await params;return Response.json(await tradeProvenance(user.id,id),{headers:{'Cache-Control':'private, no-store'}});});
