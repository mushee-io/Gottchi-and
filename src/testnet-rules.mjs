export const chainIds=Object.freeze({base:84532,optimism:11155420,ink:763373});
export function testnetId(chain){return Object.hasOwn(chainIds,chain)?chainIds[chain]:null;}
export function payoutKey(uuid){if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(uuid))throw Error("Invalid payout ID");return "0x"+uuid.replaceAll("-","").toLowerCase().padStart(64,"0");}
export function challengeMessage(bot,id,wallet,nonce,expiry){return ["Gottchi testnet wallet verification","Bot: @"+bot,"Telegram ID: "+id,"Wallet: "+wallet,"Nonce: "+nonce,"Expires: "+expiry,"Sign only to prove wallet ownership. No transaction or token approval."].join("\n");}
export function allocation(amount,referral){if(!Number.isSafeInteger(amount)||amount<1||!Number.isSafeInteger(referral)||referral<0||referral%2)throw Error("Invalid allocation");return {user:BigInt(amount)*10n**18n,referrer:BigInt(referral/2)*10n**18n,burn:BigInt(referral/2)*10n**18n};}
