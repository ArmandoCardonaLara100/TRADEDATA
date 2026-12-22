import {handleFunding,type FundingRequest} from './funding-messages';
self.onmessage=(event:MessageEvent<FundingRequest>)=>handleFunding(event.data,reply=>self.postMessage(reply));
