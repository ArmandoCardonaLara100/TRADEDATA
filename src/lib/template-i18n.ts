/**
 * Display translation for session templates.
 *
 * A template stores the text it was created with (and answers store the chosen
 * option as written), so nothing saved is ever rewritten. When shown, text that
 * comes from the app (preset questions, sections, options, generated names) is
 * translated into the selected language; anything the user wrote is left as is.
 */
import {EXTRA_TEXTS,PRESET_NAMES,TEMPLATE_TEXTS} from './session-templates';
import {guideMessages} from './guide-messages';
import {builderMessages} from './builder-messages';

type Lang='en'|'es';
const toEs=new Map<string,string>(),toEn=new Map<string,string>();
function pair(en:string,es:string){if(!toEs.has(en))toEs.set(en,es);if(!toEn.has(es))toEn.set(es,en);}

for(const [key,en] of Object.entries(TEMPLATE_TEXTS.en)){
 const es=(TEMPLATE_TEXTS.es as Record<string,unknown>)[key];
 if(typeof en==='string')pair(en,es as string);else (en as readonly string[]).forEach((v,i)=>pair(v,(es as string[])[i]));
}
for(const [en,es] of Object.values(PRESET_NAMES))pair(en,es);
for(const [en,es] of EXTRA_TEXTS)pair(en,es);
pair(`${TEMPLATE_TEXTS.en.htf} (H4 / D1)`,`${TEMPLATE_TEXTS.es.htf} (H4 / D1)`);
// Default labels the editor gives to new blocks and templates.
for(const [key,en] of Object.entries(guideMessages.en))
 if(key.startsWith('templates.type.')||key==='templates.newSection'||key==='templates.newName')pair(en,(guideMessages.es as Record<string,string>)[key]);

// Default titles of blocks added from the builder library ("Text note", "Checklist"…).
for(const [key,en] of Object.entries(builderMessages.en))if(key.startsWith('builder.tile.')&&!key.endsWith('Help')&&key!=='builder.tile.title')pair(en,(builderMessages.es as Record<string,string>)[key]);

export function localizeTemplateText(text:string,lang:Lang):string{
 const map=lang==='es'?toEs:toEn,exact=map.get(text);
 if(exact!==undefined)return exact;
 // Already in the selected language.
 if((lang==='es'?toEn:toEs).has(text))return text;
 const option=/^(?:Option|Opción) (\d+)$/.exec(text);
 if(option)return `${lang==='es'?'Opción':'Option'} ${option[1]}`;
 const copy=/^(.*) \((?:copy|copia)\)$/.exec(text);
 if(copy)return `${localizeTemplateText(copy[1],lang)} (${lang==='es'?'copia':'copy'})`;
 // Generated names such as "Intraday · Price action · Patience": only if every part is known.
 if(text.includes(' · ')){
  const parts=text.split(' · ');
  const known=(p:string)=>toEs.has(p)||toEn.has(p)||['Scalping','Swing','Price action','Smart Money'].includes(p);
  if(parts.every(known))return parts.map(p=>map.get(p)??p).join(' · ');
 }
 return text;
}
