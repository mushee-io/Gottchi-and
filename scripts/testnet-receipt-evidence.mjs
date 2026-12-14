// Read-only receipt evidence. Never signs, broadcasts, writes DB state or marks a payout confirmed.
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {createPublicClient,http,defineChain,getAddress,encodeDeployData,encodeFunctionData} from "viem";
import {testnetId} from "../src/testnet-rules.mjs";
import {parsePlan,inspect} from "./testnet-deployment-plan.mjs";
import {compile} from "./compile-contracts.mjs";
const hash=v=>typeof v==="string"&&/^0x[0-9a-f]{64}$/i.test(v)&&!/^0x0{64}$/i.test(v);
const fail=code=>{throw Error(code);};
const same=(a,b)=>typeof a==="string"&&typeof b==="string"&&a.toLowerCase()===b.toLowerCase();
export function validateRecord(network,row){
 const p=parsePlan(network,row,"verify");
 if(!/^[0-9a-f]{40}$/.test(row.sourceCommit??""))fail("SOURCE_COMMIT_REQUIRED");
 if(typeof row.compiler!=="string"||!row.compiler)fail("COMPILER_REQUIRED");
 const txs=[row.tokenTx,row.distributorTx,row.fundingTx];
 if(txs.some(x=>!hash(x))||new Set(txs.map(x=>x.toLowerCase())).size!==3)fail("DISTINCT_TRANSACTION_HASHES_REQUIRED");
 return {...p,sourceCommit:row.sourceCommit,compiler:row.compiler,tokenTx:txs[0],distributorTx:txs[1],fundingTx:txs[2]};
}
export async function observe(pub,id,txHash,minConfirmations=2){
 if(!hash(txHash))fail("INVALID_TRANSACTION_HASH");
 if(!Number.isSafeInteger(minConfirmations)||minConfirmations<2||minConfirmations>10000)fail("INVALID_CONFIRMATIONS");
 if(await pub.getChainId()!==id)fail("RPC_CHAIN_MISMATCH");
 let receipt;
 try{receipt=await pub.getTransactionReceipt({hash:txHash});}
 catch(e){return {state:e?.name==="TransactionReceiptNotFoundError"?"receipt_not_found":"rpc_unavailable",hash:txHash};}
 if(!same(receipt.transactionHash,txHash))return {state:"receipt_mismatch",hash:txHash};
 try{
  const [tip,block]=await Promise.all([pub.getBlockNumber({cacheTime:0}),pub.getBlock({blockNumber:receipt.blockNumber})]);
  if(!same(block.hash,receipt.blockHash)||tip<receipt.blockNumber)return {state:"canonicality_unverified",hash:txHash};
  const confirmations=tip-receipt.blockNumber+1n;
  const state=confirmations<BigInt(minConfirmations)?"confirming":receipt.status==="success"?"observed_success":receipt.status==="reverted"?"observed_revert":"receipt_mismatch";
  return {state,hash:txHash,confirmations:String(confirmations),block:String(receipt.blockNumber),blockHash:receipt.blockHash,receipt};
 }catch{return {state:"rpc_unavailable",hash:txHash};}
}
export async function verifyRecord(pub,p,artifacts,checkoutCommit){
 if(p.sourceCommit!==checkoutCommit)fail("CHECKOUT_COMMIT_MISMATCH");
 if(p.compiler!==artifacts.GottchiTestToken.compiler)fail("COMPILER_MISMATCH");
 const T=artifacts.GottchiTestToken,D=artifacts.GottchiDistributor;
 const expected=[
  {hash:p.tokenTx,created:p.token,to:null,data:encodeDeployData({abi:T.abi,bytecode:T.bytecode,args:[p.supply]})},
  {hash:p.distributorTx,created:p.distributor,to:null,data:encodeDeployData({abi:D.abi,bytecode:D.bytecode,args:[p.token,p.admin,p.operator]})},
  {hash:p.fundingTx,created:null,to:p.token,data:encodeFunctionData({abi:T.abi,functionName:"transfer",args:[p.distributor,p.supply]})}
 ];
 let prev=null;const evidence=[];
 for(const x of expected){
  const o=await observe(pub,p.id,x.hash);
  if(o.state!=="observed_success")fail("DEPLOYMENT_RECEIPT_NOT_VERIFIED");
  const tx=await pub.getTransaction({hash:x.hash}),r=o.receipt;
  if(!same(tx.hash,x.hash)||!same(tx.blockHash,r.blockHash)||tx.blockNumber!==r.blockNumber||!same(tx.from,p.deployer)||!same(r.from,p.deployer)||!(x.to===null?tx.to===null&&r.to===null:same(tx.to,x.to)&&same(r.to,x.to))||!(x.created===null?r.contractAddress===null:same(r.contractAddress,x.created))||!same(tx.input,x.data)||tx.value!==0n)fail("DEPLOYMENT_TRANSACTION_MISMATCH");
  if(prev!==null&&tx.nonce!==prev+1)fail("DEPLOYMENT_NONCE_SEQUENCE_MISMATCH");prev=tx.nonce;
  evidence.push({hash:x.hash,block:o.block,blockHash:o.blockHash,confirmations:o.confirmations});
 }
 const state=await inspect(pub,p,artifacts,"verify");
 return {mode:"read_only_deployment_evidence",sourceCommit:p.sourceCommit,network:p.name,chainId:p.id,receipts:evidence,contractState:state,notice:"Observed L2 confirmations are not L1 finality or security approval."};
}
async function main(){
 const [mode,network,arg,checkoutCommit]=process.argv.slice(2);
 const id=testnetId(network);if(!id)fail("UNSUPPORTED_NETWORK");
 const u=new URL(process.env[network.toUpperCase()+"_RPC_URL"]??"");
 if(u.protocol!=="https:"||u.username||u.password||u.hash)fail("HTTPS_RPC_REQUIRED");
 const chain=defineChain({id,name:network,nativeCurrency:{name:"Ether",symbol:"ETH",decimals:18},rpcUrls:{default:{http:[u.href]}},testnet:true});
 const pub=createPublicClient({chain,transport:http(u.href,{timeout:12000,retryCount:0})});
 if(mode==="observe"){
  const {receipt,...result}=await observe(pub,id,arg);
  console.log(JSON.stringify({network,chainId:id,...result,notice:"Receipt observation only; not payout verification. Never retry solely because receipt is missing."},null,2));
  if(result.state!=="observed_success")process.exitCode=1;return;
 }
 if(mode!=="verify-record")fail("USAGE_OBSERVE_OR_VERIFY_RECORD");
 // Caller must attest actual source checkout with git rev-parse HEAD; no automatic git operations.
 const record=validateRecord(network,JSON.parse(readFileSync(arg,"utf8"))[network]);
 console.log(JSON.stringify(await verifyRecord(pub,record,compile(),checkoutCommit),null,2));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(e=>{console.error(JSON.stringify({passed:false,issue:/^[A-Z][A-Z0-9_]+$/.test(e?.message??"")?e.message:"READ_ONLY_EVIDENCE_UNAVAILABLE"}));process.exitCode=1;});
