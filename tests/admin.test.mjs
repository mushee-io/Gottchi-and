import {test} from "node:test";import assert from "node:assert/strict";import {isAdmin,parseCampaign,parseTask,parseUserId} from "../src/admin-rules.mjs";
test("admin exact allowlist",()=>{assert.equal(isAdmin(123,"123,456"),true);assert.equal(isAdmin(12,"123,456"),false);assert.equal(isAdmin(123,""),false);assert.equal(isAdmin(123,"0123"),false);});
test("campaign limits",()=>{assert.deepEqual(parseCampaign("100 50 1000 150000"),{amount:100,referral:50,maxClaims:1000,budget:150000});for(const x of ["100 51 1000 150000","0 50 1000 150000","100 50 1000 99","100 50 -1 150000","1e2 50 1000 150000"])assert.equal(parseCampaign(x),null);});
test("task safety",()=>{assert.equal(parseTask("1 @community https://t.me/community Community")?.slot,1);assert.equal(parseTask("11 @community https://t.me/community Community"),null);assert.equal(parseTask("1 @community https://evil.example Community"),null);});
test("user ID safety",()=>{assert.equal(parseUserId("123"),123);assert.equal(parseUserId("-123"),null);assert.equal(parseUserId("9007199254740992"),null);});

test("oversized numeric chat IDs rejected",()=>assert.equal(parseTask("1 -10099999999999999 https://t.me/community Community"),null));
