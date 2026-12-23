import type {MessageKey} from '@/lib/i18n';
import {message} from '@/lib/client';

/** The server's username errors (public.set_username) in the interface language; anything else as it came. */
export function usernameError(error:unknown,t:(key:MessageKey)=>string){
 const text=message(error);
 if(/reserved/i.test(text))return t('cm.username.reserved');
 if(/taken/i.test(text))return t('cm.username.taken');
 if(/3 to 20/i.test(text))return t('cm.username.format');
 return text;
}
