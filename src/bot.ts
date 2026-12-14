import { Bot, InlineKeyboard, InputFile, type Context } from "grammy";
import * as database from "./database.js";
import {payoutAllowed} from "./release-rules.mjs";
import {readFile} from "node:fs/promises";
import {networkName,payoutText,signerUrl} from "./presentation.mjs";
import {randomBytes,randomUUID} from "node:crypto";
import {verifyMessage} from "viem";
import {challengeMessage,testnetId} from "./testnet-rules.mjs";
import {installAdmin} from "./admin.js";
import {installPilot} from "./pilot.js";
import {installSponsors,sponsorMenuEnabled} from "./sponsors.js";
import { walletAddress,referralId,eligible,claimGate,rewardSplit } from "./domain.mjs";


const menu=()=>{const k=new InlineKeyboard().text("Tasks","tasks").text("Claim","claim").row().text("Wallet","wallet").text("Invite friends","invite").row().text("History","history").text("Help","help");if(sponsorMenuEnabled())k.row().text("Discover · Sponsored","sponsor:browse");return k;};
const back=()=>new InlineKeyboard().text("Back to home","home");
async function verify(ctx:Context,id:number,tasks:database.Task[]){
 return Promise.all(tasks.map(async t=>{
  if(!t.chat)return false;
  const chat=/^-?\d+$/.test(t.chat)?Number(t.chat):t.chat;
  try{const m=await ctx.api.getChatMember(chat,id);return eligible(m.status,m.status==="restricted"&&m.is_member);}catch{return false;}
 }));
}
export function createBot(token:string,db:typeof database=database) {
 const bot=new Bot(token);
 bot.use(async(ctx,next)=>{
  if(ctx.chat?.type!=="private"||!ctx.from||ctx.from.is_bot)return;
  if(!await db.allowRequest(ctx.from.id)){if(ctx.callbackQuery)await ctx.answerCallbackQuery({text:"Too many requests. Try again shortly."});return;}
  const start=ctx.message?.text?.match(/^\/start(?:@\w+)?(?:\s+(.+))?$/);
  await db.registerUser(ctx.from.id,start?referralId(start[1]??"",ctx.from.id):null);
  await next();
 });
 installAdmin(bot);
 installPilot(bot);
 installSponsors(bot);
 const id=(ctx:Context)=>ctx.from!.id;
 async function home(ctx:Context){
  await db.walletMode(id(ctx),false);await db.cancelChallenge(id(ctx));const p=await db.profile(id(ctx));
  const message="gottchi. / TESTNET\n\nComplete tasks. Earn test rewards. Invite friends.\n\nConfirmed test rewards: "+p.testnet_earned+"\nConfirmed referrals: "+p.testnet_referrals+"\nWallet: "+(p.verified_wallet_at?"Verified":p.wallet?"Unverified":"Not registered")+"\nNetwork: "+networkName(p.selected_chain)+"\nClaim: "+(p.payout_status??"Not submitted")+"\n\nNo mainnet transfers or financial value.";
  if(ctx.message?.text?.startsWith("/start")){try{const logo=await readFile("assets/Gottchi.webp");await ctx.replyWithPhoto(new InputFile(logo,"Gottchi.webp"),{caption:message,reply_markup:menu()});return;}catch{}}
  await ctx.reply(message,{reply_markup:menu()});
 }
 async function showTasks(ctx:Context){
  const c=await db.campaign();const checks=await verify(ctx,id(ctx),c.tasks);const keyboard=new InlineKeyboard();
  c.tasks.forEach(t=>{if(t.url&&/^https:\/\/t\.me\//.test(t.url))keyboard.url("Join "+t.name,t.url).row();});
  keyboard.text("Verify tasks","tasks").row().text("Back to home","home");
  await ctx.reply("REQUIRED TASKS\n\n"+c.tasks.map((t,i)=>(checks[i]?"✓ ":"○ ")+t.name+(!t.chat?" (not configured)":"")).join("\n")+"\n\nMembership is checked live; unavailable checks do not qualify.",{reply_markup:keyboard});
 }
 async function wallet(ctx:Context){
  const p=await db.profile(id(ctx));
  if(p.claimed){await ctx.reply("Wallet locked for your submitted claim: "+p.wallet,{reply_markup:back()});return;}
  await db.walletMode(id(ctx),true);
  await ctx.reply("Send your public EVM address (0x...). Never send a seed phrase or private key.\nCurrent: "+(p.wallet??"None")+"\nSelect a network below.",{reply_markup:new InlineKeyboard().text("Base","chain:base").text("Optimism","chain:optimism").row().text("Ink","chain:ink").row().text("Cancel","home")});
 }
 async function invite(ctx:Context){
  const p=await db.profile(id(ctx));const split=rewardSplit((await db.campaign()).referral_amount);
  const username=ctx.me.username;if(!username){await ctx.reply("Referral link unavailable.");return;}
  await ctx.reply("INVITE FRIENDS\n\nhttps://t.me/"+username+"?start=ref_"+id(ctx)+"\n\nConfirmed referrals: "+p.testnet_referrals+"\nConfirmed test rewards (including your claim): "+p.testnet_earned+"\nEach qualifying testnet referral allocates "+split.referrer+" to you and "+split.burn+" to burning on the selected testnet.",{reply_markup:back()});
 }
 async function claim(ctx:Context){
  const p=await db.profile(id(ctx));
  const c=await db.campaign();
  if(c.paused){await ctx.reply("Testnet claims are paused.",{reply_markup:menu()});return;}
  const gate=claimGate(p.wallet,await verify(ctx,id(ctx),c.tasks),p.claimed);
  if(gate!=="ready"){await ctx.reply(({already_claimed:"You have already claimed.",wallet_required:"Register your wallet first.",tasks_required:"Complete and verify all required tasks first."} as const)[gate],{reply_markup:menu()});return;}
  if(!p.wallet){await ctx.reply("Register your wallet first.");return;}
  if(!p.verified_wallet_at){await ctx.reply("Verify wallet ownership first using Wallet.",{reply_markup:menu()});return;}
  if(!testnetId(p.selected_chain)){await ctx.reply("Select Base, Optimism or Ink.",{reply_markup:menu()});return;}
  if(!payoutAllowed(process.env)){await ctx.reply("Testnet payouts are disabled.",{reply_markup:menu()});return;}
  const result=await db.queueTestnet(id(ctx),p.wallet,p.selected_chain,c.revision,randomUUID());
  await ctx.reply(result==="queued"?"TESTNET CLAIM QUEUED. Check History for confirmation. No transaction has been sent yet.":result==="pilot_closed"?"The approved testnet window is not open.":"Testnet claim not queued: "+result,{reply_markup:menu()});
 }
 async function history(ctx:Context){
  const rows=await db.history(id(ctx));const payouts=await db.testnetHistory(id(ctx));
  if(payouts.length){await ctx.reply(payouts.map(r=>payoutText({amount:r.amount,chain:String(r.chain),status:String(r.status),tx_hash:r.tx_hash})).join("\n"),{reply_markup:back()});return;}
  await ctx.reply(rows.length?rows.map(r=>String(r.amount)+" demo tokens / "+String(r.chain)+" / "+String(r.status)).join("\n"):"No claim history yet.",{reply_markup:back()});
 }
 async function help(ctx:Context){await ctx.reply("Gottchi uses test tokens only. They have no financial value. Use /start to return home. Never send private keys or seed phrases.",{reply_markup:back()});}
 const actions={home,tasks:showTasks,wallet,invite,claim,history,help};
 bot.command("start",home);
 for(const [name,handler] of Object.entries(actions)){bot.command(name,handler);bot.callbackQuery(name,async ctx=>{await ctx.answerCallbackQuery();await handler(ctx);});}
 bot.callbackQuery(/^chain:(base|optimism|ink)$/,async ctx=>{await ctx.answerCallbackQuery();const changed=await db.setChain(id(ctx),ctx.match[1]);const p=await db.profile(id(ctx));await ctx.reply((changed?"Selected network: ":"Network locked: ")+p.selected_chain,{reply_markup:back()});});
 bot.command("cancel",home);
 bot.command("challenge",async ctx=>{const ch=await db.getChallenge(id(ctx));if(!ch){await ctx.reply("No active challenge. Open Wallet again.");return;}await ctx.reply(ch.message);});
 bot.command("proof",async ctx=>{
  const signature=ctx.match.trim();
  if(!/^0x[0-9a-fA-F]{130}$/.test(signature)){await ctx.reply("Use /proof followed by the 65-byte signature of the exact challenge. Never send private keys.");return;}
  const ch=await db.getChallenge(id(ctx));if(!ch){await ctx.reply("No active challenge. Open Wallet again.");return;}
  let ok=false;try{ok=await verifyMessage({address:ch.wallet as `0x${string}`,message:ch.message,signature:signature as `0x${string}`});}catch{}
  if(!ok||!await db.verifyWallet(id(ctx),ch.wallet,ch.message)){await ctx.reply("Wallet proof rejected or expired.");return;}
  await ctx.reply("Wallet ownership verified.",{reply_markup:menu()});
 });
 bot.on("message:text",async ctx=>{
  const p=await db.profile(id(ctx));if(!p.awaiting_wallet){await ctx.reply("Use /home to navigate.",{reply_markup:menu()});return;}
  const address=walletAddress(ctx.message.text);
  if(!address){await ctx.reply("Invalid public EVM address. Try again or /home to cancel.");return;}
  if(p.claimed){await ctx.reply("Wallet locked after claim.");return;}
  const expiry=new Date(Date.now()+10*60_000).toISOString();
  if(!ctx.me.username){await ctx.reply("Bot identity unavailable. Try again later.");return;}
  const message=challengeMessage(ctx.me.username,id(ctx),address,randomBytes(24).toString("hex"),expiry);
  await db.putChallenge(id(ctx),address,message,expiry);
  const url=signerUrl(process.env.WALLET_SIGNER_URL);
  const kb=new InlineKeyboard();if(url)kb.url("Open wallet signer in browser",url).row();kb.text("Cancel","home");
  await ctx.reply("Copy the exact text in the next message. Sign it using your wallet (personal_sign), then paste /proof followed by your signature. Expires in 10 minutes. Never approve transactions, share keys or seed phrases. Use /challenge to display it again.",{reply_markup:kb});
  await ctx.reply(message);
 });
 bot.on("callback_query:data",async ctx=>{await ctx.answerCallbackQuery({text:"Menu expired. Use /home."});});
 return bot;
}
