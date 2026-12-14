export const releaseVersion="1.0.0-rc.1";
export const stages=Object.freeze(["staging","pilot"]);
export function stageAllowed(env){return stages.includes(env.GOTTCHI_STAGE);}
export function payoutAllowed(env){return env.GOTTCHI_STAGE==="pilot"&&env.GOTTCHI_MODE==="testnet";}
export function safeEndpoint(value,path){try{const u=new URL(value);return u.protocol==="https:"&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname===path?u.href:null;}catch{return null;}}
export function configIssues(env,role){
 const issues=[];const add=(code)=>issues.push(code);
 if(!stageAllowed(env))add("STAGE_REQUIRED");
 if(!["disabled","testnet"].includes(env.GOTTCHI_MODE))add("MODE_INVALID");
 if(env.GOTTCHI_STAGE==="staging"&&env.GOTTCHI_MODE!=="disabled")add("STAGING_PAYOUT_MODE");
 for(const k of ["TELEGRAM_WEBHOOK_ENABLED","TESTNET_WORKER_ENABLED","TESTNET_SUPERVISOR_ENABLED","NOTIFICATIONS_ENABLED","SPONSORSHIPS_ENABLED","PILOT_MONITOR_ENABLED"])if(env[k]!==undefined&&!["true","false"].includes(env[k]))add("INVALID_"+k);
 if(env.SPONSORSHIPS_ENABLED==="true")add("SPONSORSHIPS_MUST_BE_OFF");
 if(env.GOTTCHI_STAGE==="staging"&&["TESTNET_WORKER_ENABLED","TESTNET_SUPERVISOR_ENABLED","NOTIFICATIONS_ENABLED"].some(k=>env[k]==="true"))add("STAGING_SIDE_EFFECTS");
 try{const u=new URL(env.DATABASE_URL);if(!["postgres:","postgresql:"].includes(u.protocol)||!u.hostname||!u.username||!u.password||!u.pathname.slice(1)||!["require","verify-full"].includes(u.searchParams.get("sslmode")))add("DATABASE_URL_INVALID");}catch{add("DATABASE_URL_INVALID");}
 if(role==="bot"){
 if(Object.keys(env).some(k=>/(?:OPERATOR|DEPLOYER)_KEY$/.test(k)&&env[k]))add("SIGNING_KEY_IN_BOT");
 if(["TESTNET_WORKER_ENABLED","TESTNET_SUPERVISOR_ENABLED","PILOT_MONITOR_ENABLED","NOTIFICATIONS_ENABLED"].some(k=>env[k]==="true"))add("WORKER_FLAG_IN_BOT");
 if(env.TELEGRAM_WEBHOOK_ENABLED==="true"){
 if(!/^[1-9][0-9]{0,15}:[A-Za-z0-9_-]{20,}$/.test(env.BOT_TOKEN??""))add("BOT_TOKEN_INVALID");
 if(!/^[A-Za-z0-9_-]{32,256}$/.test(env.TELEGRAM_WEBHOOK_SECRET??""))add("WEBHOOK_SECRET_INVALID");
 if(!/^[1-9][0-9]{0,15}(?:\s*,\s*[1-9][0-9]{0,15})*$/.test(env.ADMIN_TELEGRAM_IDS??"")||(env.ADMIN_TELEGRAM_IDS??"").split(",").some(s=>!Number.isSafeInteger(Number(s))))add("ADMIN_IDS_INVALID");
 if(!safeEndpoint(env.WALLET_SIGNER_URL,"/api/wallet"))add("SIGNER_URL_INVALID");
 }
 }else if(role==="worker"){
 if(!payoutAllowed(env))add("WORKER_NOT_PILOT");
 if(env.BOT_TOKEN||env.TELEGRAM_WEBHOOK_SECRET||Object.keys(env).some(k=>/DEPLOYER_KEY$/.test(k)&&env[k]))add("FOREIGN_SECRET_IN_WORKER");
 if(env.TESTNET_SUPERVISOR_ENABLED!=="true"&&env.TESTNET_WORKER_ENABLED!=="true")add("WORKER_DISABLED");
 }else if(role==="monitor"){
 if(env.BOT_TOKEN||Object.keys(env).some(k=>/(?:OPERATOR|DEPLOYER)_KEY$/.test(k)&&env[k]))add("SIGNING_SECRET_IN_MONITOR");
 if(env.PILOT_MONITOR_ENABLED!=="true")add("MONITOR_DISABLED");
 }else if(role==="notifier"){
 if(!payoutAllowed(env)||env.NOTIFICATIONS_ENABLED!=="true")add("NOTIFIER_DISABLED");
 if(!/^[1-9][0-9]{0,15}:[A-Za-z0-9_-]{20,}$/.test(env.BOT_TOKEN??""))add("BOT_TOKEN_INVALID");
 if(Object.keys(env).some(k=>/(?:OPERATOR|DEPLOYER)_KEY$/.test(k)&&env[k]))add("SIGNING_KEY_IN_NOTIFIER");
 }else add("UNKNOWN_ROLE");
 return issues;
}
