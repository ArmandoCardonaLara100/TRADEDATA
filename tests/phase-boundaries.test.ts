import {describe,expect,test} from 'vitest';
import {mapRow} from '@/lib/import/map-rows';
import {phaseTrades} from '@/lib/analytics/stages';
import {phaseChangeSchema,stageSchema} from '@/lib/validation/schemas';
import type {AccountStage,Trade} from '@/types/trading';

describe('imports read the closing time',()=>{
 const headers=['Open','Close','Symbol','Side','Profit'],mapping={Open:'openTime',Close:'closeTime',Symbol:'instrument',Side:'direction',Profit:'netPnl'};
 const account={id:'11111111-1111-4111-8111-111111111111',name:'A',initialBalance:'5000',defaultRiskPercent:'0.01',currency:'USD'};
 const map=(open:string,close:string)=>mapRow(headers,[open,close,'XAUUSD','buy','10'],{mapping,accountId:account.id,accounts:[account],fromZone:'UTC',toZone:'America/Mexico_City',dateOrder:'ymd',resolveSymbol:()=>({instrumentId:'xauusd',symbol:'XAUUSD'})} as never);
 test('to the second, in the trader\'s zone, across midnight',()=>{
  const shared=map('2026-12-11 05:58:10','2026-12-11 06:02:47').mapped.shared as Record<string,unknown>;
  expect(shared).toMatchObject({date:'2026-12-10',tradeTime:'23:58:10',duration:5,closedAt:'2026-12-11 00:02:47'});
 });
 test('without one, nothing is invented',()=>{expect(map('2026-12-11 05:58:10','').mapped.shared).not.toHaveProperty('closedAt');});
});

test('the picker lists trades by closing time, newest first, and marks future-dated ones',()=>{
 const t=(id:string,sequence:number,extra:Partial<Trade>)=>({id,sequence,symbol:'XAUUSD',direction:'long',pnl:'1',date:'2026-12-10',tradeTime:'10:00',duration:null,phaseStatus:'auto',...extra}) as Trade;
 const list=phaseTrades([
  t('a',1,{openedAt:'2026-12-10T16:00:00Z',closedAt:'2026-12-10T20:00:00Z'}),
  t('b',2,{openedAt:'2026-12-10T17:00:00+00:00',closedAt:'2026-12-10T17:05:00+00:00'}),
  t('c',3,{openedAt:'2026-12-12T16:00:00Z',savedAt:'2026-12-11T16:00:00Z'}),
 ],[{id:'p1',stageOrder:1,startedAt:'2026-12-01 00:00:00'} as AccountStage]);
 expect(list.map(x=>[x.id,x.futureDated,x.closeKnown])).toEqual([['c',true,false],['a',false,true],['b',false,true]]);
});

test('a change is a preview unless confirmed; the boundary is a trade or a date',()=>{
 expect(phaseChangeSchema.parse({action:'undo'})).toMatchObject({confirm:false,keep:[],token:null});
 expect(phaseChangeSchema.safeParse({action:'delete'}).success).toBe(false);
 const base={stage:'phase_2',startingBalance:'5000',maxLossPct:'10'};
 expect(stageSchema.safeParse({...base,boundaryTradeId:'11111111-1111-4111-8111-111111111111'}).success).toBe(true);
 expect(stageSchema.safeParse({...base,startedAt:'10/12/2026'}).success).toBe(false);
});
