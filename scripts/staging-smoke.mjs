import {releaseVersion} from "../src/release-rules.mjs";
const origin=new URL(process.env.STAGING_URL??"");if(origin.protocol!=="https:"||origin.username||origin.password||origin.search||origin.hash||origin.pathname!=="/")throw Error("STAGING_URL must be an HTTPS origin");
const headers=process.env.STAGING_BYPASS_SECRET?{"x-vercel-protection-bypass":process.env.STAGING_BYPASS_SECRET}:{};
const request=(path,options={})=>fetch(new URL(path,origin),{...options,headers:{...headers,...options.headers},redirect:"error",signal:AbortSignal.timeout(12000)});
const checks={};
try{const r=await request("/api/health");const body=await r.json();checks.health=r.ok&&body.database==="ok"&&body.release===releaseVersion;}catch{checks.health=false;}
try{const r=await request("/api/wallet");checks.wallet=r.ok&&r.headers.get("content-security-policy")?.includes("frame-ancestors 'none'")&&(await r.text()).includes("personal_sign");}catch{checks.wallet=false;}
try{const r=await request("/api/telegram",{method:"POST",headers:{"content-type":"application/json"},body:'{"update_id":0}'});checks.unsignedWebhookRejected=[401,503].includes(r.status);}catch{checks.unsignedWebhookRejected=false;}
console.log(JSON.stringify({release:releaseVersion,checks},null,2));if(!Object.values(checks).every(Boolean))process.exitCode=1;
