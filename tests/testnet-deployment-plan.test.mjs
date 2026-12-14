import {test} from "node:test";
import assert from "node:assert/strict";
import {parsePlan,expectedRuntime,inspect} from "../scripts/testnet-deployment-plan.mjs";
const a=n=>"0x"+n.toString(16).padStart(40,"0");
const cfg={chainId:84532,paused:true,deployer:a(1),admin:a(2),operator:a(3),supply:"150000",token:a(4),distributor:a(5)};
test("deployment planning requires explicit supply, supported chain, separate roles and pause",()=>{
 assert.equal(parsePlan("base",cfg,"plan").id,84532);
 assert.equal(parsePlan("optimism",{...cfg,chainId:11155420},"plan").id,11155420);
 assert.equal(parsePlan("ink",{...cfg,chainId:763373},"plan").id,763373);
 for(const [name,c] of [["verychain",cfg],["base",{...cfg,chainId:1}],["base",{...cfg,paused:false}],["base",{...cfg,supply:null}],["base",{...cfg,admin:cfg.operator}],["base",{...cfg,deployer:a(0)}]])assert.throws(()=>parsePlan(name,c,"plan"));
 assert.throws(()=>parsePlan("base",{...cfg,token:cfg.admin},"verify"));
});
test("immutable token reference reconstructed without ignoring any runtime bytes",()=>{
 const art={deployedBytecode:"0x60"+"00".repeat(32)+"ff",immutableReferences:{"10":[{start:1,length:32}]}};
 assert.equal(expectedRuntime(art,a(4)),"0x60"+a(4).slice(2).padStart(64,"0")+"ff");
 assert.throws(()=>expectedRuntime(art));
 assert.throws(()=>expectedRuntime({...art,immutableReferences:{"10":[{start:2,length:32}]}},a(4)));
});
test("verification rejects wrong chain, changed code and unpaused state",async()=>{
 const p=parsePlan("base",cfg,"verify");
 const T={deployedBytecode:"0x6000",immutableReferences:{},abi:[],compiler:"fixture"};
 const D={deployedBytecode:"0x60"+"00".repeat(32),immutableReferences:{"1":[{start:1,length:32}]},abi:[]};
 const artifacts={GottchiTestToken:T,GottchiDistributor:D};
 const values={owner:p.admin,operator:p.operator,token:p.token,paused:true,totalSupply:p.supply,balanceOf:p.supply,decimals:18,name:"Gottchi Test Token",symbol:"tGOTTCHI"};
 const pub={getChainId:async()=>p.id,getBlockNumber:async()=>1n,getCode:async({address})=>address===p.token?expectedRuntime(T):expectedRuntime(D,p.token),readContract:async({functionName})=>values[functionName]};
 assert.equal((await inspect(pub,p,artifacts,"verify")).verified,true);
 await assert.rejects(inspect({...pub,getChainId:async()=>1},p,artifacts,"verify"),/RPC_CHAIN_MISMATCH/);
 await assert.rejects(inspect({...pub,getCode:async()=>"0x"},p,artifacts,"verify"),/TOKEN_RUNTIME_MISMATCH/);
 await assert.rejects(inspect({...pub,readContract:async({functionName})=>functionName==="paused"?false:values[functionName]},p,artifacts,"verify"),/DISTRIBUTOR_NOT_PAUSED/);
});
