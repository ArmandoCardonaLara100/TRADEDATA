import {describe,expect,it} from 'vitest';
import {navigation} from '@/lib/navigation';

describe('sidebar navigation',()=>{
 it('follows the December 8 order (desktop and mobile share this list)',()=>{
  expect(navigation.map(n=>n.href)).toEqual(['/dashboard','/journal','/statistics','/calendar','/friends','/monte-carlo','/funded-accounts','/sessions','/news','/review']);
 });
 it('keeps the Friends badge and the Economic calendar dot',()=>{
  expect(navigation.find(n=>n.href==='/friends')).toMatchObject({badge:'friends'});
  expect(navigation.find(n=>n.href==='/news')).toMatchObject({dot:true});
 });
});
