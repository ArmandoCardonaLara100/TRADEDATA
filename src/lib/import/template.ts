/**
 * The TradeData import template (.xlsx): one sheet to fill in, one guide. Its columns are the
 * importer's own fields, and a test checks that a filled template imports with no questions.
 */
import {strToU8,zipSync} from 'fflate';
import type {Target} from './fields';

type Lang='en'|'es';
type Kind='datetime'|'text'|'number'|'direction';
export interface TemplateColumn{target:Target;header:Record<Lang,string>;required:boolean;kind:Kind;example:string|number;description:Record<Lang,string>;accepted:Record<Lang,string>;width:number}

export const TEMPLATE_COLUMNS:TemplateColumn[]=[
 {target:'openTime',header:{es:'Fecha y hora',en:'Date and time'},required:true,kind:'datetime',example:'2026-12-07 09:30',width:18,
  description:{es:'Cuándo abriste el trade, en tu zona horaria.',en:'When you opened the trade, in your time zone.'},accepted:{es:'Fecha de Excel, o texto AAAA-MM-DD HH:MM',en:'An Excel date, or text YYYY-MM-DD HH:MM'}},
 {target:'instrument',header:{es:'Instrumento',en:'Instrument'},required:true,kind:'text',example:'XAUUSD',width:13,
  description:{es:'El símbolo, como lo ves en tu plataforma.',en:'The symbol, as your platform shows it.'},accepted:{es:'XAUUSD, EURUSD, NAS100, ES…',en:'XAUUSD, EURUSD, NAS100, ES…'}},
 {target:'direction',header:{es:'Dirección',en:'Direction'},required:true,kind:'direction',example:'Long',width:11,
  description:{es:'Si compraste o vendiste.',en:'Whether you bought or sold.'},accepted:{es:'Long o Short',en:'Long or Short'}},
 {target:'entry',header:{es:'Precio de entrada',en:'Entry price'},required:false,kind:'number',example:2634.1,width:16,
  description:{es:'Precio promedio de entrada.',en:'Average entry price.'},accepted:{es:'Número',en:'Number'}},
 {target:'exit',header:{es:'Precio de salida',en:'Exit price'},required:false,kind:'number',example:2640.5,width:15,
  description:{es:'Precio promedio de salida. Con entrada y tamaño, sirve para comprobar el P&L.',en:'Average exit price. With entry and size, it is used to check the P&L.'},accepted:{es:'Número',en:'Number'}},
 {target:'stop',header:{es:'Stop inicial',en:'Initial stop'},required:false,kind:'number',example:2631.9,width:13,
  description:{es:'Tu stop loss al entrar. Con él calculamos tu riesgo y tu R reales.',en:'Your stop loss when you entered. It gives your real risk and R.'},accepted:{es:'Número, del lado correcto de la entrada',en:'Number, on the right side of the entry'}},
 {target:'target',header:{es:'Take profit',en:'Take profit'},required:false,kind:'number',example:2645,width:12,
  description:{es:'Tu objetivo al entrar.',en:'Your target when you entered.'},accepted:{es:'Número',en:'Number'}},
 {target:'size',header:{es:'Tamaño (lotes)',en:'Size (lots)'},required:false,kind:'number',example:0.5,width:13,
  description:{es:'Lotes, contratos o unidades. Mayor que 0.',en:'Lots, contracts or units. Greater than 0.'},accepted:{es:'Número mayor que 0',en:'Number greater than 0'}},
 {target:'commission',header:{es:'Comisión',en:'Commission'},required:false,kind:'number',example:3.5,width:11,
  description:{es:'Comisiones del trade, en positivo.',en:'Commissions of the trade, as a positive number.'},accepted:{es:'Número',en:'Number'}},
 {target:'netPnl',header:{es:'P&L neto ($)',en:'Net P&L ($)'},required:true,kind:'number',example:316.5,width:12,
  description:{es:'Resultado después de comisiones. Pérdidas con signo menos. Si lo dejas vacío, lo calculamos con entrada, salida y tamaño.',en:'Result after commissions. Losses with a minus sign. Leave it empty and we calculate it from entry, exit and size.'},accepted:{es:'Número, negativo si perdiste',en:'Number, negative for a loss'}},
 {target:'setup',header:{es:'Setup',en:'Setup'},required:false,kind:'text',example:'London sweep',width:15,
  description:{es:'El nombre de tu estrategia o setup.',en:'The name of your strategy or setup.'},accepted:{es:'Texto',en:'Text'}},
 {target:'tags',header:{es:'Etiquetas',en:'Tags'},required:false,kind:'text',example:'A+, paciencia',width:15,
  description:{es:'Separadas por comas.',en:'Separated by commas.'},accepted:{es:'Texto',en:'Text'}},
 {target:'notes',header:{es:'Notas',en:'Notes'},required:false,kind:'text',example:'Barrido del mínimo de Asia, entrada en el retesteo.',width:36,
  description:{es:'Lo que quieras recordar del trade.',en:'Anything you want to remember about the trade.'},accepted:{es:'Texto',en:'Text'}},
 {target:'screenshots',header:{es:'Capturas (links)',en:'Screenshots (links)'},required:false,kind:'text',example:'https://www.tradingview.com/x/abc123/',width:30,
  description:{es:'Links https a tus capturas, hasta 4, separados por espacios.',en:'https links to your screenshots, up to 4, separated by spaces.'},accepted:{es:'Links https',en:'https links'}},
];

const esc=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const ref=(c:number,r:number)=>{let s='',n=c+1;while(n){const m=(n-1)%26;s=String.fromCharCode(65+m)+s;n=Math.floor((n-1)/26);}return `${s}${r+1}`;};
/** Excel serial for a wall time (1900 system). */
const serial=(text:string)=>{const m=/^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?$/.exec(text)!;return (Date.UTC(+m[1],+m[2]-1,+m[3],+(m[4]??0),+(m[5]??0))-Date.UTC(1899,11,30))/86400000;};
type Cell={s:string}|{n:number;style:number};
function sheetXml(rows:Cell[][],widths:number[]){
 const cols=`<cols>${widths.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join('')}</cols>`;
 const data=rows.map((row,r)=>`<row r="${r+1}">${row.map((c,k)=>'s' in c?`<c r="${ref(k,r)}" t="inlineStr"${r===0?' s="3"':''}><is><t xml:space="preserve">${esc(c.s)}</t></is></c>`:`<c r="${ref(k,r)}" s="${c.style}"><v>${c.n}</v></c>`).join('')}</row>`).join('');
 return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols}<sheetData>${data}</sheetData></worksheet>`;
}

/** The template workbook, in the trader's language. */
export function buildTemplate(lang:Lang):Uint8Array{
 const L=(es:string,en:string)=>lang==='es'?es:en;
 const trades:Cell[][]=[TEMPLATE_COLUMNS.map(c=>({s:c.header[lang]})),TEMPLATE_COLUMNS.map(c=>c.kind==='datetime'?{n:serial(String(c.example)),style:1}:typeof c.example==='number'?{n:c.example,style:2}:{s:String(c.example)})];
 const guide:Cell[][]=[[L('Columna','Column'),L('¿Obligatoria?','Required?'),L('Qué es','What it is'),L('Valores aceptados','Accepted values'),L('Ejemplo','Example'),L('Tipo','Type')].map(s=>({s})),
  ...TEMPLATE_COLUMNS.map(c=>[c.header[lang],c.required?L('Obligatoria','Required'):L('Recomendada','Recommended'),c.description[lang],c.accepted[lang],String(c.example),{datetime:L('Fecha y hora','Date and time'),text:L('Texto','Text'),number:L('Número','Number'),direction:L('Long o Short','Long or Short')}[c.kind]].map(s=>({s}))),
  [{s:''}],
  [{s:L('Una fila por trade. La primera fila son los nombres de las columnas: no los cambies.','One row per trade. The first row holds the column names: don’t change them.')}],
  [{s:L('Para el resultado: P&L neto, o precio de entrada, precio de salida y tamaño.','For the result: net P&L, or entry price, exit price and size.')}]];
 const styles=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy-mm-dd hh:mm"/><numFmt numFmtId="165" formatCode="0.00###"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`;
 const tradesName=L('Trades','Trades'),guideName=L('Guía','Guide');
 return zipSync({
  '[Content_Types].xml':strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'),
  '_rels/.rels':strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
  'xl/workbook.xml':strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${tradesName}" sheetId="1" r:id="rId1"/><sheet name="${esc(guideName)}" sheetId="2" r:id="rId2"/></sheets></workbook>`),
  'xl/_rels/workbook.xml.rels':strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'),
  'xl/styles.xml':strToU8(styles),
  'xl/worksheets/sheet1.xml':strToU8(sheetXml(trades,TEMPLATE_COLUMNS.map(c=>c.width))),
  'xl/worksheets/sheet2.xml':strToU8(sheetXml(guide,[20,14,48,34,30,14])),
 });
}
