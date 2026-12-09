/**
 * Column presets for exports of other trading journals. They add each journal's
 * own column names on top of the general English/Spanish matching; anything not
 * listed is still matched by name and values, and every match can be changed in
 * step 2. Keys are folded header names (see `fold`).
 */
import {fold,type MappingValue} from './fields';
import type {SourceKey} from './sources';
import {MT_MAPPING} from './metatrader';

const p=(entries:[string,MappingValue][])=>Object.fromEntries(entries.map(([h,t])=>[fold(h),t])) as Record<string,MappingValue>;

export const PRESETS:Partial<Record<SourceKey,Record<string,MappingValue>>>={
 tradersync:p([
  ['Open Date','openTime'],['Open Time','openClock'],['Close Date','closeTime'],['Close Time','ignore'],['Symbol','instrument'],['Side','direction'],['Type','direction'],
  ['Volume','size'],['Size','size'],['Shares','size'],['Contracts','size'],['Entry Price','entry'],['Exit Price','exit'],['Stop','stop'],['Target','target'],
  ['Return $','netPnl'],['Net Return','netPnl'],['Return','netPnl'],['Gross Return','grossPnl'],['Return %','ignore'],['Commission','commission'],['Fees','commission'],
  ['Setups','setup'],['Setup','setup'],['Mistakes','tags'],['Tags','tags'],['Notes','notes'],['Status','ignore'],
  // Executions export: one row per fill.
  ['Date/Time','openTime'],['Time','openClock'],['Qty','size'],['Price','entry'],['Action','direction'],
 ]),
 tradervue:p([
  ['Open Datetime','openTime'],['Open Date','openTime'],['Close Datetime','closeTime'],['Symbol','instrument'],['Side','direction'],['Volume','size'],['Exec Count','ignore'],
  ['Entry Price','entry'],['Exit Price','exit'],['Gross P&L','grossPnl'],['Gross P&L (%)','ignore'],['Net P&L','netPnl'],['Net P&L (%)','ignore'],['Commission','commission'],['Fees','commission'],
  ['Position MFE','ignore'],['Position MAE','ignore'],['Notes','notes'],['Tags','tags'],['Setups','setup'],['Shared','ignore'],['Initial Risk','ignore'],['P&L (R)','rResult'],
 ]),
 tradezella:p([
  ['Open Date','openTime'],['Open Time','openClock'],['Close Date','closeTime'],['Close Time','ignore'],['Symbol','instrument'],['Side','direction'],['Quantity','size'],['Contracts','size'],
  ['Entry Price','entry'],['Exit Price','exit'],['Stop Loss','stop'],['Profit Target','target'],['Net P&L','netPnl'],['Gross P&L','grossPnl'],['Commissions','commission'],['Fees','commission'],
  ['R-Multiple','rResult'],['Realized R-Multiple','rResult'],['Planned R-Multiple','plannedRR'],['Setups','setup'],['Playbook','setup'],['Mistakes','tags'],['Tags','tags'],['Notes','notes'],
  ['Account','account'],['Account Name','account'],['Duration','ignore'],['Status','ignore'],['Zella Score','ignore'],
 ]),
 edgewonk:p([
  ['Entry Date','openTime'],['Entry Time','openClock'],['Exit Date','closeTime'],['Instrument','instrument'],['Direction','direction'],['Entry Price','entry'],['Exit Price','exit'],
  ['Stop Loss','stop'],['SL','stop'],['Take Profit','target'],['TP','target'],['Position Size','size'],['Lots','size'],['Result','netPnl'],['Result (Currency)','netPnl'],['Net Result','netPnl'],
  ['Commission','commission'],['Swap','swap'],['R','rResult'],['Result (R)','rResult'],['Setup','setup'],['Strategy','setup'],['Comment','notes'],['Comments','notes'],['Tags','tags'],['Emotions','emotions'],
 ]),
 // MetaTrader reports are rewritten into fixed columns, so the preset is exact.
 metatrader:p(Object.entries(MT_MAPPING)),
 tradesviz:p([
  ['Open Date','openTime'],['Open Time','openClock'],['Close Date','closeTime'],['Close Time','ignore'],['Datetime','openTime'],['Symbol','instrument'],['Side','direction'],['Action','direction'],
  ['Quantity','size'],['Qty','size'],['Entry Price','entry'],['Exit Price','exit'],['Avg Entry Price','entry'],['Avg Exit Price','exit'],['Price','entry'],['Profit','netPnl'],['Net P&L','netPnl'],['P&L','netPnl'],
  ['Gross P&L','grossPnl'],['Commission','commission'],['Fees','commission'],['Notes','notes'],['Tags','tags'],['Setup','setup'],['Account','account'],
 ]),
};

/** Sources whose exports may list fills (executions) instead of complete trades. */
export const FILL_SOURCES:SourceKey[]=['tradersync','tradesviz','other'];
