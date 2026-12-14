import {neon} from "@neondatabase/serverless";
if(!process.env.DATABASE_URL)throw Error("Missing database");
const sql=neon(process.env.DATABASE_URL);
const [control,daily,networks,incidents,health]=await Promise.all([
 sql`SELECT starts_at::text,approved,gottchi_pilot_open() AS active FROM pilot_control WHERE id=1`,
 sql`SELECT * FROM pilot_daily WHERE starts_at<=now() ORDER BY day`,
 sql`SELECT c.chain,count(q.payout_id) AS submitted,count(q.payout_id) FILTER(WHERE q.status='confirmed') AS confirmed,count(q.payout_id) FILTER(WHERE q.status='review') AS review,coalesce(sum(q.referral_amount::bigint/2) FILTER(WHERE q.status='confirmed'),0) AS burned FROM (VALUES('base'),('optimism'),('ink')) c(chain) CROSS JOIN pilot_control p LEFT JOIN testnet_payouts q ON q.chain=c.chain AND q.created_at>=p.starts_at AND q.created_at<p.starts_at+interval '336 hours' WHERE p.id=1 GROUP BY c.chain ORDER BY c.chain`,
 sql`SELECT scope,code,severity,count(*) AS total,count(*) FILTER(WHERE resolved_at IS NULL) AS open FROM pilot_incidents GROUP BY scope,code,severity ORDER BY scope,code,severity`,
 sql`SELECT chain,status,checked_at::text,latency_ms FROM pilot_network_health ORDER BY chain`
]);
console.log(JSON.stringify({generated_at:new Date().toISOString(),control:control[0],daily,network_claim_cohort:networks,incident_totals_all_time:incidents,latest_health:health,definitions:"Daily counts are events in elapsed/partial 24-hour windows. Network cohort includes later confirmations of in-window claims. Test tokens only; not economic activity. Incidents and latest health are operational, not cohort metrics."},null,2));
