/**
 * Duplicate rows of an import: a ready row that matches a trade already saved in the destination
 * account (the caller passes only that account's trades), or an earlier ready row of the same file.
 * A row the trader approved ("Importar de todos modos", keep=duplicate) stays ready and keeps its match.
 */
import {duplicateKey,isDuplicate,type MappedRow} from './map-rows';
import {fileRow} from './review';

type Key=NonNullable<ReturnType<typeof duplicateKey>>;
export type DuplicateMatch={accountId:string;accountName:string;date:string|null;time:string|null;symbol:string;pnl:number|null}|{row:number};
export interface SavedTrade{accountId:string;accountName:string;symbol:string;date:string|null;time:string|null;lots:string|null;pnl:number|null}

export function savedKeys(trades:SavedTrade[]){
 return trades.flatMap(t=>{const key=duplicateKey({accountId:t.accountId,symbol:t.symbol,date:t.date,time:t.time,size:t.lots});
  return key?[{key,match:{accountId:t.accountId,accountName:t.accountName,date:t.date,time:t.time?.slice(0,5)??null,symbol:t.symbol,pnl:t.pnl} as DuplicateMatch}]:[];});
}
/** Marks the rows in place (status 'duplicate' or issue 'duplicate_approved', with `duplicateOf`). Returns how many were approved. */
export type SeenRows={key:Key;row:number}[];
/** `seen` carries the earlier ready rows when rows are checked one at a time. */
export function markDuplicates(rows:{rowIndex:number;mapped:MappedRow;keep?:string}[],saved:ReturnType<typeof savedKeys>,seen:SeenRows=[]){
 let approved=0;
 for(const r of rows){
  const m=r.mapped;if(m.status!=='ready')continue;
  const e=m.mapped.executions![0],k=duplicateKey({accountId:String(e.accountId),symbol:String(m.mapped.shared!.symbol),date:m.mapped.preview.date,time:m.mapped.preview.time,size:(e.lots as string|null)??null});
  if(!k)continue;
  const inJournal=saved.find(x=>isDuplicate(k,x.key)),inFile=inJournal?undefined:seen.find(x=>isDuplicate(k,x.key));
  if(inJournal||inFile){
   (m.mapped as {duplicateOf?:DuplicateMatch}).duplicateOf=inJournal?inJournal.match:{row:fileRow(inFile!.row)};
   if((r.keep??'').split(',').includes('duplicate')){(m.issues as string[]).push('duplicate_approved');approved++;}
   else{m.status='duplicate';m.issues.push('duplicate');continue;}
  }
  seen.push({key:k,row:r.rowIndex});
 }
 return approved;
}
