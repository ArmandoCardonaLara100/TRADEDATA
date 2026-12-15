import {formatLocale} from './format';

/**
 * Fills a message: "{name}" placeholders, and ICU plurals resolved with Intl.PluralRules in the app's
 * language — "{count, plural, one {# operación} other {# operaciones}}" ("=0 {…}" also works).
 * "#" is the count as passed in.
 */
export function fill(text:string,values:Record<string,string|number>){
 const out=text.replace(/\{(\w+),\s*plural,\s*((?:[=\w]+\s*\{[^{}]*\}\s*)+)\}/g,(_,name:string,body:string)=>{
  const raw=values[name],n=Number(raw);
  const forms=Object.fromEntries([...body.matchAll(/([=\w]+)\s*\{([^{}]*)\}/g)].map(m=>[m[1],m[2]]));
  const category=Number.isFinite(n)?new Intl.PluralRules(formatLocale()).select(n):'other';
  const form=(Number.isFinite(n)?forms[`=${n}`]:undefined)??forms[category]??forms.other??'';
  return form.replace(/#/g,String(raw));
 });
 return Object.entries(values).reduce((acc,[k,v])=>acc.replaceAll(`{${k}}`,String(v)),out);
}
