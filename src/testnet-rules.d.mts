export const chainIds:Readonly<{base:number;optimism:number;ink:number}>;
export function testnetId(chain:string):number|null;
export function payoutKey(uuid:string):`0x${string}`;
export function challengeMessage(bot:string,id:number,wallet:string,nonce:string,expiry:string):string;
export function allocation(amount:number,referral:number):{user:bigint;referrer:bigint;burn:bigint};
