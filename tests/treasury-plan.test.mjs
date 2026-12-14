import {test} from "node:test";import assert from "node:assert/strict";import {treasuryPlan} from "../scripts/treasury-plan.mjs";
const cfg={mode:"planning_only",approved:false,claimAmount:"100",referralAmount:"50",maxClaims:"1000",globalBudget:"150000",networks:{base:{maxClaims:"334",treasury:"50100"},optimism:{maxClaims:"333",treasury:"49950"},ink:{maxClaims:"333",treasury:"49950"}}};
test("global budget counts claim, referral and burn exactly once",()=>{const p=treasuryPlan(cfg);assert.equal(p.worstCaseTokens,"150000");assert.equal(p.totalClaims,"1000");assert.equal(p.networks[0].referrerTokens,"8350");assert.equal(p.networks[0].burnTokens,"8350");assert.equal(p.approved,false);});
test("treasury rejects over-allocation, shortfalls, extra networks and approval",()=>{
 assert.throws(()=>treasuryPlan({...cfg,approved:true}),/PLANNING_ONLY_REQUIRED/);
 assert.throws(()=>treasuryPlan({...cfg,referralAmount:"51"}),/REFERRAL_MUST_SPLIT_EQUALLY/);
 assert.throws(()=>treasuryPlan({...cfg,networks:{...cfg.networks,base:{maxClaims:"334",treasury:"50099"}}}),/NETWORK_TREASURY_SHORTFALL/);
 assert.throws(()=>treasuryPlan({...cfg,networks:{...cfg.networks,base:{maxClaims:"335",treasury:"50250"}}}),/GLOBAL_CLAIM_CAP_EXCEEDED/);
 assert.throws(()=>treasuryPlan({...cfg,networks:{...cfg.networks,base:{maxClaims:"334",treasury:"50101"}}}),/GLOBAL_BUDGET_EXCEEDED/);
 assert.throws(()=>treasuryPlan({...cfg,networks:{...cfg.networks,verychain:{maxClaims:"0",treasury:"0"}}}),/THREE_TESTNETS_REQUIRED/);
});
