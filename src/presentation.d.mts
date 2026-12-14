export function networkName(chain:string):string;
export function txLink(chain:string,hash:unknown):string|null;
export function payoutText(row:{amount:unknown;chain:string;status:string;tx_hash?:unknown}):string;
export function noticeText(kind:string,row:{amount:unknown;chain:string;status:string;tx_hash?:unknown;referral_amount:unknown}):string;
export function signerUrl(value:unknown):string|null;
