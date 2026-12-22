import {describe,expect,test} from 'vitest';
import {D} from '@/lib/calculations/decimal';
import {drawdownKind,drawdownTracker} from '@/lib/analytics/drawdown';
import {headerFigures} from '@/lib/analytics/stages';

const run=(kind:Parameters<typeof drawdownTracker>[0],moves:[number,string][],today?:string)=>{
 const tr=drawdownTracker(kind,new D(10000));let b=new D(10000);
 for(const [pnl,day] of moves){b=b.plus(pnl);tr.move(b,day);}
 return tr.floor(new D(1000),today).toNumber();
};

describe('drawdown model (spec 2.1.3)',()=>{
 test('older “trailing” rows mean trailing in real time; unknown values are static',()=>{
  expect(drawdownKind('trailing')).toBe('trailing_intraday');expect(drawdownKind('trailing_eod')).toBe('trailing_eod');expect(drawdownKind(undefined)).toBe('static');
 });
 test('static never moves',()=>{expect(run('static',[[600,'2026-12-01'],[-200,'2026-12-01']])).toBe(9000);});
 test('real time: the floor follows the intraday high',()=>{
  // +600 then −200 the same day: high 10 600 → floor 9 600.
  expect(run('trailing_intraday',[[600,'2026-12-01'],[-200,'2026-12-01']],'2026-12-01')).toBe(9600);
 });
 test('end of day: only the close counts, and only once the day is over',()=>{
  const moves:[number,string][]=[[600,'2026-12-01'],[-200,'2026-12-01']];
  expect(run('trailing_eod',moves,'2026-12-01')).toBe(9000);   // the day is still open
  expect(run('trailing_eod',moves,'2026-12-02')).toBe(9400);   // closed at 10 400
  expect(run('trailing_eod',[...moves,[300,'2026-12-02']],'2026-12-02')).toBe(9400); // day 2 still open
 });
 test('trailing floors lock at the starting balance',()=>{
  expect(run('trailing_intraday',[[3000,'2026-12-01']])).toBe(10000);
  expect(run('trailing_eod',[[3000,'2026-12-01']],'2026-12-05')).toBe(10000);
 });
});

describe('funded header (spec 2.1.4)',()=>{
 const ledger={target:{targetPct:8,reachedPct:4,progressPct:50,reached:false},loss:{limit:600,floor:5400,room:150,roomPctOfSize:2.5,usedPct:75,breached:false},daily:{limit:300,todayNet:-50,room:250},tradingDays:3,minTradingDays:5};
 test('today’s daily room never exceeds what is left before the max loss',()=>{
  const f=headerFigures({stage:'phase_1'},ledger)!;
  expect(f.dailyRoom).toBe(150);expect(f.days).toEqual({done:3,required:5,met:false});expect(f.target!.progressPct).toBe(50);expect(f.loss.usedPct).toBe(75);
 });
 test('a burned account shows no live progress',()=>{expect(headerFigures({stage:'breached'},ledger)).toBeNull();});
 test('no minimum days, no days line; no daily limit, null',()=>{
  const f=headerFigures({stage:'funded'},{...ledger,target:null,daily:null,minTradingDays:null})!;
  expect(f.days).toBeNull();expect(f.dailyRoom).toBeNull();expect(f.target).toBeNull();
 });
});
