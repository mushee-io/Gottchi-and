import {payoutAllowed} from "../src/release-rules.mjs";
import {spawnSync} from "node:child_process";
import {setTimeout as delay} from "node:timers/promises";
const names=["base","optimism","ink"];
if(!payoutAllowed(process.env)||process.env.TESTNET_SUPERVISOR_ENABLED!=="true")throw Error("Supervisor disabled");
let stop=false;process.on("SIGINT",()=>{stop=true;});process.on("SIGTERM",()=>{stop=true;});
do{
 for(const chain of names){
  if(stop)break;
  const prefix=chain.toUpperCase()+"_";
  const cfg=Object.fromEntries(["RPC_URL","TOKEN","DISTRIBUTOR","OPERATOR_KEY"].map(k=>["TESTNET_"+k,process.env[prefix+k]??""]));
  if(Object.values(cfg).some(v=>!v)){console.log(chain+": not configured");continue;}
  const env={PATH:process.env.PATH,HOME:process.env.HOME,DATABASE_URL:process.env.DATABASE_URL,GOTTCHI_STAGE:"pilot",GOTTCHI_MODE:"testnet",TESTNET_WORKER_ENABLED:"true",...cfg};
  const r=spawnSync(process.execPath,["scripts/testnet-worker.mjs",chain],{env,stdio:"inherit",timeout:120000});
  if(r.status!==0)console.log(chain+": worker stopped or timed out; inspect queue before recovery");
 }
 if(process.argv.includes("--loop")&&!stop)await delay(15000);
}while(process.argv.includes("--loop")&&!stop);
