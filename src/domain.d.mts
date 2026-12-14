export function walletAddress(value: unknown): string | null;
export function referralId(payload: unknown,self:number): string | null;
export function eligible(status:string,isMember?:boolean):boolean;
export function claimGate(wallet:string|null,checks:boolean[],existing:boolean):"already_claimed"|"wallet_required"|"tasks_required"|"ready";
export function rewardSplit(total:number):{referrer:number,burn:number};
