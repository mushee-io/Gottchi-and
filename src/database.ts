import { neon } from "@neondatabase/serverless";
import { required } from "./config.js";
let cached:ReturnType<typeof neon<false,false>>|undefined;
const sql = () => cached??=neon(required("DATABASE_URL"));
export type Profile = {telegram_id:string; wallet:string|null; verified_wallet_at:string|null; awaiting_wallet:boolean; selected_chain:string; referred_by:string|null; claimed:boolean; referral_count:number; referral_earned:number; own_amount:number; testnet_earned:string; testnet_referrals:string; payout_status:string|null};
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
 ,(SELECT coalesce(sum(CASE WHEN p.telegram_id=u.telegram_id THEN p.amount ELSE 0 END+CASE WHEN p.referrer_id=u.telegram_id THEN p.referral_amount/2 ELSE 0 END),0)::text FROM testnet_payouts p WHERE p.status='confirmed' AND (p.telegram_id=u.telegram_id OR p.referrer_id=u.telegram_id)) AS testnet_earned,
 (SELECT count(*)::text FROM testnet_payouts p WHERE p.referrer_id=u.telegram_id AND p.status='confirmed') AS testnet_referrals,
 (SELECT status FROM testnet_payouts p WHERE p.telegram_id=u.telegram_id) AS payout_status
 FROM users u WHERE u.telegram_id=${String(id)}::bigint`;
 if(!rows[0])throw Error("Profile not found");
 return rows[0] as Profile;
}
export async function walletMode(id:number,mode:boolean) {
 await sql()`UPDATE users SET awaiting_wallet=${mode} WHERE telegram_id=${String(id)}::bigint`;
}
export async function setChain(id:number,chain:string) {
 const rows=await sql()`SELECT gottchi_chain(${String(id)}::bigint,${chain}) AS ok`;return rows[0].ok===true;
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
 (SELECT count(*) FROM fraud_flags WHERE NOT reviewed)::text AS flags,
 (SELECT count(*) FROM testnet_payouts)::text AS testnet_claims,
 (SELECT count(*) FROM testnet_payouts WHERE status='confirmed')::text AS confirmed,
 (SELECT count(*) FROM testnet_payouts WHERE status IN ('queued','processing','broadcast'))::text AS pending,
 (SELECT count(*) FROM testnet_payouts WHERE status='review')::text AS review_count,
 (SELECT coalesce(sum(amount::bigint+referral_amount),0) FROM testnet_payouts)::text AS reserved,
 (SELECT coalesce(sum(referral_amount::bigint/2),0) FROM testnet_payouts WHERE status='confirmed')::text AS confirmed_burns,
 (SELECT enabled FROM testnet_control WHERE id=1) AS testnet_enabled`;return r[0];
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
 await sql()`SELECT u.blocked,p.status,x.paused,t.enabled,n.kind FROM users u LEFT JOIN testnet_payouts p ON p.telegram_id=u.telegram_id CROSS JOIN campaign_control x CROSS JOIN testnet_control t LEFT JOIN payout_notifications n ON n.payout_id=p.payout_id CROSS JOIN sponsor_control sc LEFT JOIN telegram_updates tu ON false CROSS JOIN pilot_control pc LEFT JOIN pilot_network_health ph ON false CROSS JOIN release_control rc LIMIT 0`;
 const rows=await sql()`SELECT 1 AS ok FROM release_control r CROSS JOIN pilot_control p CROSS JOIN campaign_control c CROSS JOIN testnet_control t CROSS JOIN sponsor_control s WHERE r.id=1 AND p.id=1 AND c.id=1 AND t.id=1 AND s.id=1`;
 if(!rows.length)throw Error("Missing release control rows");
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

export async function cancelChallenge(id:number){await sql()`DELETE FROM wallet_challenges WHERE telegram_id=${String(id)}::bigint`;}
export async function networkStats(){return sql()`SELECT chain,status,count(*)::text AS total FROM testnet_payouts GROUP BY chain,status ORDER BY chain,status`;}

export async function beginUpdate(bot:string,id:number){
 const r=await sql()`INSERT INTO telegram_updates(bot_id,update_id) VALUES(${bot}::bigint,${String(id)}::bigint) ON CONFLICT DO NOTHING RETURNING update_id`;
 if(r.length)return "new";
 const s=await sql()`SELECT status FROM telegram_updates WHERE bot_id=${bot}::bigint AND update_id=${String(id)}::bigint`;return String(s[0]?.status??"review");
}
export async function finishUpdate(bot:string,id:number,status:"done"|"review"){
 await sql()`UPDATE telegram_updates SET status=${status},updated_at=now() WHERE bot_id=${bot}::bigint AND update_id=${String(id)}::bigint AND status='processing'`;
}
export async function recoveryJobs(){return sql()`SELECT payout_id::text,chain,status,tx_hash,error_code FROM testnet_payouts WHERE status IN ('review','processing','broadcast') ORDER BY updated_at LIMIT 10`;}
export async function requeueUnsigned(actor:number,id:string){const r=await sql()`SELECT gottchi_requeue_unsigned(${String(actor)}::bigint,${id}::uuid) AS ok`;return r[0].ok===true;}

export async function pilotOverview(){const [c,n]=await Promise.all([sql()`SELECT p.starts_at::text,p.approved,c.paused,t.enabled,(SELECT count(*) FROM pilot_incidents WHERE resolved_at IS NULL)::text AS incidents FROM pilot_control p CROSS JOIN campaign_control c CROSS JOIN testnet_control t WHERE p.id=1 AND c.id=1 AND t.id=1`,sql()`SELECT q.*,h.status,h.checked_at::text,coalesce(h.checked_at<now()-interval '5 minutes',true) AS stale_health FROM pilot_queue q LEFT JOIN pilot_network_health h USING(chain) ORDER BY chain`]);return {control:c[0],networks:n};}
export async function pilotDaily(){return sql()`SELECT * FROM pilot_daily WHERE starts_at<=now() ORDER BY day`;}
export async function pilotIncidents(){return sql()`SELECT id::text,scope,code,severity,opened_at::text FROM pilot_incidents WHERE resolved_at IS NULL ORDER BY opened_at DESC LIMIT 20`;}
export async function openPilotIncident(actor:number,p:{scope:string;code:string;severity:string}){const r=await sql()`SELECT gottchi_incident(${p.scope},${p.code},${p.severity},${String(actor)}::bigint)::text AS id`;return String(r[0].id);}
export async function resolvePilotIncident(actor:number,id:string){const r=await sql()`SELECT gottchi_resolve_incident(${id}::bigint,${String(actor)}::bigint) AS ok`;return r[0].ok===true;}
