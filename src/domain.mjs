export function walletAddress(value){const s=String(value).trim();return /^0x[0-9a-fA-F]{40}$/.test(s)&&!/^0x0{40}$/.test(s)?s.toLowerCase():null;}

export function referralId(payload,self){const m=/^ref_([1-9]\d{0,15})$/.exec(String(payload).trim());if(!m)return null;const n=Number(m[1]);return Number.isSafeInteger(n)&&n!==self?String(n):null;}

export function eligible(status,isMember=false){return ["creator","administrator","member"].includes(status)||(status==="restricted"&&isMember);}

export function claimGate(wallet,checks,existing){if(existing)return "already_claimed";if(!wallet)return "wallet_required";if(!checks.length||!checks.every(Boolean))return "tasks_required";return "ready";}

export function rewardSplit(total){if(!Number.isSafeInteger(total)||total<0||total%2)throw Error("Referral allocation must be a nonnegative even integer");return {referrer:total/2,burn:total/2};}
