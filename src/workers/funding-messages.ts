import {bestRisk,runFunding,type FundingInput,type FundingResult} from '../lib/simulation/funding';

export type FundingRequest={id:number;input:FundingInput;sweep:boolean};
export type FundingReply=
 |{id:number;type:'progress';share:number}
 |{id:number;type:'result';result:FundingResult}
 |{id:number;type:'sweep';sweep:ReturnType<typeof bestRisk>;elapsedMs:number}
 |{id:number;type:'error';message:string};

/** The worker's work, kept apart from `self` so it can be tested directly. */
export function handleFunding(request:FundingRequest,post:(reply:FundingReply)=>void){
 const {id,input,sweep}=request;
 try{
  post({id,type:'result',result:runFunding(input,{onProgress:share=>post({id,type:'progress',share:share*(sweep?0.5:1)})})});
  if(sweep){const t0=performance.now();const s=bestRisk(input,input.paths,share=>post({id,type:'progress',share:0.5+share/2}));post({id,type:'sweep',sweep:s,elapsedMs:performance.now()-t0});}
 }catch(error){post({id,type:'error',message:error instanceof Error?error.message:'Simulation failed.'});}
}
