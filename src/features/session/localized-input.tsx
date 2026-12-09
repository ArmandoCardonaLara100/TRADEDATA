'use client';
import {useState,type InputHTMLAttributes} from 'react';
import {useTemplateText} from './use-template-text';

/**
 * Editor input for template text: shows the translated system text, but keeps
 * the stored value unless the user types. While focused it never re-translates.
 */
export function LocalizedInput({value,onChange,onFocus,onBlur,...props}:Omit<InputHTMLAttributes<HTMLInputElement>,'value'|'onChange'>&{value:string;onChange:(value:string)=>void}){
 const tx=useTemplateText(),[draft,setDraft]=useState<string|null>(null);
 return <input {...props} value={draft??tx(value)} onFocus={e=>{setDraft(tx(value));onFocus?.(e);}} onBlur={e=>{setDraft(null);onBlur?.(e);}} onChange={e=>{setDraft(e.target.value);onChange(e.target.value);}}/>;
}
