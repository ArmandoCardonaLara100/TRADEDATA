/**
 * The one account an import goes to. It is resolved once per import and kept for every step
 * (columns, review, duplicates, confirmation, the commit and the history); changes to the
 * account selected elsewhere in the app never move it. Only the trader changes it: by creating
 * an account inside the import or by choosing one in "Importar en".
 *
 * Order: 1. the account created inside this import · 2. the account chosen in "Importar en" ·
 * 3. the top-bar selection, only when it is exactly one account · 4. the previous import's account.
 * Each candidate must be one of the trader's accounts; otherwise the next one is tried.
 */
export interface TargetInputs{
 created?:string|null;picked?:string|null;
 /** The accounts selected in the top bar (any number). */
 topBar?:readonly string[];
 lastUsed?:string|null;
 accounts:readonly {id:string}[];
}
export type TargetSource='created'|'picked'|'top_bar'|'last_used';
export function resolveImportTarget(i:TargetInputs):{id:string;source:TargetSource}|null{
 const owned=(id:string|null|undefined):id is string=>Boolean(id)&&i.accounts.some(a=>a.id===id);
 if(owned(i.created))return {id:i.created,source:'created'};
 if(owned(i.picked))return {id:i.picked,source:'picked'};
 if(i.topBar?.length===1&&owned(i.topBar[0]))return {id:i.topBar[0],source:'top_bar'};
 if(owned(i.lastUsed))return {id:i.lastUsed,source:'last_used'};
 return null;
}

export interface PreviousImport{accountId:string|null;accountName:string;importedAt:string}
/**
 * "Ya importaste este archivo": the earlier import that matters for this one. An import into the account
 * the trades go to now comes first (then most of them will be duplicates there); otherwise the latest.
 * Accounts are compared by id, never by name.
 */
export function relevantPreviousImport(imports:readonly PreviousImport[],targetId:string|null|undefined){
 if(!imports.length)return null;
 const same=targetId?imports.find(i=>i.accountId===targetId):undefined;
 const pick=same??imports[0];
 return {...pick,sameAccount:Boolean(targetId)&&pick.accountId===targetId};
}
