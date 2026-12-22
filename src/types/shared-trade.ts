import type {Outcome} from './trading';

/** A shared trade card (Part 4, spec 4.2.3): an explicit public allowlist. Money only when the owner enabled it. */
export interface SharedTrade {
 shareId:string;
 access:'owner'|'public'|'friend';
 visibility:'private'|'friends'|'public';
 state:'visible'|'pending'|'hidden';
 date:string|null;
 symbol:string;
 direction:'long'|'short'|'';
 outcome:Outcome;
 realizedR:number|null;
 /** Net result in the account's currency; null unless the owner chose to show amounts. */
 result:string|null;
 currency:string;
 note:string;
 evidence:[boolean,boolean,boolean,boolean];
 owner:{username:string|null;name:string;id:string|null};
}
