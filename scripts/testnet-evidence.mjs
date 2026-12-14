// Phase II evidence and recovery: public RPC reads only, no signer or database client.
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {createPublicClient,http,defineChain,getAddress,encodeDeployData,encodeFunctionData} from "viem";
import {testnetId} from "../src/testnet-rules.mjs";
import {parsePlan,inspect} from "./testnet-deployment-plan.mjs";
import {compile} from "./compile-contracts.mjs";
const fail=code=>{throw Error(code);};
const hash=v=>{if(typeof v!=="string"||!/^0x[0-9a-fA-F]{64}$/.test(v)||/^0x0{64}$/.test(v))fail("INVALID_HASH");return v.toLowerCase();};
const same=(a,b)=>typeof a==="string"&&typeof b==="string"&&a.toLowerCase()===b.toLowerCase();
export function validateEvidence(network,cfg){
 const plan=parsePlan(network,cfg,"verify");
 if(typeof cfg.sourceCommit!=="string"||!(/^[0-9a-f]{40}$/).test(cfg.sourceCommit))fail("SOURCE_COMMIT_REQUIRED");
 const hashes=["tokenCreation","distributorCreation","treasuryFunding"].map(k=>hash(cfg.transactions?.[k]));
 if(new Set(hashes).size!==3)fail("DUPLICATE_TRANSACTION_HASH");
 return {plan,sourceCommit:cfg.sourceCommit,hashes};
}
export async function observe(pub,network,txHash,minConfirmations=2){
 const id=testnetId(network);if(!id)fail("UNSUPPORTED_CHAIN");
 const tx=hash(txHash);
 if(!Number.isSafeInteger(minConfirmations)||minConfirmations<2||minConfirmations>1000)fail("INVALID_CONFIRMATION_THRESHOLD");
 if(await pub.getChainId()!==id)fail("RPC_CHAIN_MISMATCH");
 let receipt;
 try{receipt=await pub.getTransactionReceipt({hash:tx});}catch{return {network,txHash:tx,status:"receipt_unavailable",action:"Preserve hash; check independent RPC and explorer; do not retry."};}
 if(!receipt||!same(receipt.transactionHash,tx))return {network,txHash:tx,status:"receipt_unavailable",action:"Preserve hash; inspect manually."};
 const [head,block]=await Promise.all([pub.getBlockNumber({cacheTime:0}),pub.getBlock({blockNumber:receipt.blockNumber})]);
 if(!same(block.hash,receipt.blockHash)||head<receipt.blockNumber)return {network,txHash:tx,status:"canonicality_unverified",action:"Preserve hash; investigate possible reorganization."};
 const confirmations=head-receipt.blockNumber+1n;
 const status=confirmations<BigInt(minConfirmations)?"awaiting_confirmations":receipt.status==="success"?"confirmed_success":receipt.status==="reverted"?"confirmed_revert":"receipt_unverified";
 return {network,txHash:tx,status,blockNumber:String(receipt.blockNumber),blockHash:receipt.blockHash,confirmations:String(confirmations),action:status==="confirmed_success"?"Compare transaction and expected events before recording completion.": "Preserve hash; manual review; no automatic retry."};
}
export async function verifyEvidence(pub,network,cfg,artifacts){
 const {plan,sourceCommit,hashes}=validateEvidence(network,cfg);
 const T=artifacts.GottchiTestToken,D=artifacts.GottchiDistributor;
 const expected=[
 {to:null,contract:plan.token,input:encodeDeployData({abi:T.abi,bytecode:T.bytecode,args:[plan.supply]})},
 {to:null,contract:plan.distributor,input:encodeDeployData({abi:D.abi,bytecode:D.bytecode,args:[plan.token,plan.admin,plan.operator]})},
 {to:plan.token,contract:null,input:encodeFunctionData({abi:T.abi,functionName:"transfer",args:[plan.distributor,plan.supply]})}];
 const records=[];
 for(let i=0;i<hashes.length;i++){
  const result=await observe(pub,network,hashes[i]);
  if(result.status!=="confirmed_success")fail("DEPLOYMENT_RECEIPT_NOT_CONFIRMED");
  const [tx,r]=await Promise.all([pub.getTransaction({hash:hashes[i]}),pub.getTransactionReceipt({hash:hashes[i]})]);
  const e=expected[i];
  if(!same(tx.hash,hashes[i])||!same(r.transactionHash,hashes[i])||!same(tx.blockHash,result.blockHash)||!same(r.blockHash,result.blockHash)||r.status!=="success"||!same(tx.from,plan.deployer)||!same(r.from,plan.deployer)||tx.value!==0n||!same(tx.input,e.input)||(e.to===null?tx.to!==null||r.to!==null:!same(tx.to,e.to)||!same(r.to,e.to))||(e.contract===null?r.contractAddress!==null:!same(r.contractAddress,e.contract)))fail("DEPLOYMENT_TRANSACTION_MISMATCH");
  records.push({...result,nonce:tx.nonce,gasUsed:String(r.gasUsed)});
 }
 if(records[1].nonce!==records[0].nonce+1||records[2].nonce!==records[1].nonce+1||BigInt(records[0].blockNumber)>BigInt(records[1].blockNumber)||BigInt(records[1].blockNumber)>BigInt(records[2].blockNumber))fail("DEPLOYMENT_ORDER_MISMATCH");
 const state=await inspect(pub,plan,artifacts,"verify");
 return {mode:"read_only_deployment_evidence",sourceCommit,sourceCommitNote:"Caller-supplied label; run from reviewed checkout and verify independently.",records,state,approval:false};
}
async function main(){
 const [mode,network,input]=process.argv.slice(2);
 if(!["observe","verify"].includes(mode)||!testnetId(network)||!input)fail("USAGE_OBSERVE_OR_VERIFY");
 const rpc=new URL(process.env[network.toUpperCase()+"_RPC_URL"]??"");
 if(rpc.protocol!=="https:"||rpc.username||rpc.password||rpc.hash)fail("HTTPS_RPC_REQUIRED");
 const chain=defineChain({id:testnetId(network),name:network,nativeCurrency:{name:"Ether",symbol:"ETH",decimals:18},rpcUrls:{default:{http:[rpc.href]}},testnet:true});
 const pub=createPublicClient({chain,transport:http(rpc.href,{timeout:12000,retryCount:0}),cacheTime:0});
 const result=mode==="observe"?await observe(pub,network,input):await verifyEvidence(pub,network,JSON.parse(readFileSync(input,"utf8"))[network],compile());
 console.log(JSON.stringify(result,null,2));
 if(mode==="observe"&&result.status!=="confirmed_success")process.exitCode=1;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(e=>{console.error(JSON.stringify({passed:false,issue:/^[A-Z][A-Z0-9_]+$/.test(e?.message??"")?e.message:"READ_ONLY_EVIDENCE_FAILED"}));process.exitCode=1;});
