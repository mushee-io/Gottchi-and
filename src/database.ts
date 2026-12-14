import { neon } from "@neondatabase/serverless";
import { required } from "./config.js";
const sql = () => neon(required("DATABASE_URL"));
export type Profile = {telegram_id:string; wallet:string|null; verified_wallet_at:string|null; awaiting_wallet:boolean; selected_chain:string; referred_by:string|null; claimed:boolean; referral_count:number; referral_earned:number; own_amount:number};
export async function registerUser(id:number,ref:string|null=null) {
 if (!Number.isSafeInteger(id)||id<=0) throw Error("Invalid Telegram ID");
 await sql()`INSERT INTO users(telegram_id,referred_by) VALUES (${String(id)}::bigint,(SELECT telegram_id FROM users WHERE telegram_id=${ref}::bigint AND telegram_id<>${String(id)}::bigint)) ON CONFLICT DO NOTHING`;
}
export async function profile(id:number):Promise<Profile> {
 const rows=await sql()`SELECT u.telegram_id::text,u.wallet,u.verified_wallet_at,u.awaiting_wallet,u.selected_chain,u.referred_by::text,
 (EXISTS(SELECT 1 FROM claims c WHERE c.telegram_id=u.telegram_id) OR EXISTS(SELECT 1 FROM testnet_payouts p WHERE p.telegram_id=u.telegram_id)) AS claimed,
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
 const rows=await sql()`SELECT gottchi_wallet(${String(id)}::bigint,${wallet}) AS ok`;return rows[0].ok===true;
}
export async function setChain(id:number,chain:string) {
 const rows=await sql()`SELECT gottchi_chain(${String(id)}::bigint,${chain}) AS ok`;return rows[0].ok===true;
}
export async function createClaim(id:number,wallet:string,chain:string,revision:number):Promise<string> {
 const rows=await sql()`SELECT gottchi_claim(${String(id)}::bigint,${wallet},${chain},${revision}) AS result`;return String(rows[0].result);
}
export async function history(id:number) {
 return sql()`SELECT chain,amount,status,created_at FROM claims WHERE telegram_id=${String(id)}::bigint`;
}
export type Task={slot:number;chat:string;url:string;name:string};
export type Campaign={paused:boolean;revision:number;amount:number;referral_amount:number;max_claims:number;budget:string;tasks:Task[]};
export async function campaign():Promise<Campaign>{
 const r=await sql()`SELECT paused,revision,amount,referral_amount,max_claims,budget::text,tasks FROM campaign_control WHERE id=1`;
 if(!r[0])throw Error("Campaign not initialised");return r[0] as Campaign;
}
export async function allowRequest(id:number):Promise<boolean>{
 const r=await sql()`INSERT INTO rate_limits(telegram_id,minute,hits) VALUES(${String(id)}::bigint,date_trunc('minute',now()),1)
 ON CONFLICT(telegram_id) DO UPDATE SET minute=excluded.minute,hits=CASE WHEN rate_limits.minute=excluded.minute THEN least(rate_limits.hits+1,31) ELSE 1 END RETURNING hits`;
 return Number(r[0].hits)<=30;
}
export async function stats(){
 const r=await sql()`SELECT (SELECT count(*) FROM users)::text AS users,(SELECT count(*) FROM users WHERE blocked)::text AS blocked,
 (SELECT count(*) FROM claims)::text AS claims,(SELECT count(*) FROM claims WHERE referrer_id IS NOT NULL)::text AS referrals,
 (SELECT coalesce(sum(amount::bigint+referral_amount),0) FROM claims)::text AS used,
 (SELECT coalesce(sum(referral_amount::bigint/2),0) FROM claims)::text AS burned,
 (SELECT count(*) FROM fraud_flags WHERE NOT reviewed)::text AS flags`;return r[0];
}
export async function pause(actor:number,paused:boolean,expectedRevision:number|null=null){
 const r=await sql()`WITH changed AS (UPDATE campaign_control SET paused=${paused},revision=revision+1 WHERE id=1 AND (${paused} OR (jsonb_array_length(tasks)>0 AND revision=${expectedRevision}::integer)) RETURNING id)
 INSERT INTO admin_audit(actor,action) SELECT ${String(actor)}::bigint,${paused?"pause":"resume"} FROM changed RETURNING id`;return r.length===1;
}
export async function updateCampaign(actor:number,p:{amount:number;referral:number;maxClaims:number;budget:number}){
 await sql()`WITH changed AS (UPDATE campaign_control SET amount=${p.amount},referral_amount=${p.referral},max_claims=${p.maxClaims},budget=${p.budget},revision=revision+1,paused=true WHERE id=1 RETURNING id)
 INSERT INTO admin_audit(actor,action,detail) SELECT ${String(actor)}::bigint,'campaign',${JSON.stringify(p)}::jsonb FROM changed`;
}
export async function updateTask(actor:number,slot:number,task:Task|null){
 await sql()`WITH changed AS (UPDATE campaign_control SET tasks=(SELECT coalesce(jsonb_agg(t ORDER BY (t->>'slot')::integer),'[]'::jsonb) FROM
 (SELECT value AS t FROM jsonb_array_elements(tasks) WHERE (value->>'slot')::integer<>${slot}
 UNION ALL SELECT ${JSON.stringify(task)}::jsonb WHERE ${task!==null}) AS x),revision=revision+1,paused=true WHERE id=1 RETURNING id)
 INSERT INTO admin_audit(actor,action,detail) SELECT ${String(actor)}::bigint,'task',${JSON.stringify({slot,task})}::jsonb FROM changed`;
}
export async function moderate(actor:number,id:number,blocked:boolean){
 const r=await sql()`SELECT gottchi_moderate(${String(actor)}::bigint,${String(id)}::bigint,${blocked}) AS ok`;return r[0].ok===true;
}
export async function flags(){
 return sql()`SELECT telegram_id::text,reason,hits FROM fraud_flags WHERE NOT reviewed ORDER BY updated_at DESC LIMIT 20`;
}
export async function review(actor:number,id:number){
 const r=await sql()`WITH changed AS (UPDATE fraud_flags SET reviewed=true WHERE telegram_id=${String(id)}::bigint AND NOT reviewed RETURNING telegram_id)
 INSERT INTO admin_audit(actor,action,detail) SELECT ${String(actor)}::bigint,'review',jsonb_build_object('target',${String(id)}::text) FROM changed RETURNING id`;return r.length;
}
export async function checkDatabase() {
 await sql()`SELECT u.blocked,c.status,x.paused FROM users u LEFT JOIN claims c ON c.telegram_id=u.telegram_id CROSS JOIN campaign_control x LIMIT 0`;
}

export async function putChallenge(id:number,wallet:string,message:string,expiry:string){
 await sql()`INSERT INTO wallet_challenges(telegram_id,wallet,message,expires_at) VALUES(${String(id)}::bigint,${wallet},${message},${expiry}::timestamptz)
 ON CONFLICT(telegram_id) DO UPDATE SET wallet=excluded.wallet,message=excluded.message,expires_at=excluded.expires_at`;
}
export async function getChallenge(id:number){
 const r=await sql()`SELECT wallet,message FROM wallet_challenges WHERE telegram_id=${String(id)}::bigint AND expires_at>now()`;
 return r[0] as {wallet:string;message:string}|undefined;
}
export async function verifyWallet(id:number,wallet:string,message:string){
 const r=await sql()`SELECT gottchi_verified_wallet(${String(id)}::bigint,${wallet},${message}) AS ok`;return r[0].ok===true;
}
export async function queueTestnet(id:number,wallet:string,chain:string,revision:number,payoutId:string){
 const r=await sql()`SELECT gottchi_testnet_claim(${String(id)}::bigint,${wallet},${chain},${revision},${payoutId}::uuid) AS result`;return String(r[0].result);
}
export async function testnetHistory(id:number){
 return sql()`SELECT chain,amount,status,tx_hash FROM testnet_payouts WHERE telegram_id=${String(id)}::bigint`;
}
