import {api} from '@/lib/client';

/**
 * Undo one import: the same request as "Configuración → Historial de importaciones", repeated until the
 * server says nothing is left. Only that import's trades are removed; trades edited since the import are
 * kept. An import already undone (or past its 7 days) is refused by the server.
 */
export async function undoImportJob(jobId:string){
 let removed=0,kept=0;
 for(let i=0;i<200;i++){const r=await api<{removed:number;kept:number;remaining:number}>(`/api/imports/${jobId}/undo`,{method:'POST'});removed+=r.removed;kept+=r.kept;if(r.remaining===0)break;}
 return {removed,kept};
}
