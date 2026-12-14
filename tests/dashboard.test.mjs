import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {Script} from "node:vm";
const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
test("dashboard remains closed and contains all user journeys",()=>{
 for(const id of ["claim","wallet","tasks","invite","history"])assert.ok(html.includes('id="'+id+'"'));
 assert.match(html,/<button[^>]+disabled>Claim unavailable/);
 assert.match(html,/\/api\/campaign-preview/);
 assert.match(html,/\/api\/wallet/);
 assert.match(html,/\/status.html/);
 assert.doesNotMatch(html,/eth_sendTransaction|eth_signTransaction|wallet_addEthereumChain/);
 assert.doesNotThrow(()=>new Script(html.match(/<script>([\s\S]+?)<\/script>/)[1]));
});
