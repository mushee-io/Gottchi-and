import {payoutAllowed} from "../src/release-rules.mjs";
import {randomUUID} from "node:crypto";
import {neon} from "@neondatabase/serverless";
import {createPublicClient,createWalletClient,http,defineChain,parseAbi,getAddress,zeroAddress,decodeEventLog,encodeFunctionData,keccak256} from "viem";
import {privateKeyToAccount} from "viem/accounts";
import {testnetId,payoutKey,allocation} from "../src/testnet-rules.mjs";
const need=k=>{const v=process.env[k];if(!v)throw Error("Missing "+k);return v;};
const abi=parseAbi(["function operator() view returns (address)","function token() view returns (address)","function processed(bytes32) view returns (bool)","function distribute(bytes32,address,uint256,address,uint256,uint256)","event Paid(bytes32 indexed id,address indexed recipient,uint256 amount,address referrer,uint256 referral,uint256 burned)"]);
async function main(){
 if(!payoutAllowed(process.env)||process.env.TESTNET_WORKER_ENABLED!=="true")throw Error("Worker disabled");
 const network=process.argv[2],id=testnetId(network);if(!id)throw Error("Unsupported testnet");
 const rpc=need("TESTNET_RPC_URL");if(new URL(rpc).protocol!=="https:")throw Error("HTTPS RPC required");
 const chain=defineChain({id,name:network,nativeCurrency:{name:"Ether",symbol:"ETH",decimals:18},rpcUrls:{default:{http:[rpc]}},testnet:true});
 const client=createPublicClient({chain,transport:http(rpc)});
 if(await client.getChainId()!==id)throw Error("RPC chain mismatch");
 const address=getAddress(need("TESTNET_DISTRIBUTOR")),token=getAddress(need("TESTNET_TOKEN"));
 const account=privateKeyToAccount(need("TESTNET_OPERATOR_KEY"));
 if(getAddress(await client.readContract({address,abi,functionName:"operator"}))!==account.address)throw Error("Operator mismatch");
 if(getAddress(await client.readContract({address,abi,functionName:"token"}))!==token)throw Error("Token mismatch");
 const wallet=createWalletClient({chain,account,transport:http(rpc)});
 const sql=neon(need("DATABASE_URL"));
 const pending=await sql`SELECT * FROM testnet_payouts WHERE chain=${network} AND status IN ('processing','broadcast','review') ORDER BY created_at LIMIT 1`;
 let job=pending[0];
 if(job){
  if(!job.distributor_address||job.distributor_address.toLowerCase()!==address.toLowerCase()){console.log("Distributor mismatch; manual review required");return;}
  if(!job.tx_hash){console.log("Manual reconciliation required for "+job.payout_id);return;}
  const receipt=await client.getTransactionReceipt({hash:job.tx_hash}).catch(()=>null);
  if(!receipt){console.log("Receipt pending or unavailable");return;}
  if((await client.getBlockNumber())-receipt.blockNumber<1n){console.log("Awaiting second confirmation");return;}
  const expected=allocation(Number(job.amount),Number(job.referral_amount));
  const paid=receipt.status==="success"&&receipt.logs.some(log=>{if(log.address.toLowerCase()!==address.toLowerCase())return false;try{const e=decodeEventLog({abi,data:log.data,topics:log.topics});return e.eventName==="Paid"&&e.args.id===payoutKey(job.payout_id)&&e.args.recipient.toLowerCase()===job.wallet&&e.args.amount===expected.user&&e.args.referrer.toLowerCase()===(job.referral_wallet??zeroAddress).toLowerCase()&&e.args.referral===expected.referrer&&e.args.burned===expected.burn;}catch{return false;}});
  await sql`UPDATE testnet_payouts SET status=${paid?"confirmed":"review"},error_code=${paid?null:"receipt_mismatch"},updated_at=now() WHERE payout_id=${job.payout_id}::uuid AND tx_hash=${job.tx_hash} AND status IN ('processing','broadcast','review')`;
  console.log(paid?"Confirmed":"Manual review required");return;
 }
 const lease=randomUUID();
 const rows=await sql`SELECT * FROM gottchi_lease_payout(${network},${address.toLowerCase()},${lease}::uuid)`;job=rows[0];if(!job){console.log("No eligible payout");return;}
 try{
  const key=payoutKey(job.payout_id),values=allocation(Number(job.amount),Number(job.referral_amount));
  if(await client.readContract({address,abi,functionName:"processed",args:[key]}))throw Error("Already processed");
  await client.simulateContract({account,address,abi,functionName:"distribute",args:[key,getAddress(job.wallet),values.user,job.referral_wallet?getAddress(job.referral_wallet):zeroAddress,values.referrer,values.burn]});
  const data=encodeFunctionData({abi,functionName:"distribute",args:[key,getAddress(job.wallet),values.user,job.referral_wallet?getAddress(job.referral_wallet):zeroAddress,values.referrer,values.burn]});
  const request=await wallet.prepareTransactionRequest({account,to:address,data,chain});
  const raw=await account.signTransaction(request);
  const hash=keccak256(raw);
  const saved=await sql`SELECT gottchi_prepare_payout(${job.payout_id}::uuid,${lease}::uuid,${hash}) AS ok`;
  if(saved[0]?.ok!==true)throw Error("Payout paused or lease revoked");
  // The hash is durable before network transmission. Never send if persistence failed.
  const sent=await client.sendRawTransaction({serializedTransaction:raw});
  if(sent.toLowerCase()!==hash.toLowerCase())throw Error("Unexpected transaction hash");
  console.log("Broadcast recorded; run worker again to confirm.");
 }catch{
  await sql`UPDATE testnet_payouts SET status='review',error_code='manual_reconciliation_required',updated_at=now() WHERE payout_id=${job.payout_id}::uuid AND worker_lease=${lease}::uuid AND status IN ('processing','broadcast')`;
  console.log("Manual reconciliation required; no automatic retry.");
 }
}
main().catch(()=>{console.error("Testnet worker stopped; check configuration privately.");process.exitCode=1;});
