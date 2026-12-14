import {test} from "node:test";
import assert from "node:assert/strict";
import {walletAddress,referralId,eligible,claimGate,rewardSplit} from "../src/domain.mjs";
test("wallet normalization and validation",()=>{assert.equal(walletAddress("0x"+"Ab".repeat(20)),"0x"+"ab".repeat(20));assert.equal(walletAddress("0x"+"0".repeat(40)),null);assert.equal(walletAddress("0xabc"),null);});
test("referrals",()=>{assert.equal(referralId("ref_123",456),"123");assert.equal(referralId("ref_123",123),null);assert.equal(referralId("ref_0001",456),null);});
test("membership",()=>{assert.equal(eligible("member"),true);assert.equal(eligible("restricted",true),true);assert.equal(eligible("restricted",false),false);assert.equal(eligible("left"),false);});
test("claim gate",()=>{assert.equal(claimGate("wallet",[],false),"tasks_required");assert.equal(claimGate(null,[true],false),"wallet_required");assert.equal(claimGate("wallet",[true,false],false),"tasks_required");assert.equal(claimGate("wallet",[true],true),"already_claimed");assert.equal(claimGate("wallet",[true,true],false),"ready");});
test("referral split",()=>{assert.deepEqual(rewardSplit(50),{referrer:25,burn:25});assert.throws(()=>rewardSplit(3));});
