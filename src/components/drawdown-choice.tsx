'use client';
import {InfoTip} from '@/components/info-tip';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {drawdownKind,type DrawdownKind} from '@/lib/analytics/drawdown';

const KINDS:DrawdownKind[]=['static','trailing_eod','trailing_intraday'];
/**
 * The three drawdown types (spec 2.1.3), each with a one-line explanation. Works inside a form (`name`,
 * `defaultValue`) or controlled (`value`, `onChange`). An older 'trailing' value shows as "Dinámico en tiempo real".
 */
export function DrawdownChoice({name,value,defaultValue,onChange,legend}:{name:string;value?:string;defaultValue?:string;onChange?:(value:DrawdownKind)=>void;legend?:string}){
 const {t}=useLanguage(),current=value===undefined?undefined:drawdownKind(value),initial=defaultValue===undefined?undefined:drawdownKind(defaultValue);
 return <fieldset className="drawdown-choice"><legend>{legend??t('account.drawdownType')}</legend><div className="drawdown-options">
  {KINDS.map(kind=><label key={kind} className="drawdown-option">
   <input type="radio" name={name} value={kind} {...(current!==undefined?{checked:current===kind,onChange:()=>onChange?.(kind)}:{defaultChecked:(initial??'static')===kind})}/>
   <span>{t(`account.drawdown.${kind}` as MessageKey)}</span>
   <InfoTip label={t(`account.drawdown.${kind}` as MessageKey)} text={t(`account.drawdownTip.${kind}` as MessageKey)}/>
  </label>)}
 </div></fieldset>;
}
