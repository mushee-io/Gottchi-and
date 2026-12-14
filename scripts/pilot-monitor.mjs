import {neon} from "@neondatabase/serverless";import {probeAll} from "./pilot-probe.mjs";
if(process.env.PILOT_MONITOR_ENABLED!=="true"||!process.env.DATABASE_URL)throw Error("Monitor disabled or missing database");
const sql=neon(process.env.DATABASE_URL);
const rows=await probeAll();
const [control]=await sql`SELECT gottchi_pilot_open() AS active,c.paused,t.enabled FROM campaign_control c CROSS JOIN testnet_control t WHERE c.id=1 AND t.id=1`;
const active=control.active&&!control.paused&&control.enabled;
for(const row of rows){
 await sql`INSERT INTO pilot_network_health(chain,status,latency_ms,block_number) VALUES(${row.chain},${row.status},${row.latency_ms},${row.block_number}) ON CONFLICT(chain) DO UPDATE SET status=excluded.status,latency_ms=excluded.latency_ms,block_number=excluded.block_number,checked_at=now()`;
 if(active&&row.status!=="ready"){const code=({wrong_chain:"wrong_chain",contract_mismatch:"contract",paused:"paused",insufficient_funds:"funds"})[row.status]??"rpc";await sql`SELECT gottchi_incident(${row.chain},${code},${["wrong_chain","contract_mismatch"].includes(row.status)?"critical":"high"})`;}
}
const queue=await sql`SELECT chain,stale,review FROM pilot_queue`;
for(const row of queue)if(active&&(Number(row.stale)>0||Number(row.review)>0))await sql`SELECT gottchi_incident(${row.chain},'stale_queue','high')`;
if(active){const [r]=await sql`SELECT count(*)::int AS n FROM telegram_updates WHERE status='review' OR (status='processing' AND updated_at<now()-interval '5 minutes')`;if(r.n>0)await sql`SELECT gottchi_incident('telegram','delivery','high')`;}
console.log(JSON.stringify({checked_at:new Date().toISOString(),networks:rows,queue}));
