import {test} from "node:test";
import assert from "node:assert/strict";
import {workerPreparationIssues} from "../scripts/check-worker-preparation.mjs";
import {observe,validateRecord,verifyRecord} from "../scripts/testnet-receipt-evidence.mjs";
import {encodeDeployData,encodeFunctionData} from "viem";
const a=n=>"0x"+n.toString(16).padStart(40,"0");
const h=n=>"0x"+n.toString(16).padStart(64,"0");
const env={GOTTCHI_STAGE:"staging",GOTTCHI_MODE:"disabled",TESTNET_WORKER_ENABLED:"false",TESTNET_SUPERVISOR_ENABLED:"false",TELEGRAM_WEBHOOK_ENABLED:"false",NOTIFICATIONS_ENABLED:"false",SPONSORSHIPS_ENABLED:"false",PILOT_MONITOR_ENABLED:"false",BASE_RPC_URL:"https://example.invalid"};
test("isolated worker preparation cannot accept signing, bot, database or another network credentials",()=>{
 assert.deepEqual(workerPreparationIssues("base",env),[]);
 for(const key of ["TESTNET_WORKER_ENABLED","TESTNET_SUPERVISOR_ENABLED","TELEGRAM_WEBHOOK_ENABLED","NOTIFICATIONS_ENABLED","SPONSORSHIPS_ENABLED","PILOT_MONITOR_ENABLED"])assert.ok(workerPreparationIssues("base",{...env,[key]:"true"}).length);
 for(const key of ["BASE_OPERATOR_KEY","TESTNET_DEPLOYER_KEY","BOT_TOKEN","DATABASE_URL","INK_RPC_URL"])assert.ok(workerPreparationIssues("base",{...env,[key]:"fixture"}).length);
 assert.ok(workerPreparationIssues("base",{...env,BASE_ADMIN_ADDRESS:a(1),BASE_OPERATOR_ADDRESS:a(1)}).includes("ROLE_ADDRESS_COLLISION"));
 assert.ok(workerPreparationIssues("verychain",env).includes("UNSUPPORTED_NETWORK"));
});
const record={chainId:84532,paused:true,deployer:a(1),admin:a(2),operator:a(3),token:a(4),distributor:a(5),supply:"150",sourceCommit:"a".repeat(40),compiler:"fixture",tokenTx:h(1),distributorTx:h(2),fundingTx:h(3)};
test("deployment evidence rejects missing, duplicate or zero placeholder hashes",()=>{
 assert.equal(validateRecord("base",record).id,84532);
 for(const r of [{...record,fundingTx:null},{...record,fundingTx:record.tokenTx},{...record,fundingTx:h(0)},{...record,sourceCommit:null},{...record,paused:false}])assert.throws(()=>validateRecord("base",r));
});
const receipt={transactionHash:h(1),blockNumber:10n,blockHash:h(10),status:"success"};
const pub={getChainId:async()=>84532,getTransactionReceipt:async()=>receipt,getBlockNumber:async()=>11n,getBlock:async()=>({hash:h(10)})};
test("receipt monitoring distinguishes failure, missing receipt, reorg and confirmation depth",async()=>{
 assert.equal((await observe(pub,84532,h(1))).state,"observed_success");
 assert.equal((await observe({...pub,getBlockNumber:async()=>10n},84532,h(1))).state,"confirming");
 assert.equal((await observe({...pub,getTransactionReceipt:async()=>({...receipt,status:"reverted"})},84532,h(1))).state,"observed_revert");
 assert.equal((await observe({...pub,getBlock:async()=>({hash:h(11)})},84532,h(1))).state,"canonicality_unverified");
 assert.equal((await observe({...pub,getTransactionReceipt:async()=>{throw Object.assign(Error(),{name:"TransactionReceiptNotFoundError"});}},84532,h(1))).state,"receipt_not_found");
 assert.equal((await observe({...pub,getTransactionReceipt:async()=>{throw Error();}},84532,h(1))).state,"rpc_unavailable");
 await assert.rejects(observe(pub,1,h(1)),/RPC_CHAIN_MISMATCH/);
});
test("deployment verification rejects checkout and compiler mismatches before RPC",async()=>{
 const p=validateRecord("base",record);
 await assert.rejects(verifyRecord({},p,{GottchiTestToken:{compiler:"fixture"}},"b".repeat(40)),/CHECKOUT_COMMIT_MISMATCH/);
 await assert.rejects(verifyRecord({},p,{GottchiTestToken:{compiler:"other"}},record.sourceCommit),/COMPILER_MISMATCH/);
});

test("deployment receipt evidence validates calldata, sender, nonce order and paused runtime",async()=>{
 const p=validateRecord("base",record);
 const T={abi:[{type:"constructor",inputs:[{name:"supply",type:"uint256"}],stateMutability:"nonpayable"},{type:"function",name:"transfer",inputs:[{name:"to",type:"address"},{name:"value",type:"uint256"}],outputs:[{type:"bool"}],stateMutability:"nonpayable"}],bytecode:"0x6000",deployedBytecode:"0x6001",compiler:"fixture",immutableReferences:{}};
 const D={abi:[{type:"constructor",inputs:[{name:"t",type:"address"},{name:"admin",type:"address"},{name:"worker",type:"address"}],stateMutability:"nonpayable"}],bytecode:"0x6002",deployedBytecode:"0x60"+"00".repeat(32),immutableReferences:{"1":[{start:1,length:32}]}};
 const artifacts={GottchiTestToken:T,GottchiDistributor:D};
 const steps=[
  {hash:p.tokenTx,to:null,created:p.token,input:encodeDeployData({abi:T.abi,bytecode:T.bytecode,args:[p.supply]})},
  {hash:p.distributorTx,to:null,created:p.distributor,input:encodeDeployData({abi:D.abi,bytecode:D.bytecode,args:[p.token,p.admin,p.operator]})},
  {hash:p.fundingTx,to:p.token,created:null,input:encodeFunctionData({abi:T.abi,functionName:"transfer",args:[p.distributor,p.supply]})}
 ];
 const lookup=hash=>steps.findIndex(x=>x.hash===hash);
 const values={owner:p.admin,operator:p.operator,token:p.token,paused:true,totalSupply:p.supply,balanceOf:p.supply,decimals:18,name:"Gottchi Test Token",symbol:"tGOTTCHI"};
 const client={getChainId:async()=>p.id,getBlockNumber:async()=>20n,getBlock:async({blockNumber})=>({hash:h(Number(blockNumber))}),
 getTransactionReceipt:async({hash})=>{const i=lookup(hash),s=steps[i];return {transactionHash:hash,blockNumber:BigInt(10+i),blockHash:h(10+i),status:"success",from:p.deployer,to:s.to,contractAddress:s.created};},
 getTransaction:async({hash})=>{const i=lookup(hash),s=steps[i];return {hash,blockNumber:BigInt(10+i),blockHash:h(10+i),from:p.deployer,to:s.to,input:s.input,value:0n,nonce:i};},
 getCode:async({address})=>address===p.token?T.deployedBytecode:"0x60"+p.token.slice(2).toLowerCase().padStart(64,"0"),
 readContract:async({functionName})=>values[functionName]};
 const result=await verifyRecord(client,p,artifacts,p.sourceCommit);
 assert.equal(result.receipts.length,3);assert.equal(result.contractState.paused,true);
 await assert.rejects(verifyRecord({...client,getTransaction:async args=>({...await client.getTransaction(args),input:"0x00"})},p,artifacts,p.sourceCommit),/DEPLOYMENT_TRANSACTION_MISMATCH/);
 await assert.rejects(verifyRecord({...client,getTransaction:async args=>({...await client.getTransaction(args),nonce:0})},p,artifacts,p.sourceCommit),/DEPLOYMENT_NONCE_SEQUENCE_MISMATCH/);
});
