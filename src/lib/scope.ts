import type {AccountGroup,TradingAccount} from '@/types/trading';

/**
 * Account scope grammar, shared by the URL, preferences and API:
 *   all            every account
 *   funded         every funded account (built-in group)
 *   g:<groupId>    a saved group
 *   a:<id>,<id>    an explicit selection
 */
export type ScopeKind='all'|'funded'|'group'|'accounts';
export interface ResolvedScope {key:string;kind:ScopeKind;accountIds:string[];groupId:string|null}
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function accountsScopeKey(ids:string[]){return ids.length?`a:${ids.join(',')}`:'all';}

/** Resolve a requested scope against the accounts the user owns. Unknown IDs are dropped. */
export function resolveScope(raw:string|null|undefined,accounts:Pick<TradingAccount,'id'|'accountType'>[],groups:AccountGroup[]):ResolvedScope{
 const owned=new Set(accounts.map(a=>a.id)),all:ResolvedScope={key:'all',kind:'all',accountIds:accounts.map(a=>a.id),groupId:null};
 const value=(raw||'').trim().slice(0,4000);
 if(!value||value==='all')return all;
 if(value==='funded'){
  const ids=accounts.filter(a=>a.accountType==='funded').map(a=>a.id);
  return ids.length?{key:'funded',kind:'funded',accountIds:ids,groupId:null}:all;
 }
 if(value.startsWith('g:')){
  const group=groups.find(g=>g.id===value.slice(2));
  const ids=group?accounts.filter(a=>group.accountIds.includes(a.id)).map(a=>a.id):[];
  return group&&ids.length?{key:value,kind:'group',accountIds:ids,groupId:group.id}:all;
 }
 const requested=value.startsWith('a:')?value.slice(2).split(','):UUID.test(value)?[value]:[];
 const ids=accounts.map(a=>a.id).filter(id=>requested.includes(id)&&owned.has(id));
 if(!ids.length)return all;
 if(ids.length===accounts.length)return all;
 return {key:accountsScopeKey(ids),kind:'accounts',accountIds:ids,groupId:null};
}
