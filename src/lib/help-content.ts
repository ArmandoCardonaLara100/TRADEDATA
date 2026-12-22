/**
 * User-guide content: a short tour per screen (anchored to data-tour targets)
 * and the questions answered in the help drawer and the Help Center.
 * ES and EN must have the same modules, steps and questions (tested).
 */
export type HelpModule='overview'|'journal'|'statistics'|'calendar'|'monte_carlo'|'simulator'|'sessions'|'templates'|'friends'|'news'|'funded'|'settings';
/** `target`: a tour anchor, or several in order of preference (the first on screen is highlighted). */
export interface TourStep{target:string|string[];title:string;text:string}
export interface HelpTopic{module:HelpModule;title:string;tour:TourStep[];faq:{q:string;a:string}[]}
type Lang='en'|'es';

/** Which module a route belongs to. */
/** Where each page tour runs (Configuración › Ayuda starts a tour from any page). */
export const TOUR_PAGES:Partial<Record<HelpModule,string>>={overview:'/dashboard',journal:'/journal',statistics:'/statistics',calendar:'/calendar',funded:'/funded-accounts',simulator:'/funding-simulator'};
export function moduleForPath(path:string):HelpModule|null{
 if(path.startsWith('/dashboard'))return 'overview';
 if(path.startsWith('/journal'))return 'journal';
 if(path.startsWith('/statistics'))return 'statistics';
 if(path.startsWith('/calendar'))return 'calendar';
 if(path.startsWith('/monte-carlo'))return 'monte_carlo';
 if(path.startsWith('/funding-simulator'))return 'simulator';
 if(path.startsWith('/sessions/templates'))return 'templates';
 if(path.startsWith('/session'))return 'sessions';
 if(path.startsWith('/friends'))return 'friends';
 if(path.startsWith('/news'))return 'news';
 if(path.startsWith('/funded-accounts'))return 'funded';
 if(path.startsWith('/settings'))return 'settings';
 return null;
}

const en:HelpTopic[]=[
 {module:'overview',title:'Overview',tour:[
  {target:['scope','start-account','account-picker'],title:'Choose what you look at',text:'Pick one account, several, a group or all of them. Every number on the page follows this choice.'},
  {target:['metric-net','start-import'],title:'Your result in R and in $',text:'We add up the accounts you chose. With no trades yet, import your history or record the first one.'},
  {target:['curve','start-import'],title:'Explore the curve trade by trade',text:'Hover or drag over the chart, or use the slider and arrow keys. The detail shows the trade and the running total.'},
  {target:['breakdown','start-account'],title:'Each account on its own',text:'Rules, targets and loss limits stay per account. The yellow one is closest to its limit.'},
 ],faq:[
  {q:'What is R?',a:'Your result measured in risk. If you risk $50 and make $100, that is +2R. It lets you compare accounts of different sizes.'},
  {q:'Why can R be positive while $ is negative?',a:'When you risk different amounts per trade. Winning 2R with $25 at risk (+$50) and losing 1R with $100 at risk (−$100) is +1R but −$50.'},
  {q:'What does “Per trade” vs “Per account” mean?',a:'Per trade counts a trade copied on several accounts once in win rate and expectancy. Per account counts every account’s position, like a broker statement. $ always adds every account.'},
  {q:'What is “room to max loss”?',a:'How much the account can still lose before breaking its maximum-loss rule.'},
  {q:'Why does an account show in yellow?',a:'It has used the largest share of its loss limit among the selected accounts.'},
 ]},
 {module:'journal',title:'Trading journal',tour:[
  {target:['record','journal-filters','nav-journal'],title:'Record a trade',text:'Instrument, result and risk are enough. Add prices, notes and up to four screenshots when you want.'},
  {target:['journal-filters','nav-journal'],title:'Find any trade',text:'Search by instrument, notes or strategy, filter by result or dates, and sort.'},
  {target:['journal-table','journal-filters','nav-journal'],title:'One row per trade',text:'A trade on several accounts is one row; open it to see the result of each account.'},
  {target:['works-tab','nav-journal'],title:'What works for you',text:'Groups your trades by R:R, hour, weekday, setup and more to show what pays.'},
 ],faq:[
  {q:'What is the difference between gross result, commission and net?',a:'Net = gross result − commission. Statistics always use the net result.'},
  {q:'What is the risk %?',a:'The share of the account’s starting balance you risked. It defines 1R for that trade.'},
  {q:'How do I add evidence?',a:'In the trade form, under context: choose, paste or drop an image in each of the four slots, or add a TradingView link.'},
  {q:'How do I link a trade copied on several accounts?',a:'Use “Link positions”: we suggest positions with the same day, instrument and direction within 10 minutes. Nothing is linked until you confirm.'},
 ]},
 {module:'statistics',title:'Statistics',tour:[
  {target:['stats-metrics','page-empty','nav-statistics'],title:'The headline numbers',text:'Net result, expectancy and average R of the selection. They appear once you have closed trades.'},
  {target:['stats-grid','page-empty','nav-statistics'],title:'Outcomes, returns and consistency',text:'Counts and averages by tab: instrument, time, setup and risk. Totals add up; averages divide by the number of trades.'},
 ],faq:[
  {q:'Expectancy vs average R?',a:'Expectancy is what you make per trade on average, in $ or R. Average R is the mean R of the trades that have a risk.'},
  {q:'Total R vs average R?',a:'Total R adds the R of every trade. Average R divides that total by the trades with R.'},
  {q:'Profit factor?',a:'Money won ÷ money lost. Above 1 means winners pay more than losers cost.'},
  {q:'Max drawdown?',a:'The largest drop from a peak of your balance, in %.'},
 ]},
 {module:'calendar',title:'Calendar',tour:[
  {target:['calendar-grid','page-empty','nav-calendar'],title:'Your days at a glance',text:'Green days closed positive, red negative. Open a day to see its trades.'},
  {target:['calendar-grid','page-empty','nav-calendar'],title:'Trading sessions',text:'Days with a session show a small icon. Open the day and choose View pre-market or View post-market.'},
 ],faq:[{q:'Which date does a trade use?',a:'The trade date you recorded, never shifted by timezone.'},{q:'Why is a day blue?',a:'It has open trades without a result yet.'}]},
 {module:'monte_carlo',title:'Monte Carlo',tour:[
  {target:'mc-controls',title:'Your assumptions',text:'Win rate, reward-to-risk and risk per trade. “Use my history” fills them from your journal.'},
  {target:'mc-results',title:'Many possible paths',text:'Each line is one possible sequence of the same trades. Look at the share that reaches the target or hits the drawdown.'},
 ],faq:[{q:'Is it a forecast?',a:'No. It shows the range of outcomes your assumptions allow, not what will happen.'},{q:'What does “reached target” mean?',a:'The share of simulated accounts that reached the profit target before the maximum drawdown.'}]},
 {module:'sessions',title:'Trading sessions',tour:[
  {target:'session-start',title:'Prepare your session',text:'Your pre-market questions come from your template. Progress saves as you type.'},
  {target:'session-history',title:'Every session, kept',text:'Open one to see its pre-market, what you traded and the post-market review.'},
  {target:'session-templates',title:'Your template',text:'Choose the questions you answer before trading and after closing.'},
 ],faq:[
  {q:'What is the post-market?',a:'After closing the session you review it with your template’s questions. Trades, result and broken rules are filled in for you.'},
  {q:'Does a session change my trades?',a:'No. Sessions read your journal; they never create or change trades.'},
  {q:'Where does “Lesson for tomorrow” go?',a:'It appears at the top of your next pre-market.'},
 ]},
 {module:'templates',title:'Session templates',tour:[
  {target:'template-library',title:'Add blocks',text:'Tap + on any block or suggested question. It goes to the end of your session.'},
  {target:'template-blocks',title:'Your session',text:'Give each block a title and, if you want, a short instruction. Reorder (drag or arrows), require or remove.'},
  {target:'template-preview',title:'Preview',text:'Opens the real Start trading session window with this format. Nothing is saved.'},
 ],faq:[
  {q:'If I change my template, do old sessions change?',a:'No. Each session keeps the questions and answers it had.'},
  {q:'What are automatic blocks?',a:'Session summary and broken rules are filled from your trades and rules.'},
 ]},
 {module:'friends',title:'Friends',tour:[
  {target:'friends-list',title:'Your friends',text:'Open a friend’s profile to see what they share, in read-only.'},
  {target:'friends-permissions',title:'You decide what they see',text:'Turn each section on or off per friend. Amounts stay hidden unless you share them.'},
 ],faq:[{q:'Can a friend change my data?',a:'Never. Profiles are read-only and checked on our servers.'},{q:'How do I ask for access?',a:'Open their profile, choose a locked section and tap Request access.'}]},
 {module:'news',title:'Economic calendar',tour:[{target:'news-main',title:'Economic calendar',text:'Events that move your instruments, in your timezone, as soon as the data provider is connected.'}],faq:[{q:'Why “Coming soon”?',a:'We only show verified, live data from a licensed provider.'}]},
 {module:'simulator',title:'Funding simulator',tour:[
  {target:['sim-inputs','nav-funding-simulator'],title:'Your trades or your numbers',text:'“My trades” replays the R of your own closed trades. Manual uses a win rate and average win and loss.'},
  {target:['sim-rules','sim-inputs'],title:'The firm’s rules',text:'Pick a template or write the rules: target, max and daily loss, drawdown type, minimum days, split and payouts.'},
  {target:['sim-headline','sim-inputs'],title:'How likely you are to pass',text:'10 000 simulated attempts. The range shows how sure the number is; below it, why the others failed.'},
  {target:['sim-money','sim-inputs'],title:'Is it worth the fee?',text:'Expected value per attempt, the pass rate you need to break even, your budget and the risk with the best expected value.'},
 ],faq:[
  {q:'Where do the numbers come from?',a:'In “My trades”, every simulated trade is one of your own closed trades, drawn at random (with repetition), scaled to the risk you choose.'},
  {q:'Why does the seed matter?',a:'The same seed gives exactly the same result, so you can compare settings fairly. “Change seed” runs a new set of attempts.'},
  {q:'Is this a prediction?',a:'No. It shows what your past trades would do under these rules. Markets and your trading can change.'},
 ]},
 {module:'funded',title:'Funded accounts',tour:[
  {target:['stages-picker','page-empty','nav-funded-accounts'],title:'Choose the account',text:'Each funded account follows its own phases: challenge, verification and funded.'},
  {target:['funded-header','page-empty','stages-picker'],title:'Your progress in the phase',text:'Profit target, max loss used, the daily loss you have left today and the minimum days.'},
  {target:['stage-rules','page-empty'],title:'The phase rules',text:'From the firm’s template or your own. Edit them when the firm changes them.'},
  {target:['phase-trades','page-empty'],title:'Trades by phase',text:'Each trade counts in the phase it was opened in. You can move one if it landed in the wrong phase.'},
 ],faq:[{q:'What is the pass probability?',a:'From your Monte Carlo or your own estimate.'}]},
 {module:'settings',title:'Settings',tour:[{target:'settings-main',title:'Your workspace',text:'Theme, language, accounts, timezone and the guide preferences.'}],faq:[{q:'How do I restart the guide?',a:'Open Help (?) and choose “See the tour again”, or reset all tours here.'}]},
];

const es:HelpTopic[]=[
 {module:'overview',title:'Resumen',tour:[
  {target:['scope','start-account','account-picker'],title:'Elige qué quieres ver',text:'Una cuenta, varias, un grupo o todas. Cada número de la página sigue esta elección.'},
  {target:['metric-net','start-import'],title:'Tu resultado en R y en $',text:'Sumamos las cuentas elegidas. Si aún no tienes trades, importa tu historial o registra el primero.'},
  {target:['curve','start-import'],title:'Recorre la curva trade por trade',text:'Pasa el mouse o arrastra sobre la gráfica, o usa el deslizador y las flechas. El detalle muestra el trade y el acumulado.'},
  {target:['breakdown','start-account'],title:'Cada cuenta por separado',text:'Reglas, objetivos y límites de pérdida son por cuenta. La amarilla es la más cerca de su límite.'},
 ],faq:[
  {q:'¿Qué es el R?',a:'Tu resultado medido en riesgos. Si arriesgas $50 y ganas $100, ganaste 2R. Sirve para comparar cuentas de distinto tamaño.'},
  {q:'¿Por qué el R puede ser positivo y el $ negativo?',a:'Cuando arriesgas montos distintos por trade. Ganar 2R arriesgando $25 (+$50) y perder 1R arriesgando $100 (−$100) da +1R pero −$50.'},
  {q:'¿Qué significa «Por trade» y «Por cuenta»?',a:'Por trade cuenta una sola vez un trade copiado en varias cuentas en el win rate y la expectativa. Por cuenta cuenta la posición de cada cuenta, como el estado de cuenta del broker. El $ siempre suma todas las cuentas.'},
  {q:'¿Qué es el margen a pérdida máxima?',a:'Cuánto puede perder todavía la cuenta antes de romper su regla de pérdida máxima.'},
  {q:'¿Por qué una cuenta sale en amarillo?',a:'Es la que ha usado la mayor parte de su límite de pérdida entre las cuentas elegidas.'},
 ]},
 {module:'journal',title:'Diario de trading',tour:[
  {target:['record','journal-filters','nav-journal'],title:'Registra un trade',text:'Con instrumento, resultado y riesgo basta. Agrega precios, notas y hasta cuatro capturas cuando quieras.'},
  {target:['journal-filters','nav-journal'],title:'Encuentra cualquier trade',text:'Busca por instrumento, notas o estrategia, filtra por resultado o fechas y ordena.'},
  {target:['journal-table','journal-filters','nav-journal'],title:'Una fila por trade',text:'Un trade en varias cuentas es una sola fila; ábrelo para ver el resultado de cada cuenta.'},
  {target:['works-tab','nav-journal'],title:'Qué te funciona',text:'Agrupa tus trades por R:R, hora, día, setup y más para ver qué paga.'},
 ],faq:[
  {q:'¿Diferencia entre resultado bruto, comisión y neto?',a:'Neto = resultado bruto − comisión. Las estadísticas usan siempre el neto.'},
  {q:'¿Qué es el % de riesgo?',a:'La parte del saldo inicial de la cuenta que arriesgaste. Define 1R para ese trade.'},
  {q:'¿Cómo agrego evidencias?',a:'En el formulario del trade, en contexto: elige, pega o arrastra una imagen en cada uno de los cuatro espacios, o agrega un enlace de TradingView.'},
  {q:'¿Cómo vinculo un trade copiado en varias cuentas?',a:'Usa «Vincular posiciones»: sugerimos posiciones con el mismo día, instrumento y dirección en menos de 10 minutos. No se vincula nada hasta que confirmes.'},
 ]},
 {module:'statistics',title:'Estadísticas',tour:[
  {target:['stats-metrics','page-empty','nav-statistics'],title:'Las cifras principales',text:'Resultado neto, expectativa y R promedio de la selección. Aparecen cuando tienes trades cerrados.'},
  {target:['stats-grid','page-empty','nav-statistics'],title:'Resultados, rendimiento y consistencia',text:'Conteos y promedios por pestaña: instrumento, horario, setup y riesgo. Los totales suman; los promedios dividen entre el número de trades.'},
 ],faq:[
  {q:'¿Expectativa o R promedio?',a:'La expectativa es lo que ganas en promedio por trade, en $ o R. El R promedio es la media del R de los trades con riesgo.'},
  {q:'¿R total o R promedio?',a:'El R total suma el R de cada trade. El R promedio divide ese total entre los trades con R.'},
  {q:'¿Factor de beneficio?',a:'Dinero ganado ÷ dinero perdido. Arriba de 1 significa que los ganadores pagan más de lo que cuestan los perdedores.'},
  {q:'¿Drawdown máximo?',a:'La mayor caída desde un máximo de tu saldo, en %.'},
 ]},
 {module:'calendar',title:'Calendario',tour:[
  {target:['calendar-grid','page-empty','nav-calendar'],title:'Tus días de un vistazo',text:'Los días verdes cerraron en positivo y los rojos en negativo. Abre un día para ver sus trades.'},
  {target:['calendar-grid','page-empty','nav-calendar'],title:'Sesiones operativas',text:'Los días con sesión muestran un pequeño ícono. Abre el día y elige Ver premarket o Ver post-market.'},
 ],faq:[{q:'¿Qué fecha usa un trade?',a:'La fecha del trade que registraste, sin moverse por zona horaria.'},{q:'¿Por qué un día sale en azul?',a:'Tiene trades abiertos sin resultado todavía.'}]},
 {module:'monte_carlo',title:'Monte Carlo',tour:[
  {target:'mc-controls',title:'Tus supuestos',text:'Porcentaje de acierto, beneficio/riesgo y riesgo por trade. «Usar mi historial» los llena con tu diario.'},
  {target:'mc-results',title:'Muchos caminos posibles',text:'Cada línea es una secuencia posible de los mismos trades. Fíjate en qué parte llega al objetivo o toca el drawdown.'},
 ],faq:[{q:'¿Es un pronóstico?',a:'No. Muestra el rango de resultados que permiten tus supuestos, no lo que va a pasar.'},{q:'¿Qué significa «alcanzaron el objetivo»?',a:'La parte de las cuentas simuladas que llegó al objetivo de beneficio antes del drawdown máximo.'}]},
 {module:'sessions',title:'Sesiones operativas',tour:[
  {target:'session-start',title:'Prepara tu sesión',text:'Tus preguntas del premarket salen de tu formato. El avance se guarda mientras escribes.'},
  {target:'session-history',title:'Cada sesión, guardada',text:'Abre una para ver su premarket, lo que operaste y la revisión post-market.'},
  {target:'session-templates',title:'Tu formato',text:'Elige las preguntas que respondes antes de operar y al cerrar.'},
 ],faq:[
  {q:'¿Qué es el post-market?',a:'Al cerrar la sesión la revisas con las preguntas de tu formato. Los trades, el resultado y las reglas rotas se llenan solos.'},
  {q:'¿Una sesión cambia mis trades?',a:'No. Las sesiones leen tu diario; nunca crean ni modifican trades.'},
  {q:'¿A dónde va la «Lección para mañana»?',a:'Aparece arriba de tu siguiente premarket.'},
 ]},
 {module:'templates',title:'Formatos de sesión',tour:[
  {target:'template-library',title:'Agrega bloques',text:'Toca + en cualquier bloque o pregunta sugerida. Se agrega al final de tu sesión.'},
  {target:'template-blocks',title:'Tu sesión',text:'Ponle a cada bloque un título y, si quieres, una instrucción corta. Reordena (arrastra o usa las flechas), marca como obligatorio o quita.'},
  {target:'template-preview',title:'Vista previa',text:'Abre la ventana real de Iniciar sesión operativa con este formato. No se guarda nada.'},
 ],faq:[
  {q:'Si cambio mi formato, ¿cambian las sesiones anteriores?',a:'No. Cada sesión conserva las preguntas y respuestas que tuvo.'},
  {q:'¿Qué son los bloques automáticos?',a:'El resumen de la sesión y las reglas rotas se llenan con tus trades y tus reglas.'},
 ]},
 {module:'friends',title:'Amigos',tour:[
  {target:'friends-list',title:'Tus amigos',text:'Abre el perfil de un amigo para ver lo que comparte, en solo lectura.'},
  {target:'friends-permissions',title:'Tú decides qué ven',text:'Activa o desactiva cada sección por amigo. Los montos quedan ocultos salvo que los compartas.'},
 ],faq:[{q:'¿Un amigo puede cambiar mis datos?',a:'Nunca. Los perfiles son de solo lectura y se verifican en nuestros servidores.'},{q:'¿Cómo pido acceso?',a:'Abre su perfil, elige una sección bloqueada y toca Solicitar acceso.'}]},
 {module:'news',title:'Agenda económica',tour:[{target:'news-main',title:'Agenda económica',text:'Los eventos que mueven tus instrumentos, en tu zona horaria, en cuanto el proveedor de datos esté conectado.'}],faq:[{q:'¿Por qué «Próximamente»?',a:'Solo mostramos datos verificados y en vivo de un proveedor con licencia.'}]},
 {module:'simulator',title:'Simulador de fondeo',tour:[
  {target:['sim-inputs','nav-funding-simulator'],title:'Tus trades o tus números',text:'«Mis trades» repite la R de tus propios trades cerrados. El modo manual usa un % de acierto y la ganancia y pérdida promedio.'},
  {target:['sim-rules','sim-inputs'],title:'Las reglas de la firma',text:'Elige una plantilla o escribe las reglas: objetivo, pérdida máxima y diaria, tipo de drawdown, días mínimos, reparto y pagos.'},
  {target:['sim-headline','sim-inputs'],title:'Qué tan probable es pasar',text:'10 000 intentos simulados. El rango dice qué tan seguro es el número; debajo, por qué fallaron los demás.'},
  {target:['sim-money','sim-inputs'],title:'¿Vale lo que cuesta?',text:'Valor esperado por intento, el % de aprobación que necesitas para no perder, tu presupuesto y el riesgo con mejor valor esperado.'},
 ],faq:[
  {q:'¿De dónde salen los números?',a:'En «Mis trades», cada trade simulado es uno de tus trades cerrados, elegido al azar (con repetición) y escalado al riesgo que elijas.'},
  {q:'¿Para qué sirve la semilla?',a:'La misma semilla da exactamente el mismo resultado, así comparas ajustes de forma justa. «Cambiar semilla» corre otro conjunto de intentos.'},
  {q:'¿Es una predicción?',a:'No. Muestra qué harían tus trades pasados con estas reglas. El mercado y tu forma de operar pueden cambiar.'},
 ]},
 {module:'funded',title:'Cuentas de fondeo',tour:[
  {target:['stages-picker','page-empty','nav-funded-accounts'],title:'Elige la cuenta',text:'Cada cuenta de fondeo sigue sus propias fases: challenge, verificación y fondeada.'},
  {target:['funded-header','page-empty','stages-picker'],title:'Tu progreso en la fase',text:'Objetivo de ganancia, pérdida máxima usada, la pérdida diaria que te queda hoy y los días mínimos.'},
  {target:['stage-rules','page-empty'],title:'Las reglas de la fase',text:'De la plantilla de la firma o las tuyas. Edítalas cuando la firma las cambie.'},
  {target:['phase-trades','page-empty'],title:'Trades por fase',text:'Cada trade cuenta en la fase en que se abrió. Puedes moverlo si quedó en la fase equivocada.'},
 ],faq:[{q:'¿Qué es la probabilidad de pasar?',a:'Sale de tu Monte Carlo o de tu propia estimación.'}]},
 {module:'settings',title:'Configuración',tour:[{target:'settings-main',title:'Tu espacio',text:'Tema, idioma, cuentas, zona horaria y las preferencias de la guía.'}],faq:[{q:'¿Cómo reinicio la guía?',a:'Abre Ayuda (?) y elige «Ver el recorrido otra vez», o reinicia todos los recorridos aquí.'}]},
];

export const HELP:Record<Lang,HelpTopic[]>={en,es};
export const helpFor=(lang:Lang,module:HelpModule)=>HELP[lang].find(t=>t.module===module)??null;
