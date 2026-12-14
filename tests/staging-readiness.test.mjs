import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {assess} from "../scripts/staging-audit.mjs";
const env={GOTTCHI_STAGE:"staging",GOTTCHI_MODE:"disabled"};
const row={campaign_paused:true,payouts_enabled:false,sponsors_enabled:false,pilot_approved:false,pilot_start:null,security_reviewed:false,staging_verified:false,release_approved:false,pilot_open:false,elevated_role:false,owns_users:false,can_create_schema_objects:false,can_modify_approval:false,writable_tables:"0",users:"0",payout_rows:"0",visible_tables:"12"};
test("staging audit requires locked controls and nonprivileged role",()=>{
 assert.deepEqual(assess(row,env),[]);
 for(const key of Object.keys(row).filter(k=>row[k]===false)){assert.ok(assess({...row,[key]:true},env).length,key);}
 assert.ok(assess({...row,writable_tables:"1"},env).includes("WRITABLE_TABLES_NOT_ZERO"));
 assert.ok(assess({...row,can_modify_approval:undefined},env).length);
 assert.ok(assess(null,env).includes("CONTROL_ROWS_MISSING"));
 assert.ok(assess(row,{...env,TELEGRAM_WEBHOOK_ENABLED:"true"}).length);
 assert.ok(assess(row,{...env,BASE_OPERATOR_KEY:"fixture"}).includes("UNNEEDED_SECRET_PRESENT"));
 assert.ok(assess(row,{...env,TELEGRAM_WEBHOOK_SECRET:"fixture"}).includes("UNNEEDED_SECRET_PRESENT"));
 assert.ok(assess(row,{...env,BASE_ADMIN_KEY:"fixture"}).includes("UNNEEDED_SECRET_PRESENT"));
 assert.ok(assess(row,{...env,CONFIRM_TESTNET_DEPLOY:"base"}).includes("UNEXPECTED_ACTIVATION_CONFIRMATION"));
 assert.ok(assess(row,{...env,CONFIRM_WEBHOOK_REGISTRATION:"testnet"}).includes("UNEXPECTED_ACTIVATION_CONFIRMATION"));
});
test("homepage uses real health response and never claims success on errors",async()=>{
 const html=readFileSync(new URL("../status.html",import.meta.url),"utf8");
 const script=html.match(/<script>([\s\S]+?)<\/script>/)?.[1];
 assert.ok(script);assert.match(html,/data:image\/webp;base64,/);
 for(const variant of ["ok","unavailable","unexpected","network_error"]){
  const nodes={};const get=id=>nodes[id]??(nodes[id]={dataset:{},textContent:"",disabled:false,addEventListener(){}});
  const fetch=async(url,options)=>{
   assert.equal(url,"/api/health");assert.equal(options.credentials,"omit");assert.equal(options.cache,"no-store");
   if(variant==="network_error")throw Error("offline");
   return {ok:variant==="ok",status:variant==="ok"?200:variant==="unavailable"?503:500,json:async()=>variant==="ok"?{status:"ok",database:"ok",release:"1.0.0-rc.1"}:variant==="unavailable"?{status:"unavailable"}:{status:"error"}};
  };
  await runInNewContext(script,{document:{getElementById:get},fetch,AbortSignal:{timeout:()=>null}});
  assert.equal(get("overall-text").textContent,({ok:"Backend operational",unavailable:"Database health check failed",unexpected:"Backend health unverified",network_error:"Unable to verify backend"})[variant]);
  assert.equal(get("refresh").disabled,false);
 }
});
