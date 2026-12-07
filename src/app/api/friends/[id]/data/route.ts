import {z} from 'zod';
import {handle,requireUser} from '@/lib/server/http';
import {friendDataset} from '@/lib/server/repository';
type Context={params:Promise<{id:string}>};
/** One read-only module of a friend (overview, journal, statistics, calendar, monte_carlo, sessions). */
export const GET=(request:Request,context:Context)=>handle(async()=>{await requireUser();return Response.json(await friendDataset(z.uuid().parse((await context.params).id),new URL(request.url).searchParams.get('module')||''),{headers:{'Cache-Control':'private, no-store'}});});
