'use client';
import {useCallback} from 'react';
import {useLanguage} from '@/lib/i18n';
import {localizeTemplateText} from '@/lib/template-i18n';

/** Template text in the selected language; re-renders when the language changes. */
export function useTemplateText(){
 const {language}=useLanguage();
 return useCallback((text:string)=>localizeTemplateText(text,language==='es'?'es':'en'),[language]);
}
