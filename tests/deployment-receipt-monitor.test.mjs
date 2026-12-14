import {test} from "node:test";
import assert from "node:assert/strict";
import {lockedEnvironment,parseRecord,observe,verifyRecord} from "../scripts/deployment-receipt-monitor.mjs";
import {encodeDeployData,encodeFunctionData,encodeEventTopics,encodeAbiParameters,parseAbi} from "viem";
const a=n=>"0x"+n.toString(16).padStart(40,"0"),h=n=>"0x"+n.toString(16).padStart(64,"0");
const env={GOTTCHI_STAGE:"staging",GOTTCHI_MODE:"disabled"};
const record={schemaVersion:1,sourceCommit:"a".repeat(40),compiler:"fixture",chainId:84532,paused:true,deployer:a(1),admin:a(2),operator:a(3),token:a(4),distributor:a(5),supply:"150",minConfirmations:2,transactions:{tokenCreation:h(1),distributorCreation:h(2),treasuryFunding:h(3)}};
test("read-only host rejects signing keys, DB access and enabled service flags",()=>{
 assert.doesNotThrow(()=>lockedEnvironment(env));
 for(const e of [{BASE_OPERATOR_KEY:"fixture"},{DATABASE_URL:"fixture"},{BOT_TOKEN:"fixture"},{GOTTCHI_MODE:"testnet"},{TESTNET_WORKER_ENABLED:"true"},{PILOT_MONITOR_ENABLED:"true"}])assert.throws(()=>lockedEnvironment({...env,...e}));
});
test("records require distinct hashes, supported chain and explicit confirmations",()=>{
 assert.equal(parseRecord("base",record).txs.length,3);
 assert.throws(()=>parseRecord("ink",record));
 assert.throws(()=>parseRecord("base",{...record,minConfirmations:1}));
 assert.throws(()=>parseRecord("base",{...record,transactions:{...record.transactions,treasuryFunding:h(1)}}));
});
test("receipt monitor distinguishes missing, unavailable, reorg, reverted and confirming",async()=>{
 const receipt={transactionHash:h(1),blockNumber:10n,blockHash:h(9),status:"success"};
 const pub={getTransactionReceipt:async()=>receipt,getBlock:async()=>({hash:h(9)})};
 assert.equal((await observe(pub,h(1),2,10n)).state,"confirming");
 assert.equal((await observe(pub,h(1),2,11n)).state,"confirmed_success");
 assert.equal((await observe({...pub,getBlock:async()=>({hash:h(8)})},h(1),2,11n)).state,"reorg_or_inconsistent");
 assert.equal((await observe({...pub,getTransactionReceipt:async()=>({...receipt,status:"reverted"})},h(1),2,11n)).state,"reverted");
 assert.equal((await observe({...pub,getTransactionReceipt:async()=>{throw Object.assign(Error("missing"),{name:"TransactionReceiptNotFoundError"});}},h(1),2,11n)).state,"not_observed");
 assert.equal((await observe({...pub,getTransactionReceipt:async()=>{throw Error("network");}},h(1),2,11n)).state,"rpc_unavailable");
});
test("deployment record verifies exact transaction input, transfer event and paused runtime",async()=>{
 const parsed=parseRecord("base",record),p=parsed.p;
 const T={compiler:"fixture",abi:parseAbi(["constructor(uint256 supply)","function transfer(address to,uint256 value) returns (bool)","event Transfer(address indexed from,address indexed to,uint256 value)"]),bytecode:"0x6000",deployedBytecode:"0x6000",immutableReferences:{}};
 const D={compiler:"fixture",abi:parseAbi(["constructor(address token,address admin,address worker)"]),bytecode:"0x6001",deployedBytecode:"0x60"+"00".repeat(32),immutableReferences:{"1":[{start:1,length:32}]}};
 const artifacts={GottchiTestToken:T,GottchiDistributor:D};
 const inputs=[encodeDeployData({abi:T.abi,bytecode:T.bytecode,args:[p.supply]}),encodeDeployData({abi:D.abi,bytecode:D.bytecode,args:[p.token,p.admin,p.operator]}),encodeFunctionData({abi:T.abi,functionName:"transfer",args:[p.distributor,p.supply]})];
 const txs=inputs.map((input,i)=>({hash:h(i+1),from:p.deployer,to:i===2?p.token:null,input,nonce:i,value:0n,blockNumber:BigInt(10+i),blockHash:h(10+i)}));
 const receipts=txs.map((tx,i)=>({transactionHash:tx.hash,from:tx.from,to:tx.to,blockHash:tx.blockHash,blockNumber:tx.blockNumber,status:"success",transactionIndex:0,contractAddress:[p.token,p.distributor,null][i],logs:i===2?[{address:p.token,topics:encodeEventTopics({abi:T.abi,eventName:"Transfer",args:{from:p.deployer,to:p.distributor}}),data:encodeAbiParameters([{type:"uint256"}],[p.supply])}]:[]}));
 const vals={owner:p.admin,operator:p.operator,token:p.token,paused:true,totalSupply:p.supply,balanceOf:p.supply,decimals:18,name:"Gottchi Test Token",symbol:"tGOTTCHI"};
 const pub={getChainId:async()=>p.id,getBlockNumber:async()=>20n,getBlock:async({blockNumber})=>({hash:h(Number(blockNumber))}),getTransaction:async({hash})=>txs.find(t=>t.hash===hash),getTransactionReceipt:async({hash})=>receipts.find(r=>r.transactionHash===hash),getCode:async({address})=>address===p.token?T.deployedBytecode:"0x60"+p.token.slice(2).toLowerCase().padStart(64,"0"),readContract:async({functionName})=>vals[functionName]};
 assert.equal((await verifyRecord(pub,parsed,artifacts)).verified,true);
 await assert.rejects(verifyRecord({...pub,getTransaction:async({hash})=>({...txs.find(t=>t.hash===hash),input:"0x"})},parsed,artifacts),/TRANSACTION_EVIDENCE_MISMATCH/);
 await assert.rejects(verifyRecord({...pub,getTransactionReceipt:async({hash})=>({...receipts.find(r=>r.transactionHash===hash),logs:[]})},parsed,artifacts),/TREASURY_TRANSFER_EVENT_MISSING/);
});
