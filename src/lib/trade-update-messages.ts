/** Copy for shared trades, the instrument catalog, session history and friend access (Dec 2026 update). ES and EN keep identical keys (tested). */
export const tradeUpdateMessages={
 en:{
  'trade.prices':'Prices','trade.entryPrice':'Entry price','trade.exitPrice':'Exit price','trade.stopLoss':'Stop loss','trade.takeProfit':'Take profit',
  'trade.sharedTitle':'Shared across {count} accounts',
  'trade.sharedNote':'Everything about the trade (instrument, direction, date and time, prices, strategy, grade, mindset, notes and screenshots) is shared and stays in sync on every account. Result, commission, risk and size are kept per account.',
  'trade.byAccount':'Result by account','trade.accountColumn':'Account','trade.grossColumn':'Gross','trade.commissionColumn':'Commission','trade.netColumn':'Net','trade.rColumn':'R',
  'trade.combinedNet':'Combined net','trade.openDetails':'Open trade {symbol}',
  'instruments.choose':'Choose instrument','instruments.change':'Change','instruments.search':'Search by name or ticker','instruments.favorites':'Favorites','instruments.all':'All instruments',
  'instruments.none':'No instrument in the catalog matches “{query}”.','instruments.addFavorite':'Add {symbol} to favorites','instruments.removeFavorite':'Remove {symbol} from favorites',
  'instruments.legacy':'Recorded as “{symbol}”, which is not in the catalog. Choose its catalog instrument to link it; the original text is kept until you do.',
  'instruments.category.forex':'Forex','instruments.category.indices':'Indices','instruments.category.crypto':'Crypto','instruments.category.metals':'Metals','instruments.category.currency_futures':'Currency futures',
  'instruments.category.energy':'Energy','instruments.category.agriculture':'Agriculture','instruments.category.rates':'Rates & bonds','instruments.kind.cfd':'CFD','instruments.kind.futures':'Futures',
  'instruments.selected':'Selected','instruments.done':'Done','instruments.count':'{count} instruments',
 },
 es:{
  'trade.prices':'Precios','trade.entryPrice':'Precio de entrada','trade.exitPrice':'Precio de salida','trade.stopLoss':'Stop loss','trade.takeProfit':'Take profit',
  'trade.sharedTitle':'Compartido en {count} cuentas',
  'trade.sharedNote':'Toda la información del trade (instrumento, dirección, fecha y hora, precios, estrategia, calificación, mentalidad, notas y capturas) es compartida y se mantiene sincronizada en todas las cuentas. El resultado, la comisión, el riesgo y el tamaño son propios de cada cuenta.',
  'trade.byAccount':'Resultado por cuenta','trade.accountColumn':'Cuenta','trade.grossColumn':'Bruto','trade.commissionColumn':'Comisión','trade.netColumn':'Neto','trade.rColumn':'R',
  'trade.combinedNet':'Neto combinado','trade.openDetails':'Abrir trade {symbol}',
  'instruments.choose':'Elegir instrumento','instruments.change':'Cambiar','instruments.search':'Buscar por nombre o ticker','instruments.favorites':'Favoritos','instruments.all':'Todos los instrumentos',
  'instruments.none':'Ningún instrumento del catálogo coincide con “{query}”.','instruments.addFavorite':'Añadir {symbol} a favoritos','instruments.removeFavorite':'Quitar {symbol} de favoritos',
  'instruments.legacy':'Registrado como “{symbol}”, que no está en el catálogo. Elige su instrumento del catálogo para vincularlo; el texto original se conserva hasta entonces.',
  'instruments.category.forex':'Forex','instruments.category.indices':'Índices','instruments.category.crypto':'Cripto','instruments.category.metals':'Metales','instruments.category.currency_futures':'Futuros de divisas',
  'instruments.category.energy':'Energía','instruments.category.agriculture':'Agrícolas','instruments.category.rates':'Tasas y bonos','instruments.kind.cfd':'CFD','instruments.kind.futures':'Futuros',
  'instruments.selected':'Seleccionado','instruments.done':'Listo','instruments.count':'{count} instrumentos',
 },
} as const;
