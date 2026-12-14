import {test} from "node:test";
import assert from "node:assert/strict";
import {privateKeyToAccount} from "viem/accounts";
import {createBot} from "../src/bot.js";
import type * as db from "../src/database.js";
import type {Update} from "grammy/types";

test("Telegram flow with mocked API and store: onboarding, membership, wallet proof, stage gate, admin isolation",async()=>{
 const original={...process.env};
 process.env.GOTTCHI_STAGE="staging";process.env.GOTTCHI_MODE="disabled";process.env.ADMIN_TELEGRAM_IDS="99";process.env.SPONSORSHIPS_ENABLED="false";
 const account=privateKeyToAccount("0x"+"01".repeat(32) as `0x${string}`);
 let member=false,queued=0,registrations=0,challenge:{wallet:string;message:string}|undefined;
 const p:db.Profile={telegram_id:"42",wallet:null,verified_wallet_at:null,awaiting_wallet:false,selected_chain:"base",referred_by:null,claimed:false,referral_count:0,referral_earned:0,own_amount:0,testnet_earned:"0",testnet_referrals:"0",payout_status:null};
 const store={
 allowRequest:async()=>true,registerUser:async()=>{registrations++;},walletMode:async(_id:number,on:boolean)=>{p.awaiting_wallet=on;},cancelChallenge:async()=>{challenge=undefined;},profile:async()=>p,
 campaign:async()=>({paused:false,revision:1,amount:100,referral_amount:50,max_claims:5,budget:"1000",tasks:[{slot:1,chat:"@fixture_channel",url:"https://t.me/fixture_channel",name:"Community"}]}),
 putChallenge:async(_id:number,wallet:string,message:string)=>{challenge={wallet,message};},getChallenge:async()=>challenge,
 verifyWallet:async(_id:number,wallet:string,message:string)=>{if(!challenge||challenge.wallet!==wallet||challenge.message!==message)return false;p.wallet=wallet;p.verified_wallet_at=new Date().toISOString();p.awaiting_wallet=false;challenge=undefined;return true;},
 setChain:async(_id:number,chain:string)=>{p.selected_chain=chain;return true;},
 queueTestnet:async()=>{queued++;p.claimed=true;return "queued";},
 } as unknown as typeof db;
 const bot=createBot("123456:fixture_token_not_real",store);
 const replies:string[]=[];let sequence=0;
 const user={id:42,is_bot:false,first_name:"Fixture"};
 const chat={id:42,type:"private" as const,first_name:"Fixture"};
 bot.api.config.use(async(_prev,method,payload)=>{
  if(method==="getMe")return {ok:true,result:{id:123456,is_bot:true,first_name:"Gottchi",username:"gottchi_fixture_bot",can_join_groups:true,can_read_all_group_messages:false,supports_inline_queries:false}} as never;
  if(method==="getChatMember")return {ok:true,result:{status:member?"member":"left",user}} as never;
  if(method==="answerCallbackQuery")return {ok:true,result:true} as never;
  if(method==="sendMessage"||method==="sendPhoto"){
   const data=payload as unknown as {text?:string;caption?:string};replies.push(data.text??data.caption??"");
   return {ok:true,result:{message_id:++sequence,date:1,chat,from:{id:123456,is_bot:true,first_name:"Gottchi"}}} as never;
  }
  throw Error("Unexpected API method "+method);
 });
 const send=async(value:string)=>{const command=value.startsWith("/")?value.split(" ")[0]:null;
 const update={update_id:++sequence,message:{message_id:sequence,date:1,chat,from:user,text:value,...(command?{entities:[{type:"bot_command",offset:0,length:command.length}]}:{})}} as Update;await bot.handleUpdate(update);};
 try{
 await bot.init();await send("/start");assert.match(replies.at(-1)??"",/gottchi/i);assert.equal(registrations,1);
 await send("/tasks");assert.match(replies.at(-1)??"",/○ Community/);
 await send("/wallet");await send(account.address);
 const message=challenge?.message;assert.ok(message);
 const signature=await account.signMessage({message});
 await send("/proof 0x"+"00".repeat(65));assert.match(replies.at(-1)??"",/rejected/);
 await send("/proof "+signature);assert.match(replies.at(-1)??"",/ownership verified/);assert.equal(p.wallet,account.address.toLowerCase());
 await send("/proof "+signature);assert.match(replies.at(-1)??"",/No active challenge/);
 await send("/claim");assert.match(replies.at(-1)??"",/Complete and verify/);
 member=true;await send("/claim");assert.match(replies.at(-1)??"",/disabled/);assert.equal(queued,0);
 await send("/admin");assert.match(replies.at(-1)??"",/Not authorised/);
 await send("/pilot");assert.match(replies.at(-1)??"",/Not authorised/);
 process.env.GOTTCHI_STAGE="pilot";process.env.GOTTCHI_MODE="testnet";
 await send("/claim");assert.match(replies.at(-1)??"",/CLAIM QUEUED/);assert.equal(queued,1);
 await send("/claim");assert.match(replies.at(-1)??"",/already claimed/);assert.equal(queued,1);
 }finally{for(const k of Object.keys(process.env))if(!(k in original))delete process.env[k];Object.assign(process.env,original);}
});
