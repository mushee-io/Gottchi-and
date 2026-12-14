// Phase II: public RPC reads only. No wallet clients, signatures, DB writes or broadcasts.
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {createPublicClient,http,defineChain,getAddress,encodeDeployData,encodeFunctionData,decodeEventLog,keccak256} from "viem";
import {parsePlan,inspect} from "./testnet-deployment-plan.mjs";
import {compile} from "./compile-contracts.mjs";
const fail=code=>{throw Error(code);};
const hash=v=>{if(typeof v!=="string"||!/^0x[0-9a-fA-F]{64}$/.test(v)||/^0x0{64}$/.test(v))fail("INVALID_HASH");return v.toLowerCase();};
const same=(a,b)=>typeof a==="string"&&typeof b==="string"&&a.toLowerCase()===b.toLowerCase();
export function lockedEnvironment(env){
 if(env.GOTTCHI_STAGE!=="staging"||env.GOTTCHI_MODE!=="disabled")fail("STAGING_DISABLED_REQUIRED");
 for(const k of ["TELEGRAM_WEBHOOK_ENABLED","TESTNET_WORKER_ENABLED","TESTNET_SUPERVISOR_ENABLED","NOTIFICATIONS_ENABLED","SPONSORSHIPS_ENABLED","PILOT_MONITOR_ENABLED"]){
  if(env[k]!==undefined&&env[k]!=="false")fail("UNSAFE_FEATURE_FLAG");
 }
 if(Object.entries(env).some(([k,v])=>v&&(/(?:KEY|PRIVATE_KEY|MNEMONIC|SEED_PHRASE)$/.test(k)||["BOT_TOKEN","TELEGRAM_WEBHOOK_SECRET","DATABASE_URL"].includes(k))))fail("SECRET_IN_READ_ONLY_HOST");
}
export function parseRecord(network,record){
 if(!record||record.schemaVersion!==1||!/^([a-f0-9]{40})$/.test(record.sourceCommit??"")||typeof record.compiler!=="string"||!record.compiler)fail("INVALID_RECORD_METADATA");
 const p=parsePlan(network,record,"verify");
 const txs=["tokenCreation","distributorCreation","treasuryFunding"].map(k=>({kind:k,hash:hash(record.transactions?.[k])}));
 if(new Set(txs.map(t=>t.hash)).size!==3)fail("DUPLICATE_TRANSACTION");
 if(!Number.isSafeInteger(record.minConfirmations)||record.minConfirmations<2||record.minConfirmations>1000)fail("CONFIRMATIONS_INVALID");
 return {p,txs,minConfirmations:record.minConfirmations,sourceCommit:record.sourceCommit,compiler:record.compiler};
}
export async function observe(pub,txHash,minConfirmations,head){
 const h=hash(txHash);
 let r;
 try{r=await pub.getTransactionReceipt({hash:h});}
 catch(e){if(e?.name==="TransactionReceiptNotFoundError")return {hash:h,state:"not_observed"};return {hash:h,state:"rpc_unavailable"};}
 if(!r||!same(r.transactionHash,h)||typeof r.blockNumber!=="bigint"||r.blockNumber>head)return {hash:h,state:"review"};
 let block;
 try{block=await pub.getBlock({blockNumber:r.blockNumber});}catch{return {hash:h,state:"rpc_unavailable"};}
 if(!same(block.hash,r.blockHash))return {hash:h,state:"reorg_or_inconsistent"};
 const confirmations=head-r.blockNumber+1n;
 const info={hash:h,block:String(r.blockNumber),blockHash:r.blockHash,confirmations:String(confirmations)};
 if(r.status==="reverted")return {...info,state:"reverted"};
 if(r.status!=="success")return {...info,state:"review"};
 if(confirmations<BigInt(minConfirmations))return {...info,state:"confirming"};
 return {...info,state:"confirmed_success",receipt:r};
}
export async function verifyRecord(pub,record,artifacts){
 const {p,txs,minConfirmations}=record;
 if(await pub.getChainId()!==p.id)fail("RPC_CHAIN_MISMATCH");
 const T=artifacts.GottchiTestToken,D=artifacts.GottchiDistributor;
 if(record.compiler!==T.compiler||record.compiler!==D.compiler)fail("COMPILER_MISMATCH");
 const head=await pub.getBlockNumber();
 const observed=await Promise.all(txs.map(t=>observe(pub,t.hash,minConfirmations,head)));
 const publicStates=observed.map(({receipt,...o},i)=>({...o,kind:txs[i].kind}));
 if(observed.some(o=>o.state!=="confirmed_success"))return {network:p.name,sourceCommit:record.sourceCommit,head:String(head),verified:false,transactions:publicStates,action:"Preserve hashes; investigate manually. No automatic retry."};
 const transactions=await Promise.all(txs.map(t=>pub.getTransaction({hash:t.hash})));
 const expected=[
  {to:null,created:p.token,input:encodeDeployData({abi:T.abi,bytecode:T.bytecode,args:[p.supply]})},
  {to:null,created:p.distributor,input:encodeDeployData({abi:D.abi,bytecode:D.bytecode,args:[p.token,p.admin,p.operator]})},
  {to:p.token,created:null,input:encodeFunctionData({abi:T.abi,functionName:"transfer",args:[p.distributor,p.supply]})}
 ];
 for(let i=0;i<3;i++){
  const tx=transactions[i],r=observed[i].receipt,e=expected[i];
  if(!same(tx.hash,txs[i].hash)||!same(tx.blockHash,r.blockHash)||tx.blockNumber!==r.blockNumber||!same(tx.from,p.deployer)||!same(r.from,p.deployer)||tx.value!==0n||!same(tx.input,e.input))fail("TRANSACTION_EVIDENCE_MISMATCH");
  if(e.to===null?(tx.to!==null||r.to!==null):(!same(tx.to,e.to)||!same(r.to,e.to)))fail("TRANSACTION_DESTINATION_MISMATCH");
  if(e.created===null?r.contractAddress!==null:!same(r.contractAddress,e.created))fail("CREATED_ADDRESS_MISMATCH");
  if(i>0&&(tx.nonce!==transactions[i-1].nonce+1||r.blockNumber<observed[i-1].receipt.blockNumber||(r.blockNumber===observed[i-1].receipt.blockNumber&&r.transactionIndex<=observed[i-1].receipt.transactionIndex)))fail("DEPLOYMENT_SEQUENCE_MISMATCH");
 }
 const transferred=observed[2].receipt.logs.some(l=>{
  if(!same(l.address,p.token))return false;
  try{const e=decodeEventLog({abi:T.abi,data:l.data,topics:l.topics});return e.eventName==="Transfer"&&same(e.args.from,p.deployer)&&same(e.args.to,p.distributor)&&e.args.value===p.supply;}catch{return false;}
 });
 if(!transferred)fail("TREASURY_TRANSFER_EVENT_MISSING");
 const state=await inspect(pub,p,artifacts,"verify");
 return {network:p.name,sourceCommit:record.sourceCommit,head:String(head),verified:true,transactions:publicStates,state,tokenCreationHash:keccak256(T.bytecode),distributorCreationHash:keccak256(D.bytecode),notice:"RPC evidence only; source commit checkout and independent review must be confirmed manually. Confirmations are not rollup L1 finality."};
}
async function main(){
 lockedEnvironment(process.env);
 const [name,file]=process.argv.slice(2);
 if(!file)fail("USAGE_NETWORK_RECORD");
 const record=parseRecord(name,JSON.parse(readFileSync(file,"utf8"))[name]);
 const rpc=new URL(process.env[name.toUpperCase()+"_RPC_URL"]??"");
 if(rpc.protocol!=="https:"||rpc.username||rpc.password||rpc.hash)fail("HTTPS_RPC_REQUIRED");
 const chain=defineChain({id:record.p.id,name,nativeCurrency:{name:"Ether",symbol:"ETH",decimals:18},rpcUrls:{default:{http:[rpc.href]}},testnet:true});
 const pub=createPublicClient({chain,transport:http(rpc.href,{retryCount:0,timeout:12000})});
 const report=await verifyRecord(pub,record,compile());console.log(JSON.stringify(report,null,2));if(!report.verified)process.exitCode=1;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(e=>{console.error(JSON.stringify({verified:false,issue:/^[A-Z][A-Z0-9_]+$/.test(e?.message??"")?e.message:"READ_ONLY_MONITOR_FAILED",action:"Manual review; no automatic retry."}));process.exitCode=1;});
