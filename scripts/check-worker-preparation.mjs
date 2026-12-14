// Phase II: validate a disabled, isolated worker environment without opening a DB or RPC connection.
import {pathToFileURL} from "node:url";
import {testnetId} from "../src/testnet-rules.mjs";
import {getAddress,zeroAddress} from "viem";
export function workerPreparationIssues(network,env){
 const issues=[];
 if(!testnetId(network))issues.push("UNSUPPORTED_NETWORK");
 if(env.GOTTCHI_STAGE!=="staging"||env.GOTTCHI_MODE!=="disabled")issues.push("STAGING_DISABLED_REQUIRED");
 for(const flag of ["TESTNET_WORKER_ENABLED","TESTNET_SUPERVISOR_ENABLED","TELEGRAM_WEBHOOK_ENABLED","NOTIFICATIONS_ENABLED","SPONSORSHIPS_ENABLED","PILOT_MONITOR_ENABLED"]){
  if(env[flag]!=="false")issues.push("DISABLED_FLAG_REQUIRED_"+flag);
 }
 for(const key of Object.keys(env)){
  if(!env[key])continue;
  if(/^(BOT_TOKEN|TELEGRAM_WEBHOOK_SECRET|ADMIN_TELEGRAM_IDS|DATABASE_URL|TESTNET_RPC_URL|TESTNET_TOKEN|TESTNET_DISTRIBUTOR|CONFIRM_TESTNET_DEPLOY|CONFIRM_WEBHOOK_REGISTRATION)$/.test(key)||/(?:PRIVATE_KEY|OPERATOR_KEY|DEPLOYER_KEY|MNEMONIC|SEED_PHRASE)$/.test(key))issues.push("FORBIDDEN_CREDENTIAL_OR_RUNTIME_CONFIG_"+key);
  if(/^(BASE|OPTIMISM|INK)_/.test(key)&&!key.startsWith(network.toUpperCase()+"_"))issues.push("OTHER_NETWORK_CONFIG_"+key);
 }
 const prefix=network.toUpperCase()+"_";
 try{const u=new URL(env[prefix+"RPC_URL"]);if(u.protocol!=="https:"||u.username||u.password||u.hash)throw Error();}catch{issues.push("HTTPS_RPC_REQUIRED");}
 const values=[];
 for(const field of ["ADMIN_ADDRESS","OPERATOR_ADDRESS","DEPLOYER_ADDRESS"]){
  const raw=env[prefix+field];if(!raw)continue;
  try{const a=getAddress(raw);if(a===zeroAddress)throw Error();values.push(a);}catch{issues.push("INVALID_"+field);}
 }
 if(new Set(values).size!==values.length)issues.push("ROLE_ADDRESS_COLLISION");
 return [...new Set(issues)];
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const issues=workerPreparationIssues(process.argv[2]??"",process.env);
 console.log(JSON.stringify({mode:"offline_worker_preparation",passed:issues.length===0,issues},null,2));
 if(issues.length)process.exitCode=1;
}
