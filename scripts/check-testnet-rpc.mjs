// Read-only public testnet check. No secrets or dependencies.
const networks = [
 ["base",84532,"https://sepolia.base.org"],
 ["optimism",11155420,"https://sepolia.optimism.io"],
 ["ink",763373,"https://rpc-gel-sepolia.inkonchain.com"]
];
async function rpc(url,method){
 const r=await fetch(url,{method:"POST",redirect:"error",headers:{"Content-Type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params:[]}),signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error("RPC HTTP failure");
 const body=await r.json();
 if(body.error||!/^0x[0-9a-f]+$/i.test(String(body.result)))throw Error("Invalid RPC response");
 return BigInt(body.result);
}
const results=await Promise.all(networks.map(async ([network,id,url])=>{
 try{const actual=await rpc(url,"eth_chainId");
 if(actual!==BigInt(id))return {network,expected:id,actual:actual.toString(),status:"wrong_chain"};
 const block=await rpc(url,"eth_blockNumber");
 return {network,chain_id:id,block:block.toString(),status:"reachable"};
 }catch{return {network,expected:id,status:"unavailable"};}
}));
console.log(JSON.stringify(results,null,2));
if(results.some(r=>r.status!=="reachable"))process.exitCode=1;
