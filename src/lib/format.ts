/** Currency amount. The pseudo-currency 'PCT' shows % of starting balance (friend views without amounts). */
export const money=(value:number|null,currency='USD')=>value===null?'—':currency==='PCT'?`${new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}).format(value)}%`:new Intl.NumberFormat('en-US',{style:'currency',currency,minimumFractionDigits:2,maximumFractionDigits:2}).format(value);
export const percent=(value:number|null,digits=2)=>value===null?'—':`${new Intl.NumberFormat('en-US',{minimumFractionDigits:digits,maximumFractionDigits:digits}).format(value)}%`;
export const number=(value:number|null,digits=2,minimumDigits=0)=>value===null?'—':new Intl.NumberFormat('en-US',{minimumFractionDigits:minimumDigits,maximumFractionDigits:digits}).format(value);
export const signedMoney=(value:number,currency='USD')=>`${value>0?'+':''}${money(value,currency)}`;
