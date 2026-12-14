import {neon} from "@neondatabase/serverless";
import {required} from "./config.js";
import {parseSponsor,parseMoney} from "./sponsor-rules.mjs";
const sql=()=>neon(required("DATABASE_URL"));
export async function partner(actor:number,name:string,website:string){
 const r=await sql()`WITH p AS (INSERT INTO sponsor_partners(name,website) VALUES(${name},${website}) RETURNING id), a AS (INSERT INTO admin_audit(actor,action,detail) SELECT ${String(actor)}::bigint,'sponsor_partner',jsonb_build_object('id',id) FROM p) SELECT id::text FROM p`;return String(r[0].id);
}
export async function partnerState(actor:number,id:string,active:boolean){
 const r=await sql()`WITH p AS (UPDATE sponsor_partners SET active=${active} WHERE id=${id}::bigint RETURNING id) INSERT INTO admin_audit(actor,action,detail) SELECT ${String(actor)}::bigint,'sponsor_partner_state',jsonb_build_object('id',id,'active',${active}::boolean) FROM p RETURNING id`;return r.length===1;
}
export async function addCampaign(actor:number,c:NonNullable<ReturnType<typeof parseSponsor>>){
 const r=await sql()`WITH p AS (INSERT INTO sponsored_campaigns(partner_id,chain,title,description,destination,starts_at,ends_at,max_views) SELECT id,${c.chain},${c.title},${c.description},${c.destination},${c.start}::timestamptz,${c.end}::timestamptz,${c.maxViews} FROM sponsor_partners WHERE id=${c.partner}::bigint RETURNING id), a AS (INSERT INTO admin_audit(actor,action,detail) SELECT ${String(actor)}::bigint,'sponsor_campaign',jsonb_build_object('id',id) FROM p) SELECT id::text FROM p`;return r[0]?String(r[0].id):null;
}
export async function campaignState(actor:number,id:string,status:string){
 const r=await sql()`WITH p AS (UPDATE sponsored_campaigns c SET status=${status} WHERE c.id=${id}::bigint AND c.status<>'closed' AND (${status}<>'active' OR (c.ends_at>now() AND EXISTS(SELECT 1 FROM sponsor_partners p WHERE p.id=c.partner_id AND p.active))) RETURNING id) INSERT INTO admin_audit(actor,action,detail) SELECT ${String(actor)}::bigint,'sponsor_campaign_state',jsonb_build_object('id',id,'status',${status}::text) FROM p RETURNING id`;return r.length===1;
}
export async function toggle(actor:number,enabled:boolean){
 await sql()`WITH p AS (UPDATE sponsor_control SET enabled=${enabled} WHERE id=1 RETURNING id) INSERT INTO admin_audit(actor,action,detail) SELECT ${String(actor)}::bigint,'sponsor_switch',jsonb_build_object('enabled',${enabled}::boolean) FROM p`;
}
export async function partners(){return sql()`SELECT id::text,name,active FROM sponsor_partners ORDER BY id DESC LIMIT 20`;}
export async function listCampaigns(){return sql()`SELECT c.id::text,c.title,c.chain,c.status,(SELECT count(*) FROM sponsor_events e WHERE e.campaign_id=c.id AND e.kind='view')::text AS views,(SELECT count(*) FROM sponsor_events e WHERE e.campaign_id=c.id AND e.kind='interest')::text AS interests FROM sponsored_campaigns c ORDER BY c.id DESC LIMIT 20`;}
export async function overview(){
 const [s,m]=await Promise.all([sql()`SELECT enabled,(SELECT count(*) FROM sponsor_partners)::text AS partners,(SELECT count(*) FROM sponsored_campaigns)::text AS campaigns,(SELECT count(*) FROM sponsor_events WHERE kind='view')::text AS views,(SELECT count(*) FROM sponsor_events WHERE kind='interest')::text AS interests FROM sponsor_control WHERE id=1`,sql()`SELECT currency,sum(CASE WHEN kind='receipt' THEN minor_units ELSE -minor_units END)::text AS net FROM sponsor_revenue GROUP BY currency ORDER BY currency`]);return {summary:s[0],money:m};
}
export async function ledger(){return sql()`SELECT id::text,campaign_id::text,currency,minor_units::text,kind,reference FROM sponsor_revenue ORDER BY id DESC LIMIT 15`;}
export async function money(actor:number,p:NonNullable<ReturnType<typeof parseMoney>>){
 const r=await sql()`SELECT gottchi_sponsor_money(${String(actor)}::bigint,${p.campaign}::bigint,${p.currency},${p.minor}::bigint,${p.reference},${p.original}::bigint) AS result`;return String(r[0].result);
}
export async function available(id:number){
 return sql()`SELECT c.id::text,c.title,c.chain FROM sponsored_campaigns c JOIN sponsor_partners p ON p.id=c.partner_id JOIN users u ON u.telegram_id=${String(id)}::bigint CROSS JOIN sponsor_control s WHERE s.id=1 AND s.enabled AND p.active AND NOT u.blocked AND c.chain=u.selected_chain AND c.status='active' AND c.starts_at<=now() AND c.ends_at>now() AND (EXISTS(SELECT 1 FROM sponsor_events e WHERE e.campaign_id=c.id AND e.telegram_id=u.telegram_id AND e.kind='view_reserved') OR (SELECT count(*) FROM sponsor_events e WHERE e.campaign_id=c.id AND e.kind='view_reserved')<c.max_views) ORDER BY c.id LIMIT 10`;
}
export async function reserve(id:number,campaign:string){const r=await sql()`SELECT c.id::text,c.title,c.description,c.destination,c.chain,p.name AS partner FROM gottchi_sponsor_reserve(${String(id)}::bigint,${campaign}::bigint) c JOIN sponsor_partners p ON p.id=c.partner_id`;return r[0];}
export async function event(id:number,campaign:string,kind:"view"|"interest"){const r=await sql()`SELECT gottchi_sponsor_event(${String(id)}::bigint,${campaign}::bigint,${kind}) AS ok`;return r[0].ok===true;}
