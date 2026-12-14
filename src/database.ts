import { neon } from "@neondatabase/serverless";
import { required } from "./config.js";
const sql = () => neon(required("DATABASE_URL"));
export type Profile = {telegram_id:string; wallet:string|null; awaiting_wallet:boolean; selected_chain:string; referred_by:string|null; claimed:boolean; referral_count:number; referral_earned:number; own_amount:number};
export async function registerUser(id:number,ref:string|null=null) {
 if (!Number.isSafeInteger(id)||id<=0) throw Error("Invalid Telegram ID");
 await sql()`INSERT INTO users(telegram_id,referred_by) VALUES (${String(id)}::bigint,(SELECT telegram_id FROM users WHERE telegram_id=${ref}::bigint AND telegram_id<>${String(id)}::bigint)) ON CONFLICT DO NOTHING`;
}
export async function profile(id:number):Promise<Profile> {
 const rows=await sql()`SELECT u.telegram_id::text,u.wallet,u.awaiting_wallet,u.selected_chain,u.referred_by::text,
 EXISTS(SELECT 1 FROM claims c WHERE c.telegram_id=u.telegram_id) AS claimed,
 (SELECT count(*)::int FROM claims c WHERE c.referrer_id=u.telegram_id) AS referral_count,
 (SELECT coalesce(sum(c.referral_amount/2),0)::int FROM claims c WHERE c.referrer_id=u.telegram_id) AS referral_earned,
 (SELECT coalesce(max(c.amount),0)::int FROM claims c WHERE c.telegram_id=u.telegram_id) AS own_amount
 FROM users u WHERE u.telegram_id=${String(id)}::bigint`;
 if(!rows[0])throw Error("Profile not found");
 return rows[0] as Profile;
}
export async function walletMode(id:number,mode:boolean) {
 await sql()`UPDATE users SET awaiting_wallet=${mode} WHERE telegram_id=${String(id)}::bigint`;
}
export async function setWallet(id:number,wallet:string):Promise<boolean> {
 try {
 const r=await sql()`UPDATE users SET wallet=${wallet},awaiting_wallet=false WHERE telegram_id=${String(id)}::bigint AND NOT EXISTS(SELECT 1 FROM claims WHERE telegram_id=${String(id)}::bigint) RETURNING telegram_id`;
 return r.length===1;
 }catch(e){if((e as {code?:string}).code==="23505")return false;throw e;}
}
export async function setChain(id:number,chain:string) {
 await sql()`UPDATE users SET selected_chain=${chain} WHERE telegram_id=${String(id)}::bigint AND NOT EXISTS(SELECT 1 FROM claims WHERE telegram_id=${String(id)}::bigint)`;
}
export async function createClaim(id:number,wallet:string,chain:string,amount:number,referralAmount:number) {
 const rows=await sql()`INSERT INTO claims(telegram_id,wallet,chain,amount,referrer_id,referral_amount)
 SELECT telegram_id,wallet,selected_chain,${amount},referred_by,CASE WHEN referred_by IS NULL THEN 0 ELSE ${referralAmount} END
 FROM users WHERE telegram_id=${String(id)}::bigint AND wallet=${wallet} AND selected_chain=${chain}
 ON CONFLICT DO NOTHING RETURNING telegram_id`;
 return rows.length===1;
}
export async function history(id:number) {
 return sql()`SELECT chain,amount,status,created_at FROM claims WHERE telegram_id=${String(id)}::bigint`;
}
export async function checkDatabase() {
 await sql()`SELECT u.selected_chain,c.status FROM users u LEFT JOIN claims c ON c.telegram_id=u.telegram_id LIMIT 0`;
}
