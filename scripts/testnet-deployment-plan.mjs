// No signing, wallet clients, funding or transaction submission.
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {createPublicClient,http,defineChain,getAddress,zeroAddress,getContractAddress,encodeDeployData,parseEther,formatEther,keccak256} from "viem";
import {testnetId} from "../src/testnet-rules.mjs";
import {compile} from "./compile-contracts.mjs";
const fail=code=>{throw Error(code);};
const address=v=>{try{const a=getAddress(v);if(a===zeroAddress)fail("ZERO_ADDRESS");return a;}catch{fail("INVALID_ADDRESS");}};
export function parsePlan(name,cfg,mode){
 const id=testnetId(name);if(!id)fail("UNSUPPORTED_CHAIN");
 if(!cfg||cfg.chainId!==id)fail("CONFIG_CHAIN_MISMATCH");
 if(cfg.paused!==true)fail("PAUSE_REQUIRED");
 if(typeof cfg.supply!=="string"||!(/^[1-9][0-9]{0,8}$/).test(cfg.supply))fail("SUPPLY_REQUIRED");
 const deployer=address(cfg.deployer),admin=address(cfg.admin),operator=address(cfg.operator);
 if(new Set([deployer,admin,operator]).size!==3)fail("WALLETS_MUST_BE_DISTINCT");
 const result={name,id,deployer,admin,operator,supply:parseEther(cfg.supply)};
 if(mode==="verify"){
  result.token=address(cfg.token);result.distributor=address(cfg.distributor);
  if(new Set([deployer,admin,operator,result.token,result.distributor]).size!==5)fail("CONTRACT_ADDRESS_COLLISION");
 }
 return result;
}
export function expectedRuntime(artifact,token){
 let body=artifact.deployedBytecode.slice(2);
 const groups=Object.values(artifact.immutableReferences??{});
 if(!token&&groups.length)fail("UNEXPECTED_TOKEN_IMMUTABLES");
 if(token){
  if(groups.length!==1||!groups[0].length)fail("UNEXPECTED_DISTRIBUTOR_IMMUTABLES");
  const value=address(token).slice(2).toLowerCase().padStart(64,"0");
  for(const ref of groups[0]){
   const i=ref.start*2;
   if(!Number.isSafeInteger(i)||i<0||ref.length!==32||i+64>body.length||body.slice(i,i+64)!=="0".repeat(64))fail("BAD_IMMUTABLE_OFFSET");
   body=body.slice(0,i)+value+body.slice(i+64);
  }
 }
 return "0x"+body.toLowerCase();
}
export async function inspect(pub,p,artifacts,mode){
 if(await pub.getChainId()!==p.id)fail("RPC_CHAIN_MISMATCH");
 const block=await pub.getBlockNumber({cacheTime:0});
 const T=artifacts.GottchiTestToken,D=artifacts.GottchiDistributor;
 if(mode==="plan"){
  const [balance,operatorBalance,nonce,pendingNonce,gasPrice,deployerCode]=await Promise.all([
   pub.getBalance({address:p.deployer,blockNumber:block}),pub.getBalance({address:p.operator,blockNumber:block}),
   pub.getTransactionCount({address:p.deployer,blockNumber:block}),pub.getTransactionCount({address:p.deployer,blockTag:"pending"}),
   pub.getGasPrice(),pub.getCode({address:p.deployer,blockNumber:block})]);
  if(deployerCode&&deployerCode!=="0x")fail("DEPLOYER_NOT_PLAIN_EOA");
  if(nonce!==pendingNonce)fail("DEPLOYER_PENDING_TRANSACTIONS");
  const token=getContractAddress({from:p.deployer,nonce:BigInt(nonce)}),distributor=getContractAddress({from:p.deployer,nonce:BigInt(nonce)+1n});
  const [tokenCode,distCode]=await Promise.all([pub.getCode({address:token,blockNumber:block}),pub.getCode({address:distributor,blockNumber:block})]);
  if([tokenCode,distCode].some(c=>c&&c!=="0x"))fail("PREDICTED_ADDRESS_OCCUPIED");
  if(new Set([p.deployer,p.admin,p.operator,token,distributor]).size!==5)fail("PREDICTED_ADDRESS_COLLISION");
  let tokenGas=null;
  try{tokenGas=await pub.estimateGas({account:p.deployer,data:encodeDeployData({abi:T.abi,bytecode:T.bytecode,args:[p.supply]})});}catch{}
  return {network:p.name,chainId:p.id,block:String(block),mode:"read_only_plan",deployer:p.deployer,admin:p.admin,operator:p.operator,supplyUnits:p.supply.toString(),deployerTestETH:formatEther(balance),operatorTestETH:formatEther(operatorBalance),nonce,predictedToken:token,predictedDistributor:distributor,gasPriceWei:String(gasPrice),tokenDeploymentGas:tokenGas===null?null:String(tokenGas),tokenExecutionCostETH:tokenGas===null?null:formatEther(tokenGas*gasPrice),tokenExecutionBalanceSufficient:tokenGas===null?null:balance>=tokenGas*gasPrice,compiler:T.compiler,tokenCreationHash:keccak256(T.bytecode),distributorCreationHash:keccak256(D.bytecode),fullDeploymentBudgetVerified:false,notice:"Token-only estimate excludes L1 data fees, distributor deployment and funding transfer. Predicted addresses depend on unchanged nonce. No launch approval."};
 }
 const [tc,dc]=await Promise.all([pub.getCode({address:p.token,blockNumber:block}),pub.getCode({address:p.distributor,blockNumber:block})]);
 if(!tc||tc.toLowerCase()!==expectedRuntime(T))fail("TOKEN_RUNTIME_MISMATCH");
 if(!dc||dc.toLowerCase()!==expectedRuntime(D,p.token))fail("DISTRIBUTOR_RUNTIME_MISMATCH");
 const read=(address,abi,functionName,args=[])=>pub.readContract({address,abi,functionName,args,blockNumber:block});
 const [owner,operator,token,paused,supply,balance,decimals,name,symbol]=await Promise.all([
  read(p.distributor,D.abi,"owner"),read(p.distributor,D.abi,"operator"),read(p.distributor,D.abi,"token"),read(p.distributor,D.abi,"paused"),
  read(p.token,T.abi,"totalSupply"),read(p.token,T.abi,"balanceOf",[p.distributor]),read(p.token,T.abi,"decimals"),read(p.token,T.abi,"name"),read(p.token,T.abi,"symbol")]);
 if(address(owner)!==p.admin||address(operator)!==p.operator||address(token)!==p.token)fail("CONTRACT_CONFIGURATION_MISMATCH");
 if(paused!==true)fail("DISTRIBUTOR_NOT_PAUSED");
 if(supply!==p.supply)fail("TOKEN_SUPPLY_MISMATCH");
 if(balance!==p.supply)fail("TOKEN_TREASURY_MISMATCH");
 if(decimals!==18||name!=="Gottchi Test Token"||symbol!=="tGOTTCHI")fail("TOKEN_METADATA_MISMATCH");
 return {network:p.name,chainId:p.id,block:String(block),mode:"read_only_verification",token:p.token,distributor:p.distributor,admin:p.admin,operator:p.operator,paused:true,treasuryUnits:balance.toString(),compiler:T.compiler,tokenRuntimeHash:keccak256(tc),distributorRuntimeHash:keccak256(dc),verified:true,notice:"Fresh paused contract state and compiled runtime matched. Deployment receipts and independent review still required."};
}
async function main(){
 const [mode,name,file]=process.argv.slice(2);
 if(!["plan","verify"].includes(mode)||!file)fail("USAGE_PLAN_OR_VERIFY_NETWORK_CONFIG");
 const config=JSON.parse(readFileSync(file,"utf8"));
 const p=parsePlan(name,config[name],mode);
 const rpc=process.env[name.toUpperCase()+"_RPC_URL"];
 if(!rpc)fail("RPC_URL_REQUIRED");
 const u=new URL(rpc);
 if(u.protocol!=="https:"||u.username||u.password||u.hash)fail("HTTPS_RPC_REQUIRED");
 const chain=defineChain({id:p.id,name:p.name,nativeCurrency:{name:"Ether",symbol:"ETH",decimals:18},rpcUrls:{default:{http:[u.href]}},testnet:true});
 const pub=createPublicClient({chain,transport:http(u.href,{timeout:12000,retryCount:0})});
 console.log(JSON.stringify(await inspect(pub,p,compile(),mode),null,2));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(e=>{console.error(JSON.stringify({passed:false,issue:/^[A-Z][A-Z0-9_]+$/.test(e?.message??"")?e.message:"READ_ONLY_CHECK_FAILED"}));process.exitCode=1;});
