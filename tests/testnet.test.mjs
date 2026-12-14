import {test} from "node:test";import assert from "node:assert/strict";
import {testnetId,payoutKey,challengeMessage,allocation} from "../src/testnet-rules.mjs";
test("only selected testnets",()=>{assert.equal(testnetId("base"),84532);assert.equal(testnetId("optimism"),11155420);assert.equal(testnetId("ink"),763373);assert.equal(testnetId("verychain"),null);assert.equal(testnetId("ethereum"),null);assert.equal(testnetId("toString"),null);});
test("payout id",()=>{assert.equal(payoutKey("12345678-1234-1234-1234-123456789abc").length,66);assert.throws(()=>payoutKey("bad"));});
test("allocation",()=>{const a=allocation(100,50);assert.equal(a.user,100n*10n**18n);assert.equal(a.referrer,25n*10n**18n);assert.equal(a.burn,a.referrer);assert.throws(()=>allocation(100,51));});
test("challenge binding",()=>{const a=challengeMessage("bot",1,"0xabc","nonce","expiry");assert.ok(a.includes("Telegram ID: 1"));assert.notEqual(a,challengeMessage("bot",2,"0xabc","nonce","expiry"));});
