import {test} from "node:test";
import assert from "node:assert/strict";
import {observe,validateEvidence} from "../scripts/testnet-evidence.mjs";
const h=n=>"0x"+n.toString(16).padStart(64,"0"),a=n=>"0x"+n.toString(16).padStart(40,"0");
const receipt={transactionHash:h(1),blockHash:h(2),blockNumber:100n,status:"success"};
const pub={getChainId:async()=>84532,getTransactionReceipt:async()=>receipt,getBlockNumber:async()=>101n,getBlock:async()=>({hash:h(2)})};
test("read-only observation refuses uncertain, reverted and wrong-network receipts",async()=>{
 assert.equal((await observe(pub,"base",h(1))).status,"confirmed_success");
 assert.equal((await observe({...pub,getBlockNumber:async()=>100n},"base",h(1))).status,"awaiting_confirmations");
 assert.equal((await observe({...pub,getBlock:async()=>({hash:h(3)})},"base",h(1))).status,"canonicality_unverified");
 assert.equal((await observe({...pub,getTransactionReceipt:async()=>{throw Error("offline")}},"base",h(1))).status,"receipt_unavailable");
 assert.equal((await observe({...pub,getTransactionReceipt:async()=>({...receipt,status:"reverted"})},"base",h(1))).status,"confirmed_revert");
 await assert.rejects(observe({...pub,getChainId:async()=>1},"base",h(1)),/RPC_CHAIN_MISMATCH/);
 await assert.rejects(observe(pub,"base",h(1),1),/INVALID_CONFIRMATION_THRESHOLD/);
});
test("deployment evidence requires separate recorded hashes and source commit",()=>{
 const cfg={chainId:84532,paused:true,deployer:a(1),admin:a(2),operator:a(3),token:a(4),distributor:a(5),supply:"150",sourceCommit:"a".repeat(40),transactions:{tokenCreation:h(1),distributorCreation:h(2),treasuryFunding:h(3)}};
 assert.equal(validateEvidence("base",cfg).hashes.length,3);
 assert.throws(()=>validateEvidence("base",{...cfg,sourceCommit:null}),/SOURCE_COMMIT_REQUIRED/);
 assert.throws(()=>validateEvidence("base",{...cfg,transactions:{...cfg.transactions,treasuryFunding:h(1)}}),/DUPLICATE_TRANSACTION_HASH/);
});
