import { Bot, InlineKeyboard, type Context } from "grammy";
import * as db from "./database.js";
import {installAdmin} from "./admin.js";
import { walletAddress,referralId,eligible,claimGate,rewardSplit } from "./domain.mjs";

const chains=["base","optimism","ink","verychain"];
const menu=()=>new InlineKeyboard().text("Tasks","tasks").text("Claim","claim").row().text("Wallet","wallet").text("Invite friends","invite").row().text("History","history").text("Help","help");
const back=()=>new InlineKeyboard().text("Back to home","home");
async function verify(ctx:Context,id:number,tasks:db.Task[]){
 return Promise.all(tasks.map(async t=>{
  if(!t.chat)return false;
  const chat=/^-?\d+$/.test(t.chat)?Number(t.chat):t.chat;
  try{const m=await ctx.api.getChatMember(chat,id);return eligible(m.status,m.status==="restricted"&&m.is_member);}catch{return false;}
 }));
}
export function createBot(token:string) {
 const bot=new Bot(token);
 bot.use(async(ctx,next)=>{
  if(ctx.chat?.type!=="private"||!ctx.from||ctx.from.is_bot)return;
  if(!await db.allowRequest(ctx.from.id)){if(ctx.callbackQuery)await ctx.answerCallbackQuery({text:"Too many requests. Try again shortly."});return;}
  const start=ctx.message?.text?.match(/^\/start(?:@\w+)?(?:\s+(.+))?$/);
  await db.registerUser(ctx.from.id,start?referralId(start[1]??"",ctx.from.id):null);
  await next();
 });
 installAdmin(bot);
 const id=(ctx:Context)=>ctx.from!.id;
 async function home(ctx:Context){
  await db.walletMode(id(ctx),false);const p=await db.profile(id(ctx));
  await ctx.reply("GOTTCHI / TEST MODE\n\nWelcome to Gottchi.\n\nDemo rewards: "+(p.own_amount+p.referral_earned)+"\nQualified referrals: "+p.referral_count+"\nWallet: "+(p.wallet?"Registered":"Not registered")+"\nNetwork: "+p.selected_chain+"\n\nNo real tokens are distributed.",{reply_markup:menu()});
 }
 async function showTasks(ctx:Context){
  const c=await db.campaign();const checks=await verify(ctx,id(ctx),c.tasks);const keyboard=new InlineKeyboard();
  c.tasks.forEach(t=>{if(t.url&&/^https:\/\/t\.me\//.test(t.url))keyboard.url("Join "+t.name,t.url).row();});
  keyboard.text("Verify tasks","tasks").row().text("Back to home","home");
  await ctx.reply("REQUIRED TASKS\n\n"+c.tasks.map((t,i)=>(checks[i]?"✓ ":"○ ")+t.name+(!t.chat?" (not configured)":"")).join("\n")+"\n\nMembership is checked live; unavailable checks do not qualify.",{reply_markup:keyboard});
 }
 async function wallet(ctx:Context){
  const p=await db.profile(id(ctx));
  if(p.claimed){await ctx.reply("Wallet locked for your completed demo claim: "+p.wallet,{reply_markup:back()});return;}
  await db.walletMode(id(ctx),true);
  await ctx.reply("Send your public EVM address (0x...). Never send a seed phrase or private key.\nCurrent: "+(p.wallet??"None")+"\nSelect a network below.",{reply_markup:new InlineKeyboard().text("Base","chain:base").text("Optimism","chain:optimism").row().text("Ink","chain:ink").text("Verychain","chain:verychain").row().text("Cancel","home")});
 }
 async function invite(ctx:Context){
  const p=await db.profile(id(ctx));const split=rewardSplit((await db.campaign()).referral_amount);
  const username=ctx.me.username;
  await ctx.reply("INVITE FRIENDS\n\nhttps://t.me/"+username+"?start=ref_"+id(ctx)+"\n\nQualified referrals: "+p.referral_count+"\nDemo referral earnings: "+p.referral_earned+"\nEach qualifying demo referral allocates "+split.referrer+" to you and "+split.burn+" to simulated burning.",{reply_markup:back()});
 }
 async function claim(ctx:Context){
  const p=await db.profile(id(ctx));
  const c=await db.campaign();
  if(c.paused){await ctx.reply("Demo claims are paused.",{reply_markup:menu()});return;}
  const gate=claimGate(p.wallet,await verify(ctx,id(ctx),c.tasks),p.claimed);
  if(gate!=="ready"){await ctx.reply(({already_claimed:"You have already claimed.",wallet_required:"Register your wallet first.",tasks_required:"Complete and verify all required tasks first."} as const)[gate],{reply_markup:menu()});return;}
  if(!p.wallet||!chains.includes(p.selected_chain))throw Error("Invalid claim profile");
  const result=await db.createClaim(id(ctx),p.wallet,p.selected_chain,c.revision);
  await ctx.reply(result==="ok"?"DEMO CLAIM CONFIRMED\n\n"+c.amount+" demo tokens recorded on "+p.selected_chain+". No blockchain transaction was sent.":"Claim not recorded: "+({paused:"campaign paused",limit:"campaign limit reached",restricted:"account under review",changed:"campaign or profile changed; retry",duplicate:"duplicate claim",already_claimed:"already claimed",tasks_required:"no tasks configured"} as Record<string,string>)[result],{reply_markup:menu()});
 }
 async function history(ctx:Context){
  const rows=await db.history(id(ctx));
  await ctx.reply(rows.length?rows.map(r=>String(r.amount)+" demo tokens / "+String(r.chain)+" / "+String(r.status)).join("\n"):"No claim history yet.",{reply_markup:back()});
 }
 async function help(ctx:Context){await ctx.reply("Gottchi is in test mode. No financial value or transfers. Use /start to return home. Never send private keys or seed phrases.",{reply_markup:back()});}
 const actions={home,tasks:showTasks,wallet,invite,claim,history,help};
 bot.command("start",home);
 for(const [name,handler] of Object.entries(actions)){bot.command(name,handler);bot.callbackQuery(name,async ctx=>{await ctx.answerCallbackQuery();await handler(ctx);});}
 bot.callbackQuery(/^chain:(base|optimism|ink|verychain)$/,async ctx=>{await ctx.answerCallbackQuery();const changed=await db.setChain(id(ctx),ctx.match[1]);const p=await db.profile(id(ctx));await ctx.reply((changed?"Selected network: ":"Network locked: ")+p.selected_chain,{reply_markup:back()});});
 bot.on("message:text",async ctx=>{
  const p=await db.profile(id(ctx));if(!p.awaiting_wallet){await ctx.reply("Use /home to navigate.",{reply_markup:menu()});return;}
  const address=walletAddress(ctx.message.text);
  if(!address){await ctx.reply("Invalid public EVM address. Try again or /home to cancel.");return;}
  const ok=await db.setWallet(id(ctx),address);
  await ctx.reply(ok?"Wallet registered.":"Wallet unavailable or locked after claim.",{reply_markup:menu()});
 });
 bot.on("callback_query:data",async ctx=>{await ctx.answerCallbackQuery({text:"Menu expired. Use /home."});});
 return bot;
}
