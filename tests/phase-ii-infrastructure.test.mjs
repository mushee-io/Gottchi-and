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
test("deployment evidence rejects missing, duplicate or fabricated placeholder hashes",()=>{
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
