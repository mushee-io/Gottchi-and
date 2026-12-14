const names=Object.freeze({base:"Base Sepolia",optimism:"OP Sepolia",ink:"Ink Sepolia"});
export function networkName(chain){return Object.hasOwn(names,chain)?names[chain]:"Unsupported network";}
export function txLink(chain,hash){if(!/^0x[0-9a-fA-F]{64}$/.test(String(hash)))return null;const roots={base:"https://sepolia.basescan.org/tx/",optimism:"https://sepolia-optimism.etherscan.io/tx/",ink:"https://explorer-sepolia.inkonchain.com/tx/"};return Object.hasOwn(roots,chain)?roots[chain]+hash:null;}
export function payoutText(row){const state={queued:"Queued",processing:"Processing",broadcast:"Broadcast · awaiting confirmation",confirmed:"Confirmed",review:"Under review"};return String(row.amount)+" test GOTTCHI · "+networkName(row.chain)+" · "+(state[row.status]??"Unknown")+(txLink(row.chain,row.tx_hash)?"\n"+txLink(row.chain,row.tx_hash):"");}
export function noticeText(kind,row){if(kind==="claim_confirmed")return "GOTTCHI / CLAIM CONFIRMED\n"+payoutText(row)+"\nTest tokens only; no financial value.";
if(kind==="referral_confirmed")return "GOTTCHI / REFERRAL CONFIRMED\n"+String(Number(row.referral_amount)/2)+" test GOTTCHI · "+networkName(row.chain)+(txLink(row.chain,row.tx_hash)?"\n"+txLink(row.chain,row.tx_hash):"")+"\nTest tokens only.";
if(kind==="claim_review")return "GOTTCHI / CLAIM UNDER REVIEW\nCheck History for the latest status. Do not submit another claim.";
throw Error("Unknown notification");}
export function signerUrl(value){try{const u=new URL(String(value));return u.protocol==="https:"&&!u.username&&!u.password&&!u.search&&!u.hash?u.href:null;}catch{return null;}}
