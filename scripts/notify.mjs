import {payoutAllowed} from "../src/release-rules.mjs";
import {neon} from "@neondatabase/serverless";
import {noticeText} from "../src/presentation.mjs";
if(!payoutAllowed(process.env)||process.env.NOTIFICATIONS_ENABLED!=="true")throw Error("Notifications disabled");
const token=process.env.BOT_TOKEN;if(!token||!process.env.DATABASE_URL)throw Error("Missing notification configuration");
const sql=neon(process.env.DATABASE_URL);
for(let i=0;i<20;i++){
 const [n]=await sql`SELECT * FROM gottchi_take_notice()`;if(!n)break;
 let delivered=false;
 try{
  const [p]=await sql`SELECT chain,amount,referral_amount,status,tx_hash FROM testnet_payouts WHERE payout_id=${n.payout_id}::uuid`;
  if(n.kind==="claim_review"&&p.status==="confirmed"){delivered=true;}else{
   const r=await fetch("https://api.telegram.org/bot"+token+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:String(n.recipient),text:noticeText(n.kind,p),link_preview_options:{is_disabled:true}}),signal:AbortSignal.timeout(10000)});
   const result=await r.json();delivered=r.ok&&result.ok===true;
  }
 }catch{}
 await sql`UPDATE payout_notifications SET status=${delivered?"sent":"review"},updated_at=now() WHERE payout_id=${n.payout_id}::uuid AND recipient=${n.recipient}::bigint AND kind=${n.kind} AND status='sending'`;
 console.log(delivered?"Notice processed":"Notice requires manual review; no blind retry");
}
