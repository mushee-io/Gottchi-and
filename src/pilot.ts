import {type Bot,type Context} from "grammy";
import {isAdmin} from "./admin-rules.mjs";
import {parseIncident,pilotPhase,scopes,codes,severities} from "./pilot-rules.mjs";
import * as db from "./database.js";
export function installPilot(bot:Bot){
 const authorised=(ctx:Context)=>ctx.chat?.type==="private"&&!!ctx.from&&isAdmin(ctx.from.id,process.env.ADMIN_TELEGRAM_IDS);
 async function guard(ctx:Context,fn:()=>Promise<void>){if(!authorised(ctx)){await ctx.reply("Not authorised.");return;}await fn();}
 async function panel(ctx:Context){
 const p=await db.pilotOverview();const s=p.control;const phase=pilotPhase(s.starts_at,s.approved);
 const health=p.networks.map(x=>x.chain+" · "+(x.status??"not checked")+(x.stale_health?" (stale)":"")+" · queue "+x.queued+" / inflight "+x.inflight+" / review "+x.review+" / stale "+x.stale).join("\n");
 await ctx.reply("GOTTCHI / TESTNET OPERATIONS\nWindow: "+phase+"\nStart: "+(s.starts_at??"Not scheduled")+"\nApproved: "+(s.approved?"yes":"no")+"\nCampaign: "+(s.paused?"paused":"open")+" | distribution switch: "+(s.enabled?"on":"off")+"\nOpen incidents: "+s.incidents+"\n\n"+health+"\n\n/pilotdaily — 14-day metrics\n/incidents — open incidents\n/incident scope code severity\n/resolveincident id\nMonitoring is read-only; no launch command is exposed.");
 }
 bot.command("pilot",ctx=>guard(ctx,()=>panel(ctx)));
 bot.callbackQuery("pilot:admin",async ctx=>{await ctx.answerCallbackQuery();await guard(ctx,()=>panel(ctx));});
 bot.command("pilotdaily",ctx=>guard(ctx,async()=>{const rows=await db.pilotDaily();await ctx.reply(rows.length?"14-DAY TESTNET / elapsed or partial days\nDay | signups | referrals | proof | claims | confirmed | burned\n"+rows.map(r=>(Number(r.day)+1)+" | "+r.signups+" | "+r.referred_signups+" | "+r.first_proofs+" | "+r.claims+" | "+r.confirmations+" | "+r.burned_tokens).join("\n"):"No elapsed reporting days. Schedule and approve pilot separately.");}));
 bot.command("incidents",ctx=>guard(ctx,async()=>{const r=await db.pilotIncidents();await ctx.reply(r.map(x=>x.id+" · "+x.scope+" · "+x.code+" · "+x.severity+" · "+x.opened_at).join("\n").slice(0,3900)||"No open incidents.");}));
 bot.command("incident",ctx=>guard(ctx,async()=>{const p=parseIncident(ctx.match);if(!p){await ctx.reply("Usage: /incident scope code severity\nScopes: "+scopes.join(", ")+"\nCodes: "+codes.join(", ")+"\nSeverity: "+severities.join(", "));return;}await ctx.reply("Incident recorded: "+await db.openPilotIncident(ctx.from!.id,p)+". Pause claims separately if required.");}));
 bot.command("resolveincident",ctx=>guard(ctx,async()=>{const id=ctx.match.trim();if(!/^[1-9]\d{0,14}$/.test(id)){await ctx.reply("Usage: /resolveincident id");return;}await ctx.reply(await db.resolvePilotIncident(ctx.from!.id,id)?"Incident marked resolved. No switches changed.":"Open incident not found.");}));
}
