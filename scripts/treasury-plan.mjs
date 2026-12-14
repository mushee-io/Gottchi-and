// Offline arithmetic only. No network, database, wallet or signing APIs.
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
const networks=["base","optimism","ink"];
const fail=code=>{throw Error(code);};
function whole(v,max,min=0n){
 if(typeof v!=="string"||!(/^(0|[1-9][0-9]{0,12})$/).test(v))fail("INVALID_INTEGER");
 const n=BigInt(v);if(n<min||n>max)fail("OUT_OF_RANGE");return n;
}
export function treasuryPlan(c){
 if(!c||c.mode!=="planning_only"||c.approved!==false)fail("PLANNING_ONLY_REQUIRED");
 const amount=whole(c.claimAmount,1000000n,1n),referral=whole(c.referralAmount,1000000n),cap=whole(c.maxClaims,1000000n,1n),budget=whole(c.globalBudget,1000000000000n,1n);
 if(referral%2n)fail("REFERRAL_MUST_SPLIT_EQUALLY");
 if(!c.networks||Object.keys(c.networks).length!==3||networks.some(n=>!Object.hasOwn(c.networks,n)))fail("THREE_TESTNETS_REQUIRED");
 let totalClaims=0n,totalRequired=0n,totalTreasury=0n;
 const rows=networks.map(network=>{
  const v=c.networks[network],claims=whole(v?.maxClaims,cap),treasury=whole(v?.treasury,999999999n);
  const worst=claims*(amount+referral);
  if(treasury<worst)fail("NETWORK_TREASURY_SHORTFALL");
  totalClaims+=claims;totalRequired+=worst;totalTreasury+=treasury;
  return {network,maxClaims:String(claims),claimantTokens:String(claims*amount),referrerTokens:String(claims*referral/2n),burnTokens:String(claims*referral/2n),worstCaseTokens:String(worst),plannedTreasury:String(treasury),reserve:String(treasury-worst)};
 });
 if(totalClaims>cap)fail("GLOBAL_CLAIM_CAP_EXCEEDED");
 if(totalRequired>budget||totalTreasury>budget)fail("GLOBAL_BUDGET_EXCEEDED");
 return {mode:"planning_only",approved:false,networks:rows,totalClaims:String(totalClaims),globalClaimCap:String(cap),worstCaseTokens:String(totalRequired),totalTreasury:String(totalTreasury),globalBudget:String(budget),unallocatedBudget:String(budget-totalTreasury),notice:"Conservative all-referred scenario; no minting, funding, per-chain enforcement or approval. Gas costs separate."};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{console.log(JSON.stringify(treasuryPlan(JSON.parse(readFileSync(process.argv[2],"utf8"))),null,2));}
 catch(e){console.error(JSON.stringify({passed:false,issue:/^[A-Z][A-Z0-9_]+$/.test(e?.message??"")?e.message:"PLAN_INVALID"}));process.exitCode=1;}
}
