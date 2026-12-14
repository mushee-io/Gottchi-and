import {InlineKeyboard,type Bot,type Context} from "grammy";
import * as store from "./sponsor-store.js";
import {isAdmin} from "./admin-rules.mjs";
import {parsePartner,parseSponsor,parseMoney,positiveId,publicHttps,currencyAmount,interestRate} from "./sponsor-rules.mjs";
import {networkName} from "./presentation.mjs";
export function sponsorMenuEnabled(){return process.env.SPONSORSHIPS_ENABLED==="true";}
export function installSponsors(bot:Bot){
 const id=(ctx:Context)=>ctx.from!.id;
 const admin=(ctx:Context)=>ctx.chat?.type==="private"&&!!ctx.from&&isAdmin(ctx.from.id,process.env.ADMIN_TELEGRAM_IDS);
 const back=()=>new InlineKeyboard().text("Home","home");
 async function guard(ctx:Context,fn:()=>Promise<void>){if(!admin(ctx)){await ctx.reply("Not authorised.");return;}try{await fn();}catch{await ctx.reply("Sponsor operation could not be completed. Check IDs and configuration.");}}
 async function panel(ctx:Context){const {summary:s,money}=await store.overview();await ctx.reply("GOTTCHI / SPONSORS\n\nPlacements: "+(s.enabled&&sponsorMenuEnabled()?"ENABLED":"DISABLED")+"\nPartners: "+s.partners+" | Campaigns: "+s.campaigns+"\nUnique campaign views: "+s.views+" | Interest taps: "+s.interests+"\nInterest rate: "+interestRate(Number(s.views),Number(s.interests))+"\nRecorded net receipts (not verified by payment provider): "+(money.map(m=>currencyAmount(String(m.net),String(m.currency))).join(", ")||"None")+"\n\n/partner name | website\n/partnerstate id on/off\n/partners\n/sponsor partner | chain | title | description | HTTPS URL | start YYYY-MM-DD | end YYYY-MM-DD | max views\n/sponsorstate id active/paused/closed\n/sponsorlist\n/sponsorads on/off\n/sponsorrevenue campaign GBP amount reference [original_receipt_id for refund]\n/sponsorledger\n\nOptional sponsored content only. No payment collection or investment incentives.");}
 bot.command("sponsoradmin",ctx=>guard(ctx,()=>panel(ctx)));
 bot.callbackQuery("sponsor:admin",async ctx=>{await ctx.answerCallbackQuery();await guard(ctx,()=>panel(ctx));});
 bot.command("partner",ctx=>guard(ctx,async()=>{const p=parsePartner(ctx.match);if(!p){await ctx.reply("Usage: /partner Name | https://example.org");return;}await ctx.reply("Inactive partner created: "+await store.partner(id(ctx),p.name,p.website));}));
 bot.command("partnerstate",ctx=>guard(ctx,async()=>{const [raw,state,...rest]=ctx.match.trim().split(/\s+/);const pid=positiveId(raw);if(!pid||rest.length||!["on","off"].includes(state)){await ctx.reply("Usage: /partnerstate id on/off");return;}await ctx.reply(await store.partnerState(id(ctx),pid,state==="on")?"Partner updated.":"Partner not found.");}));
 bot.command("partners",ctx=>guard(ctx,async()=>{const r=await store.partners();await ctx.reply(r.map(x=>x.id+" · "+x.name+" · "+(x.active?"active":"inactive")).join("\n")||"No partners.");}));
 bot.command("sponsor",ctx=>guard(ctx,async()=>{const p=parseSponsor(ctx.match);if(!p){await ctx.reply("Usage: /sponsor partner_id | base | Title | Educational description | https://example.org | 2026-12-15 | 2026-12-29 | 1000");return;}const cid=await store.addCampaign(id(ctx),p);await ctx.reply(cid?"Draft campaign created: "+cid:"Partner not found.");}));
 bot.command("sponsorstate",ctx=>guard(ctx,async()=>{const [raw,state,...rest]=ctx.match.trim().split(/\s+/);const cid=positiveId(raw);if(!cid||rest.length||!["active","paused","closed"].includes(state)){await ctx.reply("Usage: /sponsorstate id active/paused/closed");return;}await ctx.reply(await store.campaignState(id(ctx),cid,state)?"Campaign updated.":"Campaign unavailable, closed, expired or partner inactive.");}));
 bot.command("sponsorlist",ctx=>guard(ctx,async()=>{const r=await store.listCampaigns();await ctx.reply(r.map(x=>x.id+" · "+x.title+" · "+x.chain+" · "+x.status+"\nViews "+x.views+" / interest "+x.interests+" / "+interestRate(Number(x.views),Number(x.interests))).join("\n\n").slice(0,3900)||"No campaigns.");}));
 bot.command("sponsorads",ctx=>guard(ctx,async()=>{const state=ctx.match.trim();if(!["on","off"].includes(state)){await ctx.reply("Usage: /sponsorads on/off");return;}await store.toggle(id(ctx),state==="on");await ctx.reply(state==="on"?"Database switch on. Environment switch must also be enabled.":"Sponsored placements paused.");}));
 bot.command("sponsorrevenue",ctx=>guard(ctx,async()=>{const p=parseMoney(ctx.match);if(!p){await ctx.reply("Usage: /sponsorrevenue campaign GBP 100.00 receipt_ref [original_receipt_id for refund]");return;}await ctx.reply("Manual ledger: "+await store.money(id(ctx),p)+". No payment was processed.");}));
 bot.command("sponsorledger",ctx=>guard(ctx,async()=>{const r=await store.ledger();await ctx.reply(r.map(x=>x.id+" · campaign "+x.campaign_id+" · "+x.kind+" · "+currencyAmount(String(x.minor_units),String(x.currency))+" · "+x.reference).join("\n").slice(0,3900)||"No ledger entries.");}));
 async function browse(ctx:Context){if(!sponsorMenuEnabled()){await ctx.reply("No sponsored content available.",{reply_markup:back()});return;}const r=await store.available(id(ctx));const kb=new InlineKeyboard();for(const c of r)kb.text(String(c.title).slice(0,48),"sponsor:view:"+c.id).row();kb.text("Home","home");await ctx.reply(r.length?"SPONSORED DISCOVERY\nOptional partner content. Not required for rewards. No investment or wallet approval requested.":"No sponsored content available.",{reply_markup:kb});}
 bot.command("discover",browse);
 bot.callbackQuery("sponsor:browse",async ctx=>{await ctx.answerCallbackQuery();await browse(ctx);});
 bot.callbackQuery(/^sponsor:(view|interest):([1-9]\d{0,14})$/,async ctx=>{
 await ctx.answerCallbackQuery();if(!sponsorMenuEnabled()){await ctx.reply("Sponsored content disabled.",{reply_markup:back()});return;}const cid=ctx.match[2];
 if(ctx.match[1]==="view"){const c=await store.reserve(id(ctx),cid);if(!c){await ctx.reply("Placement unavailable.",{reply_markup:back()});return;}
 await ctx.reply("SPONSORED · "+c.partner+"\n\n"+c.title+"\n"+c.description+"\n"+networkName(String(c.chain))+"\n\nOptional partner content. Not required for rewards. Do not share seed phrases or approve transactions.",{reply_markup:new InlineKeyboard().text("Show partner link","sponsor:interest:"+cid).row().text("Discover","sponsor:browse").text("Home","home")});
 await store.event(id(ctx),cid,"view");return;}
 const c=await store.reserve(id(ctx),cid);if(!c||!await store.event(id(ctx),cid,"interest")){await ctx.reply("Placement unavailable.",{reply_markup:back()});return;}
 const url=publicHttps(c.destination);if(!url){await ctx.reply("Partner link unavailable.",{reply_markup:back()});return;}
 await ctx.reply("SPONSORED EXTERNAL LINK\nYou are leaving Gottchi. No token reward or purchase is required. Verify the destination independently.",{reply_markup:new InlineKeyboard().url("Visit partner website",url).row().text("Home","home")});
 });
}
