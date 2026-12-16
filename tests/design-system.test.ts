import {readFileSync,readdirSync,statSync} from 'node:fs';
import path from 'node:path';
import {afterEach,describe,expect,test} from 'vitest';
import {formatDate,formatDateRange,formatR,money,number,percent,plural,setFormatLanguage,signedMoney,signedPercent} from '@/lib/format';
import {fill} from '@/lib/message-format';
import {importMessages} from '@/lib/import-messages';
import {interfaceMessages} from '@/lib/interface-messages';

afterEach(()=>setFormatLanguage('es'));
const both=(fn:()=>string)=>(['es','en'] as const).map(l=>{setFormatLanguage(l);return fn();});

describe('formatting (es-MX / en-US)',()=>{
 test('money and decimals keep the es-MX convention: same as English',()=>{
  expect(both(()=>money(6900))).toEqual(['$6,900.00','$6,900.00']);
  expect(both(()=>number(2634.1,2,2))).toEqual(['2,634.10','2,634.10']);
  expect(both(()=>number(12500,0))).toEqual(['12,500','12,500']);
 });
 test('P&L always signed, with the true minus sign',()=>{
  expect(both(()=>signedMoney(500))).toEqual(['+$500.00','+$500.00']);
  expect(both(()=>signedMoney(-250))).toEqual(['−$250.00','−$250.00']);
  expect(signedMoney(0)).toBe('$0.00');
  expect(number(-109,0)).toBe('−109');
  expect(money(-250)).not.toContain('-');
 });
 test('percentages: exactly one decimal and a space before %',()=>{
  expect(both(()=>percent(75))).toEqual(['75.0 %','75.0 %']);
  expect(percent(-4.2)).toBe('−4.2 %');
  expect(percent(1.5,2)).toBe('1.5 %');
  expect(signedPercent(12.5)).toBe('+12.5 %');
 });
 test('R: one decimal, a space before R, signed unless planned',()=>{
  expect(formatR(1)).toBe('+1.0 R');
  expect(formatR(-0.5)).toBe('−0.5 R');
  expect(formatR(2,{signed:false})).toBe('2.0 R');
  expect(formatR(null)).toBe('—');
 });
 test('dates: "3 nov 2026" / "Nov 3, 2026"; a calendar day never shifts with the timezone',()=>{
  expect(both(()=>formatDate('2026-11-03'))).toEqual(['3 nov 2026','Nov 3, 2026']);
  expect(both(()=>formatDate('2026-11-15'))).toEqual(['15 nov 2026','Nov 15, 2026']);
  setFormatLanguage('es');
  // 23:30 UTC on Nov 15 is still Nov 15 in Mexico City, Nov 16 in Tokyo.
  expect(formatDate('2026-11-15T23:30:00Z',{timeZone:'America/Mexico_City'})).toBe('15 nov 2026');
  expect(formatDate('2026-11-15T23:30:00Z',{timeZone:'Asia/Tokyo'})).toBe('16 nov 2026');
  expect(both(()=>formatDateRange('2026-11-03','2026-11-28'))).toEqual(['3–28 nov 2026','Nov 3–28, 2026']);
  expect(formatDate(null)).toBe('—');
 });
 test('switching language re-formats without a reload',()=>{
  setFormatLanguage('en');const en=formatDate('2026-11-03');setFormatLanguage('es');
  expect([en,formatDate('2026-11-03')]).toEqual(['Nov 3, 2026','3 nov 2026']);
 });
});

describe('plurals (ICU, Intl.PluralRules)',()=>{
 const es=importMessages.es as Record<string,string>,ui=interfaceMessages.es as Record<string,string>;
 test('Spanish counts agree: 1 operación, 2 operaciones; verbs too',()=>{
  expect(fill(es['jimport.importN'],{count:1})).toBe('Importar 1 operación');
  expect(fill(es['jimport.importN'],{count:2})).toBe('Importar 2 operaciones');
  expect(fill(ui['dashboard.closedOperations'],{count:1})).toBe('1 operación cerrada');
  expect(fill(es['jimport.issue.needsFix'],{count:1})).toBe('1 fila tiene un problema.');
  expect(fill(es['jimport.issue.needsFix'],{count:3})).toBe('3 filas tienen un problema.');
  expect(fill(es['jimport.undone'],{removed:1})).toBe('Importación deshecha: se quitó 1 operación.');
  expect(plural(1,{one:'1 día',other:'{count} días'})).toBe('1 día');
 });
 test('no Spanish message can produce "1 operaciones"',()=>{
  for(const [key,text] of Object.entries({...es,...ui}))if(/\{count\}/.test(text))expect(fill(text,{count:1}),key).not.toMatch(/\b1 operaciones\b/);
 });
});

describe('design tokens (src/app/theme.css)',()=>{
 const css=readFileSync('src/app/theme.css','utf8');
 const block=(sel:RegExp)=>{const m=sel.exec(css)!;return Object.fromEntries([...m[1].matchAll(/--([\w-]+):(#[0-9A-Fa-f]{6})/g)].map(x=>[x[1],x[2].toUpperCase()]));};
 const light=block(/^:root\{([^}]*)\}/m),dark=block(/^\[data-theme=dark\][^{]*\{([^}]*)\}/m);
 test('every specified token exists in both themes with the approved values (six adjusted for AA, documented)',()=>{
  const spec:Record<string,[string,string]>={bg:['#0A0D12','#F5F7FA'],sidebar:['#0D1219','#FFFFFF'],card:['#121821','#FFFFFF'],'card-raised':['#1A2230','#F0F3F8'],border:['#2A3445','#DDE3EC'],
   text:['#F2F4F7','#0F1726'],'text-2':['#A7B1C2','#4A5568'],muted:['#7E899C','#656F81'],primary:['#3870E8','#2563EB'],'primary-hover':['#2F66E0','#1D4FD8'],'primary-bg':['#14223F','#E8EFFE'],'primary-text':['#8FB2FF','#1D4FD8'],
   profit:['#2FCB8A','#0B7E57'],'profit-bg':['#0F2A20','#E3F6EE'],loss:['#F2555F','#C8303F'],'loss-bg':['#2E1418','#FCE8EA'],warning:['#F5B544','#98641A'],'warning-bg':['#2A2110','#FDF3DE']};
  for(const [k,[d,l]] of Object.entries(spec)){expect(dark[k],`dark --${k}`).toBe(d);expect(light[k],`light --${k}`).toBe(l);}
 });
 const lum=(h:string)=>{const c=[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255).map(v=>v<=0.03928?v/12.92:((v+0.055)/1.055)**2.4);return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2];};
 const ratio=(a:string,b:string)=>{const [x,y]=[lum(a),lum(b)].sort((m,n)=>n-m);return (x+0.05)/(y+0.05);};
 test('text pairs meet WCAG AA (4.5:1) in both themes; input borders 3:1',()=>{
  for(const t of [light,dark]){
   const pairs:[string,string][]=[['text','bg'],['text','card'],['text','card-raised'],['text','sidebar'],['text-2','bg'],['text-2','card'],['text-2','card-raised'],['muted','bg'],['muted','card'],['muted','card-raised'],['muted','sidebar'],
    ['primary-text','primary-bg'],['primary-text','sidebar'],['profit','bg'],['profit','card'],['profit','profit-bg'],['loss','bg'],['loss','card'],['loss','loss-bg'],['warning','bg'],['warning','card'],['warning','warning-bg']];
   for(const [f,b] of pairs)expect(ratio(t[f],t[b]),`${f} on ${b}`).toBeGreaterThanOrEqual(4.5);
   expect(ratio('#FFFFFF',t.primary)).toBeGreaterThanOrEqual(4.5);expect(ratio('#FFFFFF',t['primary-hover'])).toBeGreaterThanOrEqual(4.5);
   expect(ratio(t['input-border'],t.card)).toBeGreaterThanOrEqual(3);
  }
  expect(ratio(light.primary,light.card)).toBeGreaterThanOrEqual(4.5);
 });
});

describe('no hard-coded UI colours outside theme.css',()=>{
 // Documented exceptions: brand marks, user-chosen account colours, instrument icons, PDF report palettes, PDF-theme thumbnails, the dev preview.
 const allowed=[/src\/app\/theme\.css$/,/dev-preview/,/src\/lib\/report\//,/src\/lib\/instruments\/catalog\.generated\.ts$/,/src\/features\/auth\/auth-form\.tsx$/,/src\/features\/workspace\/account-dialog\.tsx$/,/src\/lib\/server\/repository\.ts$/];
 const allowedLines=[/\.import-badge\.b-/,/\.export-thumb\./];
 const files:string[]=[];const walk=(d:string)=>{for(const n of readdirSync(d)){const f=path.join(d,n);if(statSync(f).isDirectory())walk(f);else if(/\.(css|tsx?)$/.test(n))files.push(f);}};walk('src');
 test('only the documented exceptions contain hex, rgb() or hsl() colours',()=>{
  const found:string[]=[];
  for(const f of files){if(allowed.some(r=>r.test(f)))continue;
   const text=readFileSync(f,'utf8');
   for(const rule of text.split('}')){if(allowedLines.some(r=>r.test(rule)))continue;
    for(const m of rule.matchAll(/#[0-9a-fA-F]{3,8}\b(?![\w-])|rgba?\(|hsla?\(/g)){
     const before=rule.slice(Math.max(0,m.index!-12),m.index!);
     if(/url\(|href|&#|id=|#[a-z]/i.test(before))continue;
     if(f.endsWith('.tsx')||f.endsWith('.ts')){if(!/['"`]#[0-9a-fA-F]{3,8}['"`]|rgba?\(/.test(rule.slice(m.index!-1,m.index!+10)))continue;}
     found.push(`${f}: ${rule.slice(m.index!,m.index!+10)}`);}}
  }
  expect(found).toEqual([]);
 });
});
