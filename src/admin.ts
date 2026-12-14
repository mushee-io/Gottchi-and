import { InlineKeyboard,type Bot,type Context } from "grammy";
import * as db from "./database.js";
import {isAdmin,parseCampaign,parseTask,parseUserId} from "./admin-rules.mjs";
export function installAdmin(bot:Bot){
 const allowed=(ctx:Context)=>ctx.chat?.type==="private"&&!!ctx.from&&isAdmin(ctx.from.id,process.env.ADMIN_TELEGRAM_IDS);
 const actor=(ctx:Context)=>ctx.from!.id;
 async function guard(ctx:Context,fn:()=>Promise<void>){if(!allowed(ctx)){await ctx.reply("Not authorised.");return;}await fn();}
 async function panel(ctx:Context){
 const [c,s,n]=await Promise.all([db.campaign(),db.stats(),db.networkStats()]);
 await ctx.reply("GOTTCHI / ADMIN — TESTNET\n\nCampaign: "+(c.paused?"PAUSED":"OPEN")+"\nUsers: "+s.users+" | Blocked: "+s.blocked+"\nTestnet switch: "+(s.testnet_enabled?"ON":"OFF")+"\nReserved claims: "+(Number(s.claims)+Number(s.testnet_claims))+"/"+c.max_claims+"\nReserved budget: "+(BigInt(String(s.used))+BigInt(String(s.reserved))).toString()+"/"+c.budget+"\nConfirmed: "+s.confirmed+" | Pending: "+s.pending+" | Review: "+s.review_count+"\nConfirmed burns: "+s.confirmed_burns+"\nNetwork breakdown: "+(n.map(x=>x.chain+"/"+x.status+": "+x.total).join(", ")||"None")+"\nOpen fraud flags: "+s.flags+"\nClaim: "+c.amount+" | Referral allocation: "+c.referral_amount+"\nRequired tasks: "+c.tasks.map(t=>t.slot+". "+t.name).join(", ")+"\n\n/campaign amount referral max_claims budget\n/settask slot chat_id t.me_url title\n/removetask slot\n/block user_id | /unblock user_id\n/review user_id\nChanges pause claims automatically.",{reply_markup:new InlineKeyboard().text("Refresh","admin:refresh").text("Pause","admin:pause").row().text("Review flags","admin:flags").text("Resume…","admin:confirm").row().text("Sponsors & revenue","sponsor:admin").row().text("Payout recovery","admin:recovery").row().text("Testnet operations","pilot:admin")});
 }
 async function showFlags(ctx:Context){const f=await db.flags();await ctx.reply(f.length?f.map(x=>x.telegram_id+" | "+x.reason+" | "+x.hits+" hits").join("\n")+"\n\nFlags are signals, not proof. Use /review or /block followed by the user ID.":"No open flags.");}
 bot.command("admin",ctx=>guard(ctx,()=>panel(ctx)));
 bot.command("campaign",ctx=>guard(ctx,async()=>{const p=parseCampaign(ctx.match);if(!p){await ctx.reply("Usage: /campaign 100 50 1000 150000 (demo amounts; referral must be even)");return;}await db.updateCampaign(actor(ctx),p);await ctx.reply("Campaign updated and paused.");}));
 bot.command("settask",ctx=>guard(ctx,async()=>{const t=parseTask(ctx.match);if(!t){await ctx.reply("Usage: /settask 1 @channel https://t.me/channel Community");return;}await db.updateTask(actor(ctx),t.slot,t);await ctx.reply("Required task saved. Campaign paused.");}));
 bot.command("removetask",ctx=>guard(ctx,async()=>{const slot=Number(ctx.match);if(!/^(?:[1-9]|10)$/.test(ctx.match.trim())){await ctx.reply("Usage: /removetask 1");return;}await db.updateTask(actor(ctx),slot,null);await ctx.reply("Task removed. Campaign paused.");}));
 for(const cmd of ["block","unblock"]){bot.command(cmd,ctx=>guard(ctx,async()=>{const id=parseUserId(ctx.match);if(!id||isAdmin(id,process.env.ADMIN_TELEGRAM_IDS)){await ctx.reply("Invalid or protected user ID.");return;}await ctx.reply(await db.moderate(actor(ctx),id,cmd==="block")?"User status updated. Existing testnet claims are not reversed.":"User not found.");}));}
 bot.command("requeueunsigned",ctx=>guard(ctx,async()=>{const job=ctx.match.trim();if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(job)){await ctx.reply("Usage: /requeueunsigned payout_uuid");return;}await ctx.reply(await db.requeueUnsigned(actor(ctx),job)?"Unsigned job requeued. Campaign remains paused.":"Not eligible: pause campaign first; only V0.8 unsigned jobs older than five minutes can be requeued.");}));
 bot.command("review",ctx=>guard(ctx,async()=>{const id=parseUserId(ctx.match);if(!id){await ctx.reply("Usage: /review user_id");return;}await ctx.reply("Flags reviewed: "+await db.review(actor(ctx),id));}));
 bot.callbackQuery(/^admin:(refresh|pause|flags|recovery|confirm|resume:(?:[1-9]\d{0,9}))$/,async ctx=>{
 if(!allowed(ctx)){await ctx.answerCallbackQuery({text:"Not authorised.",show_alert:true});return;}
 await ctx.answerCallbackQuery();
 switch(ctx.match[1]){
 case "refresh":await panel(ctx);break;
 case "flags":await showFlags(ctx);break;
 case "recovery":{const rows=await db.recoveryJobs();await ctx.reply(rows.map(r=>r.payout_id+" · "+r.chain+" · "+r.status+"\n"+(r.tx_hash??"No recorded hash")).join("\n\n")||"No pending recovery jobs.");break;}
 case "pause":await db.pause(actor(ctx),true);await ctx.reply("All new testnet claims paused.");break;
 case "confirm":{const c=await db.campaign();await ctx.reply("Resume testnet claims? Verify task membership configuration and limits first.",{reply_markup:new InlineKeyboard().text("Confirm resume","admin:resume:"+c.revision).text("Cancel","admin:refresh")});break;}
 default:if(ctx.match[1].startsWith("resume:")){await ctx.reply(await db.pause(actor(ctx),false,Number(ctx.match[1].slice(7)))?"Campaign resumed. Testnet switch must also be enabled.":"Confirmation expired or no tasks configured. Open /admin again.");}break;
 }
 });
}
