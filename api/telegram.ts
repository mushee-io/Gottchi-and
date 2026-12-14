import {webhookCallback} from "grammy";
import {createBot} from "../src/bot.js";
import {stageAllowed} from "../src/release-rules.mjs";
import {required} from "../src/config.js";
import {validWebhookSecret} from "../src/security/webhook.js";
import {readUpdate} from "../src/security/update.js";
import {beginUpdate,finishUpdate} from "../src/database.js";
let handle:((request:Request)=>Promise<Response>)|undefined;
export default {async fetch(request:Request):Promise<Response>{
 if(request.method!=="POST")return new Response("Method not allowed",{status:405,headers:{Allow:"POST"}});
 try{
 if(!stageAllowed(process.env)||process.env.TELEGRAM_WEBHOOK_ENABLED!=="true")return new Response("Disabled",{status:503});
 if(!validWebhookSecret(request.headers.get("x-telegram-bot-api-secret-token"),required("TELEGRAM_WEBHOOK_SECRET")))return new Response("Unauthorized",{status:401});
 if(request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")return new Response("Unsupported media type",{status:415});
 let update;try{update=await readUpdate(request);}catch(e){return new Response("Invalid update",{status:e instanceof RangeError?413:400});}
 const token=required("BOT_TOKEN"),botId=token.split(":")[0];if(!/^[1-9]\d{0,15}$/.test(botId))throw Error("Invalid bot configuration");
 const gate=await beginUpdate(botId,update.id);
 if(gate==="done")return new Response("OK");
 if(gate!=="new")return new Response("Update under review",{status:503});
 try{
 handle??=webhookCallback(createBot(token),"std/http",{timeoutMilliseconds:20000,onTimeout:"throw"});
 const response=await handle(new Request(request.url,{method:"POST",headers:{"Content-Type":"application/json"},body:update.text}));
 if(!response.ok)throw Error("Handler failed");
 await finishUpdate(botId,update.id,"done");return response;
 }catch{await finishUpdate(botId,update.id,"review");return new Response("Update under review",{status:503});}
 }catch{console.error("Gottchi webhook processing failed");return new Response("Temporary failure",{status:503});}
}};
