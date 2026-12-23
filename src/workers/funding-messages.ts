import {noEdgeBenchmark,riskTable,runFunding,type FundingInput,type FundingResult} from '../lib/simulation/funding';

export type FundingRequest={id:number;input:FundingInput;sweep:boolean};
export type RiskSweep=ReturnType<typeof riskTable>;
export type Benchmark=ReturnType<typeof noEdgeBenchmark>;
export type FundingReply=
 |{id:number;type:'progress';share:number}
 |{id:number;type:'result';result:FundingResult}
 |{id:number;type:'sweep';sweep:RiskSweep;benchmark:Benchmark;elapsedMs:number}
 |{id:number;type:'error';message:string};

/**
 * The worker's work, kept apart from `self` so it can be tested directly. One request: the main run, then the
 * comparisons (the no-edge benchmark and the risk table), all with the same seed and number of paths.
 */
export function handleFunding(request:FundingRequest,post:(reply:FundingReply)=>void){
 const {id,input,sweep}=request;
 try{
  const result=runFunding(input,{onProgress:share=>post({id,type:'progress',share:share*(sweep?0.4:1)})});
  post({id,type:'result',result});
  if(sweep){const t0=performance.now();
   const benchmark=noEdgeBenchmark(input);post({id,type:'progress',share:0.5});
   const table=riskTable(input,result,share=>post({id,type:'progress',share:0.5+share/2}));
   post({id,type:'sweep',sweep:table,benchmark,elapsedMs:performance.now()-t0});}
 }catch(error){post({id,type:'error',message:error instanceof Error?error.message:'Simulation failed.'});}
}
