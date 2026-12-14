import {test} from "node:test";
import assert from "node:assert/strict";
import {fundingPlan} from "../scripts/testnet-funding-plan.mjs";
const a=n=>"0x"+n.toString(16).padStart(40,"0");
const cfg={mode:"planning_only",approved:false,networks:Object.fromEntries([["base",84532,"1239978"],["optimism",11155420,"1239998"],["ink",763373,"1240018"]].map(([n,chainId,gas],i)=>[n,{chainId,deployer:a(i*3+1),admin:a(i*3+2),operator:a(i*3+3),deploymentGasUnits:gas,maxFeePerGasWei:"100000000",l1DataFeesWei:"1000",operatorFeesWei:"1000",contingencyBps:"2000",adminReserveWei:"0",workerReserveWei:"0",deployerBalanceWei:"0",adminBalanceWei:null,operatorBalanceWei:null}]))};
test("funding calculator includes all explicit fee components and rounds reserve up",()=>{
 const result=fundingPlan(cfg),b=result.networks[0],wallet=b.walletFunding[0];
 assert.equal(b.executionFeeWei,"123997800000000");
 assert.equal(wallet.targetWei,"148797360002400");
 assert.equal(wallet.shortfallWei,wallet.targetWei);
 assert.equal(b.walletFunding[1].shortfallWei,null);
 assert.equal(result.approved,false);
});
test("funding plan rejects unsafe wallet reuse, missing inputs, approval and extra fields",()=>{
 const change=x=>({...cfg,networks:{...cfg.networks,base:{...cfg.networks.base,...x}}});
 for(const [x,err] of [[{deployer:cfg.networks.ink.admin},/NINE_DISTINCT/],[{deployer:a(0)},/INVALID_PUBLIC_ADDRESS/],[{chainId:1},/INVALID_NETWORK_CONFIG/],[{deploymentGasUnits:"1"},/OUT_OF_RANGE/],[{l1DataFeesWei:null},/INVALID_INTEGER/],[{privateKey:"fixture"},/INVALID_NETWORK_CONFIG/]])assert.throws(()=>fundingPlan(change(x)),err);
 assert.throws(()=>fundingPlan({...cfg,approved:true}),/PLANNING_ONLY/);
});
