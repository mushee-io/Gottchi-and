// Phase V: offline funding arithmetic and public-address inventory. Never signs or sends.
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {getAddress,zeroAddress,formatEther} from "viem";
const chains={base:84532,optimism:11155420,ink:763373};
const localGas={base:1239978n,optimism:1239998n,ink:1240018n};
const fail=code=>{throw Error(code);};
function integer(value,max,min=0n){
 if(typeof value!=="string"||!(/^(0|[1-9][0-9]{0,29})$/).test(value))fail("INVALID_INTEGER");
 const n=BigInt(value);if(n<min||n>max)fail("FUNDING_INPUT_OUT_OF_RANGE");return n;
}
function addr(value){
 try{const a=getAddress(value);if(a===zeroAddress)fail("ZERO_ADDRESS");return a;}catch{fail("INVALID_PUBLIC_ADDRESS");}
}
const ceiling=10n**24n;
const exact=(obj,keys)=>obj&&typeof obj==="object"&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
export function fundingPlan(c){
 if(!exact(c,["mode","approved","networks"])||c.mode!=="planning_only"||c.approved!==false||!exact(c.networks,Object.keys(chains)))fail("PLANNING_ONLY_THREE_NETWORKS");
 const seen=new Set();
 const rows=Object.entries(chains).map(([network,chainId])=>{
  const v=c.networks[network];
  if(!exact(v,["chainId","deployer","admin","operator","deploymentGasUnits","maxFeePerGasWei","l1DataFeesWei","operatorFeesWei","contingencyBps","adminReserveWei","workerReserveWei","deployerBalanceWei","adminBalanceWei","operatorBalanceWei"])||v.chainId!==chainId)fail("INVALID_NETWORK_CONFIG");
  const roles=Object.fromEntries(["deployer","admin","operator"].map(role=>[role,addr(v[role])]));
  for(const a of Object.values(roles)){if(seen.has(a))fail("NINE_DISTINCT_ADDRESSES_REQUIRED");seen.add(a);}
  const gas=integer(v.deploymentGasUnits,1000000000n,localGas[network]),fee=integer(v.maxFeePerGasWei,10n**15n,1n);
  const l1=integer(v.l1DataFeesWei,ceiling),operatorFee=integer(v.operatorFeesWei,ceiling);
  const bps=integer(v.contingencyBps,10000n);
  const execution=gas*fee,subtotal=execution+l1+operatorFee,margin=(subtotal*bps+9999n)/10000n;
  const targets={deployer:subtotal+margin,admin:integer(v.adminReserveWei,ceiling),operator:integer(v.workerReserveWei,ceiling)};
  const walletFunding=Object.entries(roles).map(([role,address])=>{
   const input=v[role+"BalanceWei"],balance=input===null?null:integer(input,ceiling);
   const required=targets[role],shortfall=balance===null?null:required>balance?required-balance:0n;
   return {role,address,targetWei:String(required),targetTestETH:formatEther(required),reportedBalanceWei:balance===null?null:String(balance),shortfallWei:shortfall===null?null:String(shortfall),shortfallTestETH:shortfall===null?null:formatEther(shortfall)};
  });
  return {network,chainId,localRehearsalGas:String(localGas[network]),plannedGasUnits:String(gas),executionFeeWei:String(execution),l1DataFeesWei:String(l1),operatorFeesWei:String(operatorFee),contingencyWei:String(margin),walletFunding};
 });
 return {mode:"planning_only",approved:false,balanceSource:"user_supplied_not_rpc_verified",networks:rows,notice:"Gas units are local evidence, not a public fee quote. Refresh all fee inputs and balances from trusted RPCs before separate approval. Admin and worker reserves are optional future operational funding, not deployment authorization."};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{console.log(JSON.stringify(fundingPlan(JSON.parse(readFileSync(process.argv[2],"utf8"))),null,2));}
 catch(e){console.error(JSON.stringify({passed:false,issue:/^[A-Z][A-Z0-9_]+$/.test(e?.message??"")?e.message:"FUNDING_PLAN_INVALID"}));process.exitCode=1;}
}
