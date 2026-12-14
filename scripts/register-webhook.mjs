import {stageAllowed} from "../src/release-rules.mjs";
if(!stageAllowed(process.env)||process.env.CONFIRM_WEBHOOK_REGISTRATION!=="testnet")throw Error("Explicit testnet webhook registration confirmation required");
const {BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, WEBHOOK_URL} = process.env;
if (!BOT_TOKEN || !/^[A-Za-z0-9_-]{32,256}$/.test(TELEGRAM_WEBHOOK_SECRET ?? "")) throw new Error("Bot token and strong webhook secret required");
const url = new URL(WEBHOOK_URL ?? "");
if (url.protocol !== "https:" || url.pathname !== "/api/telegram" || url.search || url.hash || url.username || url.password) throw new Error("Invalid webhook URL");
try {
 const response = await fetch("https://api.telegram.org/bot" + BOT_TOKEN + "/setWebhook", {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({url:url.href,secret_token:TELEGRAM_WEBHOOK_SECRET,allowed_updates:["message","callback_query"]}),signal:AbortSignal.timeout(10000)});
 const result=await response.json();if(!response.ok||!result.ok)throw Error("Rejected");console.log("Webhook registered.");
}catch{console.error("Webhook registration failed. Check credentials and endpoint.");process.exitCode=1;}
