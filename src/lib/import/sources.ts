/**
 * Import sources shown in step 1, with their accepted files and export steps (EN / ES).
 * Only enabled sources can be used; the others are built one at a time, each with
 * its own parser and tests, and their export steps are checked against the vendor's
 * current documentation before they are enabled.
 */
export type SourceKey='notion'|'excel'|'google_sheets'|'csv'|'pdf'|'metatrader'|'tradersync'|'tradervue'|'tradezella'|'edgewonk'|'tradesviz'|'other';
export interface ImportSource{key:SourceKey;group:'sheets'|'journals';badge:string;name:string;accept:string;extensions:string[];enabled:boolean;beta?:boolean;
 steps?:{en:string[];es:string[]};imports?:{en:string;es:string}}

const CSV_STEPS={
 en:['Export your trades from your journal or spreadsheet as a CSV file (comma, semicolon or tab separated).','Keep the first row as the column names, with one trade per row.','Include the columns you have: date, instrument, side, entry, stop loss, size, result, notes.','Upload the file here. Nothing is saved until you review and confirm.'],
 es:['Exporta tus operaciones de tu diario u hoja de cálculo como archivo CSV (separado por comas, punto y coma o tabulaciones).','Deja la primera fila con los nombres de las columnas, con una operación por fila.','Incluye las columnas que tengas: fecha, instrumento, dirección, entrada, stop loss, tamaño, resultado, notas.','Sube el archivo aquí. No se guarda nada hasta que lo revises y confirmes.'],
};
const EXCEL_STEPS={
 en:['Open your trading journal workbook in Excel.','Keep the file as .xlsx, or save the trades worksheet as CSV (File → Save As → CSV UTF-8).','If the workbook has several worksheets, upload it as it is: you choose the sheets with your trades in the next step.','Upload the file here. Formulas are not run: the values saved in the file are used. Nothing is saved until you confirm.'],
 es:['Abre en Excel el libro de tu diario de trading.','Deja el archivo como .xlsx, o guarda la hoja de operaciones como CSV (Archivo → Guardar como → CSV UTF-8).','Si el libro tiene varias hojas, súbelo tal cual: en el siguiente paso eliges las hojas con tus operaciones.','Sube el archivo aquí. Las fórmulas no se ejecutan: se usan los valores guardados en el archivo. No se guarda nada hasta que confirmes.'],
};
const EXCEL_IMPORTS={en:'Every row of the chosen sheets becomes a trade. Dates and times from Excel are read as they appear, notes go to the trade’s notes, and R is recalculated with your stop loss or your default risk.',
 es:'Cada fila de las hojas elegidas se convierte en una operación. Las fechas y horas de Excel se leen tal como aparecen, las notas van a las notas de la operación y el R se recalcula con tu stop loss o tu riesgo por defecto.'};
const SHEETS_STEPS={
 en:['Open your trading journal in Google Sheets.','Choose File → Download → Microsoft Excel (.xlsx). This downloads every tab; you choose the tabs with your trades in the next step.','Or choose File → Download → Comma-separated values (.csv) to download only the tab you have open.','Upload the file here. Formulas are not run: the values Google saved in the file are used. Nothing is saved until you confirm.'],
 es:['Abre tu diario de trading en Google Sheets.','Elige Archivo → Descargar → Microsoft Excel (.xlsx). Así se descargan todas las pestañas; en el siguiente paso eliges las que tienen tus operaciones.','O elige Archivo → Descargar → Valores separados por comas (.csv) para descargar solo la pestaña que tienes abierta.','Sube el archivo aquí. Las fórmulas no se ejecutan: se usan los valores que Google guardó en el archivo. No se guarda nada hasta que confirmes.'],
};
const SHEETS_IMPORTS={en:'Every row of the chosen tabs becomes a trade. Dates and times are read as they appear in your sheet, notes go to the trade’s notes, and R is recalculated with your stop loss or your default risk.',
 es:'Cada fila de las pestañas elegidas se convierte en una operación. Las fechas y horas se leen tal como aparecen en tu hoja, las notas van a las notas de la operación y el R se recalcula con tu stop loss o tu riesgo por defecto.'};
const NOTION_STEPS={
 en:['Open your trading journal database in Notion (as a full page).','Click ••• at the top right, then Export.','Format: Markdown & CSV. Turn on “Include subpages” so your notes and images come too.','Upload the .zip here as it is. No need to unzip it.'],
 es:['Abre en Notion la base de datos de tu diario de trading (como página completa).','Haz clic en ••• arriba a la derecha y luego en Exportar.','Formato: Markdown y CSV. Activa «Incluir subpáginas» para que también vengan tus notas e imágenes.','Sube aquí el .zip tal cual. No hace falta descomprimirlo.'],
};
const NOTION_IMPORTS={en:'Every row becomes a trade, the text inside each page becomes its notes, and the images become its screenshots (up to 4 per trade).',
 es:'Cada fila se convierte en una operación, el texto de cada página en sus notas y las imágenes en sus capturas (hasta 4 por operación).'};
const CSV_IMPORTS={en:'Every row becomes a trade. Notes go to the trade’s notes, links to screenshots become its screenshot links, and R is recalculated with your stop loss or your default risk.',
 es:'Cada fila se convierte en una operación. Las notas van a las notas de la operación, los enlaces a capturas quedan como sus enlaces y el R se recalcula con tu stop loss o tu riesgo por defecto.'};

export const SOURCES:ImportSource[]=[
 {key:'notion',group:'sheets',badge:'N',name:'Notion',accept:'.zip,.csv',extensions:['zip','csv'],enabled:true,steps:NOTION_STEPS,imports:NOTION_IMPORTS},
 {key:'excel',group:'sheets',badge:'XL',name:'Excel',accept:'.xlsx,.xls,.csv',extensions:['xlsx','xls','csv'],enabled:true,steps:EXCEL_STEPS,imports:EXCEL_IMPORTS},
 {key:'google_sheets',group:'sheets',badge:'GS',name:'Google Sheets',accept:'.xlsx,.csv',extensions:['xlsx','csv'],enabled:true,steps:SHEETS_STEPS,imports:SHEETS_IMPORTS},
 {key:'csv',group:'sheets',badge:'CSV',name:'',accept:'.csv,.txt',extensions:['csv','txt'],enabled:true,steps:CSV_STEPS,imports:CSV_IMPORTS},
 {key:'pdf',group:'sheets',badge:'PDF',name:'PDF',accept:'.pdf',extensions:['pdf'],enabled:false,beta:true},
 {key:'metatrader',group:'sheets',badge:'MT',name:'MetaTrader 4 / 5',accept:'.xlsx,.xml,.html,.htm',extensions:['xlsx','xml','html','htm'],enabled:false},
 {key:'tradersync',group:'journals',badge:'TS',name:'TraderSync',accept:'.csv',extensions:['csv'],enabled:false},
 {key:'tradervue',group:'journals',badge:'TV',name:'Tradervue',accept:'.csv',extensions:['csv'],enabled:false},
 {key:'tradezella',group:'journals',badge:'TZ',name:'TradeZella',accept:'.csv',extensions:['csv'],enabled:false},
 {key:'edgewonk',group:'journals',badge:'EW',name:'Edgewonk',accept:'.xlsx',extensions:['xlsx'],enabled:false},
 {key:'tradesviz',group:'journals',badge:'TZV',name:'TradesViz',accept:'.csv',extensions:['csv'],enabled:false},
 {key:'other',group:'journals',badge:'+',name:'',accept:'.csv,.xlsx,.pdf',extensions:['csv','xlsx','pdf'],enabled:false},
];
export const sourceByKey=(key:string)=>SOURCES.find(s=>s.key===key)??null;
export const MAX_UPLOAD_BYTES=50*1024*1024;
