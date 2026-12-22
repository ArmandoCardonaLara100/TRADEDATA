import {describe,expect,test} from 'vitest';
import {serverTimer} from '@/lib/server/timing';

describe('Server-Timing for the stages request (spec 1.1)',()=>{
 test('each step and the total are reported in the standard format; a failing step is still timed',async()=>{
  const timer=serverTimer();
  await timer.step('auth',new Promise(r=>setTimeout(r,15)));
  await expect(timer.step('trades',async()=>{throw new Error('down');})).rejects.toThrow('down');
  const header=timer.header();
  expect(header).toMatch(/^auth;dur=\d+(\.\d)?, trades;dur=\d+(\.\d)?, total;dur=\d+(\.\d)?$/);
  expect(Number(/auth;dur=([\d.]+)/.exec(header)![1])).toBeGreaterThanOrEqual(10);
 });
});
