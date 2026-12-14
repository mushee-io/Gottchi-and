import {createPublicClient,http,defineChain,parseAbi,getAddress,zeroAddress,parseEther} from "viem";
import {testnetId} from "../src/testnet-rules.mjs";
import {pilotChains,healthState,safeRpc} from "../src/pilot-rules.mjs";
const distributorAbi=parseAbi(["function operator() view returns(address)","function token() view returns(address)","function owner() view returns(address)","function paused() view returns(bool)"]);
const tokenAbi=parseAbi(["function balanceOf(address) view returns(uint256)","function decimals() view returns(uint8)"]);
export async function probe(network,env=process.env){
 const start=Date.now();const result=(status,block=null)=>({chain:network,status,latency_ms:Math.min(120000,Date.now()-start),block_number:block?.toString()??null});
 const id=testnetId(network);if(!id)throw Error("Unsupported network");
 const prefix=network.toUpperCase()+"_";const rpc=safeRpc(env[prefix+"RPC_URL"]);
 const values=["TOKEN","DISTRIBUTOR","OPERATOR_ADDRESS","ADMIN_ADDRESS"].map(k=>env[prefix+k]);
 if(!rpc||values.some(v=>!v))return result("unconfigured");
 try{
 const [token,address,operator,admin]=values.map(v=>getAddress(v));
 if([token,address,operator,admin].includes(zeroAddress)||operator===admin||token===address)return result("contract_mismatch");
 const chain=defineChain({id,name:network,nativeCurrency:{name:"Ether",symbol:"ETH",decimals:18},rpcUrls:{default:{http:[rpc]}},testnet:true});
 const pub=createPublicClient({chain,transport:http(rpc,{timeout:5000,retryCount:0})});
 const actual=await pub.getChainId();if(actual!==id)return result("wrong_chain");
 const [block,code1,code2]=await Promise.all([pub.getBlockNumber(),pub.getCode({address:token}),pub.getCode({address})]);
 if(!code1||code1==="0x"||!code2||code2==="0x")return result("contract_mismatch",block);
 const [op,t,owner,paused,decimals,gas,treasury]=await Promise.all([pub.readContract({address,abi:distributorAbi,functionName:"operator"}),pub.readContract({address,abi:distributorAbi,functionName:"token"}),pub.readContract({address,abi:distributorAbi,functionName:"owner"}),pub.readContract({address,abi:distributorAbi,functionName:"paused"}),pub.readContract({address:token,abi:tokenAbi,functionName:"decimals"}),pub.getBalance({address:operator}),pub.readContract({address:token,abi:tokenAbi,functionName:"balanceOf",args:[address]})]);
 const status=healthState({expectedId:id,actualId:actual,contractsMatch:getAddress(op)===operator&&getAddress(t)===token&&getAddress(owner)===admin&&decimals===18,paused,gas,treasury,minGas:parseEther(env[prefix+"MIN_GAS"]??"0.001"),minTreasury:parseEther(env[prefix+"MIN_TREASURY"]??"150")});
 return result(status,block);
 }catch{return result("rpc_error");}
}
export async function probeAll(env=process.env){return Promise.all(pilotChains.map(c=>probe(c,env)));}
