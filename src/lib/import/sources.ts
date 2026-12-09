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

const J=(en:string[],es:string[])=>({en,es});
const JOURNAL_IMPORTS={en:'Every trade becomes a trade in TradeData with its notes, tags and setup. Column names are matched for you, and R is recalculated with your stop loss or your default risk.',
 es:'Cada operación pasa a TradeData con sus notas, etiquetas y setup. Las columnas se relacionan solas y el R se recalcula con tu stop loss o tu riesgo por defecto.'};
const FILLS_IMPORTS={en:'Trades or executions. Executions (one row per fill) are grouped into trades: a trade opens when the position leaves zero and closes when it returns. R is recalculated with your stop loss or your default risk.',
 es:'Operaciones o ejecuciones. Las ejecuciones (una fila por cada fill) se agrupan en operaciones: una operación se abre cuando la posición sale de cero y se cierra cuando vuelve. El R se recalcula con tu stop loss o tu riesgo por defecto.'};
const TRADERSYNC=J(['In TraderSync, open Trades and choose the date range you want.','Click Export and choose CSV. You can export Trades or Executions; both work.','Upload the file here.','Check the column matching in the next step: TraderSync’s columns are recognized, and you can change any of them.'],
 ['En TraderSync, abre Trades y elige el rango de fechas.','Haz clic en Export y elige CSV. Puedes exportar Trades o Executions; ambos funcionan.','Sube el archivo aquí.','Revisa la relación de columnas en el siguiente paso: las columnas de TraderSync se reconocen y puedes cambiar cualquiera.']);
const TRADERVUE=J(['In Tradervue, open Trades and set the filters for the trades you want (export is available on Silver and Gold plans).','Show the Notes and Tags columns first (Customize Columns): the CSV only includes the columns you can see.','Click Export.','Upload the CSV here. Setups saved as tags come in as tags.'],
 ['En Tradervue, abre Trades y ajusta los filtros para las operaciones que quieres (la exportación está en los planes Silver y Gold).','Primero muestra las columnas Notes y Tags (Customize Columns): el CSV solo incluye las columnas visibles.','Haz clic en Export.','Sube el CSV aquí. Los setups guardados como etiquetas llegan como etiquetas.']);
const TRADEZELLA=J(['In TradeZella, open the Trade Log.','Tick the checkbox to select the trades you want (or all of them).','Click Bulk Actions → Export Trades to CSV, include every column, then Download Trades.','Upload the CSV here.'],
 ['En TradeZella, abre el Trade Log.','Marca la casilla para seleccionar las operaciones que quieres (o todas).','Haz clic en Bulk Actions → Export Trades to CSV, incluye todas las columnas y luego Download Trades.','Sube el CSV aquí.']);
const EDGEWONK=J(['In Edgewonk, open your journal.','Use the export to Excel. Edgewonk’s export includes the main journal columns.','Upload the .xlsx here; if it has several sheets, choose the one with your trades in the next step.','Check the column matching: anything not recognized can be matched by hand.'],
 ['En Edgewonk, abre tu diario.','Usa la exportación a Excel. La exportación de Edgewonk incluye las columnas principales del diario.','Sube el .xlsx aquí; si tiene varias hojas, elige la de tus operaciones en el siguiente paso.','Revisa la relación de columnas: lo que no se reconozca puedes relacionarlo a mano.']);
const TRADESVIZ=J(['In TradesViz, open the Import/Export page.','In export management, choose the account and download its trades as CSV.','Upload the CSV here. Trades and executions both work.','Check the column matching in the next step.'],
 ['En TradesViz, abre la página Import/Export.','En la gestión de exportaciones, elige la cuenta y descarga sus operaciones en CSV.','Sube el CSV aquí. Funcionan tanto operaciones como ejecuciones.','Revisa la relación de columnas en el siguiente paso.']);
const OTHER=J(['Export your trades from your journal as CSV or Excel (.xlsx).','Keep one row per trade (or one row per fill: they can be grouped into trades).','Upload the file here and match the columns in the next step.','Nothing is saved until you review and confirm.'],
 ['Exporta tus operaciones de tu diario como CSV o Excel (.xlsx).','Deja una fila por operación (o una fila por fill: se pueden agrupar en operaciones).','Sube el archivo aquí y relaciona las columnas en el siguiente paso.','No se guarda nada hasta que revises y confirmes.']);
const METATRADER=J(['In MetaTrader, open the History tab (Toolbox in MT5, Terminal → Account History in MT4) and choose the period (All History, or a custom range).','MT5: show Positions, right-click and choose Report, then save it as HTML or Open XML (Excel). MT4: right-click and choose Save as Detailed Report.','Upload the report here. Only closed positions are imported; deposits, credits and cancelled orders are left out.','In the next step, confirm your broker’s server time zone: MetaTrader reports use the server’s time, not yours.'],
 ['En MetaTrader, abre la pestaña Historial (Caja de herramientas en MT5, Terminal → Historial de cuenta en MT4) y elige el periodo (Todo el historial o un rango personalizado).','MT5: muestra Posiciones, haz clic derecho y elige Informe; guárdalo como HTML u Open XML (Excel). MT4: clic derecho y elige Guardar como informe detallado.','Sube el informe aquí. Solo se importan las posiciones cerradas; depósitos, créditos y órdenes canceladas quedan fuera.','En el siguiente paso, confirma la zona horaria del servidor de tu bróker: los informes de MetaTrader usan la hora del servidor, no la tuya.']);
const MT_IMPORTS={en:'Every closed position becomes a trade with its ticket in the notes. Profit, commission and swap give the net result, and R is recalculated from the stop loss or your default risk.',
 es:'Cada posición cerrada se convierte en una operación con su ticket en las notas. El beneficio, la comisión y el swap dan el resultado neto, y el R se recalcula con el stop loss o tu riesgo por defecto.'};
const PDF_STEPS=J(['Download the report or statement as PDF from your broker, prop firm or journal.','It must be a PDF with real text (you can select the words). Scanned pages can’t be read yet.','Upload the PDF here. Each row read from it is marked for you to check before importing.','If the table isn’t read well, export the same report as CSV or Excel instead.'],
 ['Descarga el informe o estado de cuenta en PDF de tu bróker, prop firm o diario.','Debe ser un PDF con texto real (puedes seleccionar las palabras). Las páginas escaneadas aún no se pueden leer.','Sube el PDF aquí. Cada fila leída se marca para que la revises antes de importar.','Si la tabla no se lee bien, exporta el mismo informe como CSV o Excel.']);
const PDF_IMPORTS={en:'BETA: the table of trades is rebuilt from where each word sits on the page. Every row is marked for you to check, and you confirm before importing.',
 es:'BETA: la tabla de operaciones se reconstruye según dónde está cada palabra en la página. Cada fila se marca para que la revises y confirmas antes de importar.'};
export const SOURCES:ImportSource[]=[
 {key:'notion',group:'sheets',badge:'N',name:'Notion',accept:'.zip,.csv',extensions:['zip','csv'],enabled:true,steps:NOTION_STEPS,imports:NOTION_IMPORTS},
 {key:'excel',group:'sheets',badge:'XL',name:'Excel',accept:'.xlsx,.xls,.csv',extensions:['xlsx','xls','csv'],enabled:true,steps:EXCEL_STEPS,imports:EXCEL_IMPORTS},
 {key:'google_sheets',group:'sheets',badge:'GS',name:'Google Sheets',accept:'.xlsx,.csv',extensions:['xlsx','csv'],enabled:true,steps:SHEETS_STEPS,imports:SHEETS_IMPORTS},
 {key:'csv',group:'sheets',badge:'CSV',name:'',accept:'.csv,.txt',extensions:['csv','txt'],enabled:true,steps:CSV_STEPS,imports:CSV_IMPORTS},
 {key:'pdf',group:'sheets',badge:'PDF',name:'PDF',accept:'.pdf',extensions:['pdf'],enabled:true,beta:true,steps:PDF_STEPS,imports:PDF_IMPORTS},
 {key:'metatrader',group:'sheets',badge:'MT',name:'MetaTrader 4 / 5',accept:'.htm,.html,.xlsx,.xml',extensions:['xlsx','xml','html','htm'],enabled:true,steps:METATRADER,imports:MT_IMPORTS},
 {key:'tradersync',group:'journals',badge:'TS',name:'TraderSync',accept:'.csv',extensions:['csv'],enabled:true,steps:TRADERSYNC,imports:FILLS_IMPORTS},
 {key:'tradervue',group:'journals',badge:'TV',name:'Tradervue',accept:'.csv',extensions:['csv'],enabled:true,steps:TRADERVUE,imports:JOURNAL_IMPORTS},
 {key:'tradezella',group:'journals',badge:'TZ',name:'TradeZella',accept:'.csv',extensions:['csv'],enabled:true,steps:TRADEZELLA,imports:JOURNAL_IMPORTS},
 {key:'edgewonk',group:'journals',badge:'EW',name:'Edgewonk',accept:'.xlsx',extensions:['xlsx'],enabled:true,steps:EDGEWONK,imports:JOURNAL_IMPORTS},
 {key:'tradesviz',group:'journals',badge:'TZV',name:'TradesViz',accept:'.csv',extensions:['csv'],enabled:true,steps:TRADESVIZ,imports:FILLS_IMPORTS},
 {key:'other',group:'journals',badge:'+',name:'',accept:'.csv,.xlsx,.pdf',extensions:['csv','xlsx','pdf'],enabled:true,steps:OTHER,imports:FILLS_IMPORTS},
];
export const sourceByKey=(key:string)=>SOURCES.find(s=>s.key===key)??null;
export const MAX_UPLOAD_BYTES=50*1024*1024;
