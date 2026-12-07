#!/usr/bin/env node
/**
 * Builds the instrument catalog from docs/instruments/instrumentos_tradingdata.csv
 * (the list provided by the product owner — do not add instruments here).
 *
 *   node scripts/build-instruments.mjs [--assets <dir with flag-icons, cryptocurrency-icons, web3icons>]
 *
 * Outputs:
 *   src/lib/instruments/catalog.generated.ts   catalog for the app (client + server)
 *   supabase/seed-data/instruments.sql          upsert used by the catalog migration
 *   public/instruments/flags/*.svg, crypto/*.svg (only when --assets is given)
 */
import {readFileSync,writeFileSync,mkdirSync,copyFileSync,existsSync} from 'node:fs';
import path from 'node:path';

const root=path.resolve(path.dirname(new URL(import.meta.url).pathname),'..');
const csv=readFileSync(path.join(root,'docs/instruments/instrumentos_tradingdata.csv'),'utf8').replace(/^﻿/,'');
const [header,...lines]=csv.trim().split(/\r?\n/);
if(header.trim()!=='simbolo,nombre,tipo,categoria')throw new Error(`Unexpected header: ${header}`);
const parse=line=>{const out=[];let cur='',q=false;for(const ch of line){if(ch==='"'){q=!q;continue;}if(ch===','&&!q){out.push(cur);cur='';continue;}cur+=ch;}out.push(cur);return out.map(s=>s.trim());};

const CATEGORY={'Forex':'forex','Índices':'indices','Cripto':'crypto','Metales':'metals','Divisas':'currency_futures','Agrícolas':'agriculture','Energía':'energy','Tasas y bonos':'rates'};
const KIND={'CFD':'cfd','Futuros':'futures'};
const CCY_FLAG={EUR:'eu',USD:'us',GBP:'gb',JPY:'jp',CHF:'ch',CAD:'ca',AUD:'au',NZD:'nz',MXN:'mx',ZAR:'za',CNH:'cn',CNY:'cn',SGD:'sg',HKD:'hk',NOK:'no',SEK:'se',DKK:'dk',HUF:'hu',PLN:'pl',CZK:'cz',ILS:'il',TRY:'tr',INR:'in'};
const CURRENCY_FUTURES={'6E':['EUR','USD'],'6B':['GBP','USD'],'6J':['JPY','USD'],'6A':['AUD','USD'],'6C':['CAD','USD'],'6S':['CHF','USD'],'6N':['NZD','USD'],'6M':['MXN','USD'],
 E7:['EUR','USD'],M6E:['EUR','USD'],M6A:['AUD','USD'],M6B:['GBP','USD'],J7:['JPY','USD'],MCD:['CAD','USD'],MJY:['JPY','USD'],MSF:['CHF','USD']};
const INDEX_FLAG={us:'US30 US500 US100 US2000 ES MES NES NQ MNQ NNQ YM MYM NDOW RTY M2K N2K EMD',de:'GER40 FDAX FDXM FDXS',gb:'UK100',fr:'FRA40',eu:'EU50 FESX FSXE FSTX FXXP',
 es:'ESP35',nl:'NL25',ch:'SWI20',it:'ITA40',jp:'JP225 NKD',hk:'HK50 CHINAH',au:'AUS200',cn:'CN50',sg:'SGFREE'};
// Each index gets its own short label (the flag alone repeated across US30/US500/US100...).
const INDEX_LABEL={DJI:'US30 YM MYM NDOW',SPX:'US500 ES MES NES',NDX:'US100 NQ MNQ NNQ',RUT:'US2000 RTY M2K N2K',MID:'EMD',DAX:'GER40 FDAX FDXM FDXS',FTSE:'UK100',CAC:'FRA40',
 SX5E:'EU50 FESX FSXE',SX50:'FSTX',SXXP:'FXXP',IBEX:'ESP35',AEX:'NL25',SMI:'SWI20',MIB:'ITA40',NKY:'JP225 NKD',HSI:'HK50',HSCE:'CHINAH',ASX:'AUS200',A50:'CN50',SG:'SGFREE'};
const INDEX_COLOR={DJI:'#1f4e8c',SPX:'#c0392b',NDX:'#0f7b8a',RUT:'#6d4c9f',MID:'#8a5a1f',DAX:'#2d2d2d',FTSE:'#1a4f9c',CAC:'#24408e',SX5E:'#003399',SX50:'#2a5db0',SXXP:'#3f6fc4',
 IBEX:'#b8860b',AEX:'#e2661a',SMI:'#c8102e',MIB:'#008c45',NKY:'#bc002d',HSI:'#a4161a',HSCE:'#c62828',ASX:'#00843d',A50:'#de2910',SG:'#c8102e'};
const INDEX_CCY={us:'USD',de:'EUR',gb:'GBP',fr:'EUR',eu:'EUR',es:'EUR',nl:'EUR',ch:'CHF',it:'EUR',jp:'JPY',hk:'HKD',au:'AUD',cn:'CNY',sg:'SGD'};
const CRYPTO_FUTURES={MBT:'btc',BTC:'btc',MET:'eth',ETH:'eth',SOL:'sol',MSL:'sol',XRP:'xrp',MXP:'xrp'};
const METAL={XAU:['Au','#d4a017'],XAG:['Ag','#a8adb8'],XPT:['Pt','#8f9aa8'],XPD:['Pd','#b6a58c'],XCU:['Cu','#b87333']};
const METAL_FUTURES={GC:'XAU',MGC:'XAU',QO:'XAU',SI:'XAG',SIL:'XAG',QI:'XAG',HG:'XCU',MHG:'XCU',PL:'XPT',PA:'XPD'};
const ENERGY={USOIL:['droplet','#2b2b2b','WTI'],CL:['droplet','#2b2b2b','WTI'],QM:['droplet','#2b2b2b','WTI'],MCL:['droplet','#2b2b2b','WTI'],UKOIL:['droplet','#5b4630','Brent'],
 NATGAS:['flame','#2f7ad6','Gas'],NG:['flame','#2f7ad6','Gas'],QG:['flame','#2f7ad6','Gas'],MNG:['flame','#2f7ad6','Gas'],HEATOIL:['heater','#d2691e','HO'],HO:['heater','#d2691e','HO'],RB:['fuel','#c0392b','RBOB']};
const AGRI={COCOA:['bean','#6b3e26'],COFFEE:['coffee','#4b2e1f'],CORN:['popcorn','#e0a526'],ZC:['popcorn','#e0a526'],SOYBEAN:['sprout','#5a8f29'],ZS:['sprout','#5a8f29'],ZM:['sprout','#8a7a3a'],
 ZL:['droplet','#8fae3a'],WHEAT:['wheat','#c9a227'],ZW:['wheat','#c9a227'],COTTON:['shirt','#7b8ba3'],SUGAR:['candy','#d16ba5'],HE:['piggy','#e08a9b'],LE:['beef','#8b4a3a'],GF:['beef','#a0634e']};
const RATES={ZT:['2Y','us'],ZF:['5Y','us'],ZN:['10Y','us'],TN:['10Y','us'],ZB:['30Y','us'],UB:['30Y','us'],FGBL:['10Y','de'],FGBM:['5Y','de'],FGBS:['2Y','de'],FGBX:['30Y','de']};

const flagsUsed=new Set(),cryptoUsed=new Set();
const flag=cc=>{flagsUsed.add(cc);return cc;};
function describe(symbol,category){
 if(category==='forex'){const base=symbol.slice(0,3),quote=symbol.slice(3);return {icon:{type:'pair',base:flag(CCY_FLAG[base]),quote:flag(CCY_FLAG[quote])},currencies:[base,quote].map(c=>c==='CNH'?'CNY':c)};}
 if(category==='currency_futures'){const [b,q]=CURRENCY_FUTURES[symbol];return {icon:{type:'pair',base:flag(CCY_FLAG[b]),quote:flag(CCY_FLAG[q])},currencies:[b,q]};}
 if(category==='indices'){
  if(symbol==='DXY')return {icon:{type:'glyph',text:'$',color:'#1f6f43',flag:flag('us')},currencies:['USD']};
  if(['VIX','VX','VXM'].includes(symbol))return {icon:{type:'glyph',text:'VIX',color:'#7c3aed',flag:flag('us')},currencies:['USD']};
  if(symbol==='FVS')return {icon:{type:'glyph',text:'V2X',color:'#7c3aed',flag:flag('eu')},currencies:['EUR']};
  const cc=Object.entries(INDEX_FLAG).find(([,list])=>list.split(' ').includes(symbol))?.[0];
  if(!cc)throw new Error(`No flag for index ${symbol}`);
  const label=Object.entries(INDEX_LABEL).find(([,list])=>list.split(' ').includes(symbol))?.[0];
  if(!label)throw new Error(`No label for index ${symbol}`);
  return {icon:{type:'glyph',text:label,color:INDEX_COLOR[label],flag:flag(cc)},currencies:[INDEX_CCY[cc]]};
 }
 if(category==='crypto'){const coin=CRYPTO_FUTURES[symbol]||symbol.replace(/USD$/,'').toLowerCase();cryptoUsed.add(coin);return {icon:{type:'crypto',coin},currencies:['USD']};}
 if(category==='metals'){const metal=METAL_FUTURES[symbol]||symbol.slice(0,3),[text,color]=METAL[metal],quote=METAL_FUTURES[symbol]?'USD':symbol.slice(3);
  return {icon:{type:'glyph',text,color,...(quote!=='USD'?{flag:flag(CCY_FLAG[quote])}:{})},currencies:[quote]};}
 if(category==='energy'){const [glyph,color,label]=ENERGY[symbol];return {icon:{type:'symbol',glyph,color,label},currencies:['USD']};}
 if(category==='agriculture'){const [glyph,color]=AGRI[symbol];return {icon:{type:'symbol',glyph,color},currencies:['USD']};}
 if(category==='rates'){const [text,cc]=RATES[symbol];return {icon:{type:'glyph',text,color:cc==='us'?'#1d3b6f':'#3a3a3a',flag:flag(cc)},currencies:[cc==='us'?'USD':'EUR']};}
 throw new Error(`Unknown category for ${symbol}`);
}

const seen=new Set(),catalog=lines.map((line,index)=>{
 const [symbol,name,kind,cat]=parse(line);
 if(!/^[A-Z0-9]{1,12}$/.test(symbol))throw new Error(`Bad symbol ${symbol}`);
 if(seen.has(symbol))throw new Error(`Duplicate ${symbol}`);seen.add(symbol);
 const category=CATEGORY[cat];if(!category)throw new Error(`Unknown category ${cat}`);
 if(!KIND[kind])throw new Error(`Unknown type ${kind}`);
 return {id:symbol.toLowerCase(),symbol,name,kind:KIND[kind],category,sort:index+1,...describe(symbol,category)};
});

mkdirSync(path.join(root,'src/lib/instruments'),{recursive:true});
writeFileSync(path.join(root,'src/lib/instruments/catalog.generated.ts'),
`// Generated by scripts/build-instruments.mjs from docs/instruments/instrumentos_tradingdata.csv. Do not edit by hand.
import type {CatalogInstrument} from './types';
export const CATALOG:CatalogInstrument[]=${JSON.stringify(catalog,null,0).replace(/},{"id"/g,'},\n{"id"')};
`);
const sql=s=>`'${String(s).replace(/'/g,"''")}'`;
mkdirSync(path.join(root,'supabase/seed-data'),{recursive:true});
writeFileSync(path.join(root,'supabase/seed-data/instruments.sql'),
`-- Generated by scripts/build-instruments.mjs. Upsert keeps ids stable so trades never lose their link.
insert into public.instruments(id,symbol,name,kind,category,currencies,icon,sort_order) values
${catalog.map(i=>`(${sql(i.id)},${sql(i.symbol)},${sql(i.name)},${sql(i.kind)},${sql(i.category)},array[${i.currencies.map(sql).join(',')}]::text[],${sql(JSON.stringify(i.icon))}::jsonb,${i.sort})`).join(',\n')}
on conflict (id) do update set symbol=excluded.symbol,name=excluded.name,kind=excluded.kind,category=excluded.category,
  currencies=excluded.currencies,icon=excluded.icon,sort_order=excluded.sort_order,active=true,updated_at=now();
`);

const assetsArg=process.argv.indexOf('--assets');
if(assetsArg>0){
 const assets=process.argv[assetsArg+1];
 mkdirSync(path.join(root,'public/instruments/flags'),{recursive:true});mkdirSync(path.join(root,'public/instruments/crypto'),{recursive:true});
 for(const cc of flagsUsed)copyFileSync(path.join(assets,'flag-icons-7.6.0/flags/1x1',`${cc}.svg`),path.join(root,'public/instruments/flags',`${cc}.svg`));
 const missing=[];
 for(const coin of cryptoUsed){
  const color=path.join(assets,'cryptocurrency-icons-0.18.1/svg/color',`${coin}.svg`);
  if(existsSync(color)){copyFileSync(color,path.join(root,'public/instruments/crypto',`${coin}.svg`));continue;}
  const module=path.join(assets,'w3/package/dist/svgs/tokens/branded',`${coin.toUpperCase()}.svg.js`);
  if(!existsSync(module)){missing.push(coin);continue;}
  // The package ships each SVG as a quoted JS string; read it as text, never execute it.
  const literal=/'((?:[^'\\]|\\.)*)'/.exec(readFileSync(module,'utf8'));
  const svg=literal?literal[1].replace(/\\(n|t|'|"|\\)/g,(_,c)=>({n:'\n',t:'\t',"'":"'",'"':'"','\\':'\\'})[c]):'';
  if(!svg.startsWith('<svg')||/<script|on\w+=|javascript:/i.test(svg)){missing.push(coin);continue;}
  writeFileSync(path.join(root,'public/instruments/crypto',`${coin}.svg`),svg);
 }
 if(missing.length)throw new Error(`Missing crypto icons: ${missing.join(', ')}`);
}
console.log(`${catalog.length} instruments · ${flagsUsed.size} flags · ${cryptoUsed.size} crypto logos`);
