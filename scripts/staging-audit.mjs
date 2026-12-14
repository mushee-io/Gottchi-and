import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {neon} from "@neondatabase/serverless";
export function assess(row,env){
 const issues=[];
 if(env.GOTTCHI_STAGE!=="staging"||env.GOTTCHI_MODE!=="disabled")issues.push("STAGING_MODE_REQUIRED");
 for(const flag of ["TELEGRAM_WEBHOOK_ENABLED","TESTNET_WORKER_ENABLED","TESTNET_SUPERVISOR_ENABLED","NOTIFICATIONS_ENABLED","SPONSORSHIPS_ENABLED","PILOT_MONITOR_ENABLED"]){
  if(env[flag]!==undefined&&env[flag]!=="false")issues.push("UNSAFE_"+flag);
 }
 if(Object.entries(env).some(([k,v])=>v&&(["BOT_TOKEN","TELEGRAM_WEBHOOK_SECRET"].includes(k)||/(?:OPERATOR|DEPLOYER|ADMIN|PRIVATE)_KEY$/.test(k))))issues.push("UNNEEDED_SECRET_PRESENT");
 if(env.CONFIRM_TESTNET_DEPLOY||env.CONFIRM_WEBHOOK_REGISTRATION)issues.push("UNEXPECTED_ACTIVATION_CONFIRMATION");
 if(!row)return [...issues,"CONTROL_ROWS_MISSING"];
 if(row.campaign_paused!==true)issues.push("CAMPAIGN_NOT_PAUSED");
 for(const k of ["payouts_enabled","sponsors_enabled","pilot_approved","security_reviewed","staging_verified","release_approved","pilot_open","elevated_role","owns_users","can_create_schema_objects","can_modify_approval"]){
  if(row[k]!==false)issues.push(k.toUpperCase()+"_NOT_FALSE");
 }
 if(row.pilot_start!==null)issues.push("PILOT_SCHEDULE_PRESENT");
 for(const k of ["writable_tables","users","payout_rows"]){if(row[k]!==0&&row[k]!=="0")issues.push(k.toUpperCase()+"_NOT_ZERO");}
 if(Number(row.visible_tables)<1||!Number.isFinite(Number(row.visible_tables)))issues.push("SCHEMA_NOT_VISIBLE");
 return issues;
}
async function main(){
 let issues=[];
 try{
  const url=new URL(process.env.DATABASE_URL??"");
  if(!["postgres:","postgresql:"].includes(url.protocol)||!url.username||!url.password||!["require","verify-full"].includes(url.searchParams.get("sslmode")))throw Error("Invalid configuration");
  const sql=neon(process.env.DATABASE_URL);
  const query=readFileSync(new URL("../db/check-staging-security.sql",import.meta.url),"utf8");
  const rows=await sql.query(query,[]);
  issues=assess(rows.length===1?rows[0]:null,process.env);
 }catch{issues=["DATABASE_AUDIT_UNAVAILABLE"];}
 console.log(JSON.stringify({mode:"read_only_staging_audit",passed:issues.length===0,issues},null,2));
 if(issues.length)process.exitCode=1;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await main();
