import {handle,requireUser} from '@/lib/server/http';
import {buildTemplate} from '@/lib/import/template';
export const runtime='nodejs';
/** The TradeData import template (.xlsx), in Spanish or English. */
export const GET=(request:Request)=>handle(async()=>{
 await requireUser();
 const lang=new URL(request.url).searchParams.get('lang')==='en'?'en':'es';
 const bytes=buildTemplate(lang);
 return new Response(bytes as unknown as BodyInit,{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':`attachment; filename="${lang==='es'?'plantilla-tradedata':'tradedata-template'}.xlsx"`,'Cache-Control':'private, no-store'}});
});
