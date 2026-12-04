import {describe,expect,test} from 'vitest';
import {addDays,currenciesFor,eventType,instrumentCurrencies,localParts,newsHistory,newsWindowHits,nextHighImpact,toLocal,validTimeZone,weekStart,type EconomicEvent} from '@/lib/analytics/economic';
import {normalizeFmpEvent} from '@/lib/economic-provider';

const ev=(startsAt:string,currency:string,event:string,impact:EconomicEvent['impact']='high'):EconomicEvent=>({id:`${startsAt}${event}`,startsAt,country:'',currency,event,impact,actual:null,forecast:null,previous:null,unit:null,direction:null});

describe('instruments to currencies',()=>{
 test('pairs, metals, indices, crypto and broker suffixes',()=>{
  expect(instrumentCurrencies('XAUUSD')).toEqual(['USD']);
  expect(instrumentCurrencies('GBPUSD')).toEqual(['GBP','USD']);
  expect(instrumentCurrencies('gbp/jpy.r')).toEqual(['GBP','JPY']);
  expect(instrumentCurrencies('NAS100')).toEqual(['USD']);
  expect(instrumentCurrencies('GER40')).toEqual(['EUR']);
  expect(instrumentCurrencies('BTCUSDT')).toEqual(['USD']);
  expect(instrumentCurrencies('ABCDEF')).toEqual([]);
  expect(currenciesFor(['XAUUSD','GBPUSD','EURUSD'])).toEqual(['EUR','GBP','USD']);
 });
});

describe('events',()=>{
 test('types are recognized from provider names',()=>{
  expect(['Nonfarm Payrolls','Non Farm Payrolls','CPI YoY','Fed Interest Rate Decision','ISM Services PMI','GDP Growth Rate QoQ','Retail Sales MoM','Initial Jobless Claims','S&P Global Manufacturing PMI','Crude Oil Inventories'].map(eventType))
   .toEqual(['nfp','nfp','cpi','fomc','ism','gdp','retail','jobless','pmi',null]);
 });
 test('UTC instants become local date and time; invalid zones fall back to UTC',()=>{
  expect(localParts('2026-12-04T13:30:00Z','America/Mexico_City')).toEqual({date:'2026-12-04',time:'07:30'});
  expect(localParts('2026-12-04T03:00:00Z','America/Mexico_City')).toEqual({date:'2026-12-03',time:'21:00'});
  expect(localParts('2026-12-04T13:30:00Z','Not/AZone')).toEqual({date:'2026-12-04',time:'13:30'});
  expect([validTimeZone('Europe/Madrid'),validTimeZone('Not/AZone'),validTimeZone(3)]).toEqual([true,false,false]);
 });
 test('weeks start on Monday',()=>{
  expect([weekStart('2026-12-03'),weekStart('2026-11-30'),weekStart('2026-12-06')]).toEqual(['2026-11-30','2026-11-30','2026-11-30']);
  expect(addDays('2026-11-30',7)).toBe('2026-12-07');
 });
 test('FMP rows normalize with UTC time, impact and values; junk is dropped',()=>{
  expect(normalizeFmpEvent({date:'2026-12-04 13:30:00',country:'US',event:'Nonfarm Payrolls',currency:'USD',previous:172,estimate:180,actual:null,impact:'High',unit:'K'})).toMatchObject({
   provider:'fmp',startsAt:'2026-12-04T13:30:00.000Z',currency:'USD',impact:'high',previous:'172',forecast:'180',actual:null,unit:'K',direction:null});
  expect(normalizeFmpEvent({date:'bad',event:'x'})).toBeNull();
  expect(normalizeFmpEvent({date:'2026-12-04 13:30:00',event:''})).toBeNull();
  expect(normalizeFmpEvent({date:'2026-12-04 13:30:00',event:'Bank Holiday',impact:'None',currency:'usd'})).toMatchObject({impact:'low',currency:'USD'});
 });
});

describe('trading around news',()=>{
 const local=toLocal([ev('2026-12-04T13:30:00Z','USD','Nonfarm Payrolls'),ev('2026-12-04T15:00:00Z','EUR','ECB Speech','medium'),ev('2026-12-03T15:00:00Z','USD','ISM Services PMI')],'America/Mexico_City');
 test('trades within the buffer of a high-impact event on their currencies are flagged',()=>{
  const trades=[{id:'a',date:'2026-12-04',tradeTime:'07:20',symbol:'GBPUSD'},{id:'b',date:'2026-12-04',tradeTime:'07:50',symbol:'GBPUSD'},{id:'c',date:'2026-12-04',tradeTime:'07:30',symbol:'EURJPY'},{id:'d',date:'2026-12-04',tradeTime:null,symbol:'XAUUSD'}];
  expect(newsWindowHits(trades,local,15).map(h=>[h.tradeId,h.event.event])).toEqual([['a','Nonfarm Payrolls']]);
 });
 test('history groups ideas by event type and compares quiet days',()=>{
  const units=[{date:'2026-12-04',r:-1,usd:-25},{date:'2026-12-04',r:0.5,usd:12},{date:'2026-12-03',r:2,usd:50},{date:'2026-12-02',r:1,usd:25},{date:'2026-11-01',r:5,usd:100}];
  expect(newsHistory(units,local,['USD'],'2026-11-30')).toEqual({types:[{type:'nfp',days:1,ideas:2,netR:-0.5,netUsd:-13},{type:'ism',days:1,ideas:1,netR:2,netUsd:50}],quiet:{ideas:1,netR:1,netUsd:25}});
 });
 test('next high-impact event on my currencies',()=>{
  expect(nextHighImpact(local,['USD'],'2026-12-04T00:00:00Z')?.event).toBe('Nonfarm Payrolls');
  expect(nextHighImpact(local,['EUR'],'2026-12-01T00:00:00Z')).toBeNull();
 });
});
