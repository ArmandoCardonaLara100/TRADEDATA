import {expect,test} from 'vitest';
import {multiAccountMessages} from '@/lib/multi-account-messages';
import {stageMessages} from '@/lib/stage-messages';
import {sessionMessages} from '@/lib/session-messages';
import {whatWorksMessages} from '@/lib/what-works-messages';
import {agendaMessages} from '@/lib/agenda-messages';
import {notificationMessages} from '@/lib/notification-messages';
import {friendsMessages} from '@/lib/friends-messages';
import {tradeUpdateMessages} from '@/lib/trade-update-messages';
import {guideMessages} from '@/lib/guide-messages';
import {builderMessages} from '@/lib/builder-messages';
import {reportMessages} from '@/lib/report-messages';
import {importMessages} from '@/lib/import-messages';
import {legalMessages} from '@/lib/legal-messages';
import {tourMessages} from '@/lib/tour-messages';
import {metricMessages} from '@/lib/metric-messages';
import {navMessages} from '@/lib/nav-messages';

for(const [name,module] of [['multi-account',multiAccountMessages],['stages',stageMessages],['sessions',sessionMessages],['what-works',whatWorksMessages],['agenda',agendaMessages],['notifications',notificationMessages],['friends',friendsMessages],['trade-update',tradeUpdateMessages],['guide',guideMessages],['builder',builderMessages],['report',reportMessages],['import',importMessages],['legal',legalMessages],['metric',metricMessages],['nav',navMessages],['tour',tourMessages]] as const)test(`every ${name} string exists in Spanish and English`,()=>{
 const multiAccountMessages=module as {en:Record<string,string>;es:Record<string,string>};
 const en=Object.keys(multiAccountMessages.en).sort(),es=Object.keys(multiAccountMessages.es).sort();
 expect(es).toEqual(en);
 for(const language of [multiAccountMessages.en,multiAccountMessages.es])for(const value of Object.values(language))expect(value.trim()).not.toBe('');
 // Placeholders must match so substitutions work in both languages.
 for(const key of en){
  // Plain "{name}" and ICU plural arguments ("{count, plural, …}") both count as the placeholder name.
  const holes=(text:string)=>[...new Set([...text.matchAll(/\{(\w+)(?:\}|,\s*plural)/g)].map(m=>`{${m[1]}}`))].sort();
  expect(holes(multiAccountMessages.es[key]),key).toEqual(holes(multiAccountMessages.en[key]));
 }
});
