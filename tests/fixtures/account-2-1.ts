import type {Trade,TradingAccount} from '@/types/trading';

/** Account 2.1 from the redesign steps 4–5 specification: $6,000 USD, four closed trades, all with a stop, none with a target. */
export const ACCOUNT_2_1={id:'00000000-0000-4000-8000-000000000021',name:'2.1',initialBalance:'6000',currency:'USD',breakEvenBand:'0',baselineBreakEven:false,riskMetric:'planned',defaultRiskPercent:'0.01'} as unknown as TradingAccount;

const base={accountId:ACCOUNT_2_1.id,grossPnl:null,commission:'0',riskPercent:null,rewardRisk:null,targetPrice:null,exitPrice:null,notes:'',strategy:'',session:'',duration:null,tradeTime:null,tags:[],sessionId:null} as unknown as Trade;
const trade=(n:number,date:string,symbol:string,direction:'long'|'short',entry:string,stop:string,exit:string,lots:string,pnl:string):Trade=>
 ({...base,id:`t21-${n}`,ideaId:`i21-${n}`,sequence:n,date,symbol,direction,entryPrice:entry,stopPrice:stop,exitPrice:exit,lots,pnl,grossPnl:pnl} as Trade);

export const TRADES_2_1:Trade[]=[
 trade(1,'2026-11-03','XAUUSD','long','2634.10','2629.10','2644.10','0.5','500'),
 trade(2,'2026-11-15','XAUUSD','short','2651.40','2656.40','2646.40','0.5','250'),
 trade(3,'2026-11-21','EURUSD','long','1.0812','1.0792','1.0852','1.0','400'),
 trade(4,'2026-11-28','XAUUSD','short','2660.00','2665.00','2665.00','0.5','-250'),
];
