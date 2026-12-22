/**
 * Server-Timing for one request: how long each step took, readable in the browser's network panel
 * ("Timing" tab) and by the stage page's diagnostics. Durations only; no data is exposed.
 */
export function serverTimer(){
 const start=performance.now(),steps:{name:string;ms:number}[]=[];
 return {
  async step<T>(name:string,work:Promise<T>|(()=>Promise<T>)):Promise<T>{const t=performance.now();try{return await (typeof work==='function'?work():work);}finally{steps.push({name,ms:performance.now()-t});}},
  header(){return [...steps.map(s=>`${s.name};dur=${s.ms.toFixed(1)}`),`total;dur=${(performance.now()-start).toFixed(1)}`].join(', ');},
 };
}
export type ServerTimer=ReturnType<typeof serverTimer>;
