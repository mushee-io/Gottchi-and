export function isAdmin(id:number,allowlist:unknown):boolean;
export function parseCampaign(text:unknown):{amount:number;referral:number;maxClaims:number;budget:number}|null;
export function parseTask(text:unknown):{slot:number;chat:string;url:string;name:string}|null;
export function parseUserId(text:unknown):number|null;
