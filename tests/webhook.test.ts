import { test } from "node:test";
import assert from "node:assert/strict";
import { validWebhookSecret } from "../src/security/webhook.js";
const secret = "a".repeat(64);
test("accepts matching secret",()=>assert.equal(validWebhookSecret(secret,secret),true));
test("rejects missing, wrong, weak and mismatched length secrets",()=>{
  for(const value of [null,"","b".repeat(64),"a"]) assert.equal(validWebhookSecret(value,secret),false);
  assert.equal(validWebhookSecret("weak","weak"),false);
});
