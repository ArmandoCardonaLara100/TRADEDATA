import {handle,requireUser} from '@/lib/server/http';
import {getWorkspace} from '@/lib/server/repository';
export const GET=(request:Request)=>handle(async()=>{
 const user=await requireUser(),params=new URL(request.url).searchParams;
 const data=await getWorkspace(user.id,{scope:params.get('scope')||params.get('accountId'),countBy:params.get('countBy'),period:params.get('period'),today:params.get('today'),stage:params.get('stage')});
 return Response.json(data,{headers:{'Cache-Control':'private, no-store'}});
});
