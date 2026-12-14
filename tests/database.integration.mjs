import {test} from "node:test";import assert from "node:assert/strict";import pg from "pg";import {readFileSync,readdirSync} from "node:fs";import {randomUUID,createHash} from "node:crypto";import {execFileSync} from "node:child_process";
const url=process.env.CI_DATABASE_URL;
test("isolated postgres concurrency and recovery",async t=>{
 if(process.env.GITHUB_ACTIONS!=="true"||!url||new URL(url).hostname!=="127.0.0.1"||new URL(url).pathname!=="/gottchi_ci")throw Error("Dedicated CI database only");
 const pool=new pg.Pool({connectionString:url,max:16});t.after(()=>pool.end());
 const q=(sql,args=[])=>pool.query(sql,args);
 for(const file of readdirSync("db").filter(f=>/^\d+.*\.sql$/.test(f)).sort()){
  if(file==="011_network_limits.sql"){
   const pre=(await q(readFileSync("db/check-migration-011-preflight.sql","utf8"))).rows[0];
   assert.equal(pre.database_name,"gottchi_ci");
   for(const k of ["migration_objects_absent","budget_function_absent","pilot_function_present","campaign_paused","pilot_unscheduled","release_unapproved","pilot_closed"])assert.equal(pre[k],true,k);
   for(const k of ["payouts_enabled","sponsors_enabled","pilot_approved"])assert.equal(pre[k],false,k);
   for(const k of ["users","legacy_claims","payout_reservations","existing_budget_triggers"])assert.equal(pre[k],"0",k);
   console.log(JSON.stringify({mode:"isolated_migration_011_preflight",locked:true,empty:true,objects_absent:true}));
  }
  await q(readFileSync("db/"+file,"utf8"));
 }
 const applied=(await q(readFileSync("db/check-migration-011-preflight.sql","utf8"))).rows[0];
 assert.equal(applied.migration_objects_absent,false);
 assert.equal(applied.budget_function_absent,false);
 assert.equal(applied.existing_budget_triggers,"3");
 // Validate the acceptance query against an actual restricted synthetic CI role.
 const reader="gottchi_ci_phaseiv_reader";
 await q("CREATE ROLE "+reader+" NOLOGIN");
 await q("GRANT USAGE ON SCHEMA public TO "+reader);
 await q("GRANT SELECT ON ALL TABLES IN SCHEMA public TO "+reader);
 const auditClient=await pool.connect();
 try{
  await auditClient.query("BEGIN");
  await auditClient.query("SET LOCAL ROLE "+reader);
  const a=(await auditClient.query(readFileSync("db/check-phase-IV-acceptance.sql","utf8"))).rows[0];
  assert.deepEqual(a,{network_rows:"3",locked_zero_networks:"3",networks_with_reservations:"0",enabled_budget_triggers:"3",can_change_network_limits:false,can_write_payouts:false,campaign_paused:true,payouts_enabled:false,sponsors_enabled:false,pilot_approved:false,release_approved:false,pilot_open:false});
  console.log(JSON.stringify({mode:"isolated_phase_iv_acceptance",...a}));
 }finally{await auditClient.query("ROLLBACK");auditClient.release();}

 const users=Array.from({length:12},(_,i)=>[1000+i,"0x"+(i+1).toString(16).padStart(40,"0")]);
 for(const [id,w] of users)await q("INSERT INTO users(telegram_id,wallet,verified_wallet_at) VALUES($1,$2,now())",[id,w]);
 await q("UPDATE campaign_control SET paused=false,max_claims=3,budget=300,tasks='[{\"slot\":1}]'::jsonb WHERE id=1");await q("UPDATE testnet_control SET enabled=true WHERE id=1");
 assert.equal((await q("SELECT gottchi_pilot_open() AS ok")).rows[0].ok,false);
 assert.equal((await q("SELECT gottchi_testnet_claim($1,$2,'base',1,$3) AS r",[users[0][0],users[0][1],randomUUID()])).rows[0].r,"pilot_closed");
 await q("UPDATE pilot_control SET starts_at=now()-interval '1 hour',approved=true WHERE id=1");
 assert.equal((await q("SELECT gottchi_pilot_open() AS ok")).rows[0].ok,false);
 await q("UPDATE release_control SET security_reviewed=true,staging_verified=true,reviewed_commit=$1,approved_at=now() WHERE id=1",["a".repeat(40)]);
 assert.equal((await q("SELECT gottchi_pilot_open() AS ok")).rows[0].ok,true);
 assert.equal((await q("SELECT count(*)::int n FROM pilot_daily")).rows[0].n,14);
 assert.equal((await q("SELECT count(*)::int n FROM network_control WHERE paused AND max_claims=0 AND budget=0")).rows[0].n,3);
 assert.equal((await q("SELECT gottchi_testnet_claim($1,$2,'base',1,$3) AS r",[users[0][0],users[0][1],randomUUID()])).rows[0].r,"network_limit");
 await q("UPDATE network_control SET paused=false,max_claims=3,budget=300 WHERE chain='base'");
 const claims=await Promise.all(users.map(([id,w])=>q("SELECT gottchi_testnet_claim($1,$2,'base',1,$3) AS r",[id,w,randomUUID()])));
 assert.equal(claims.filter(x=>x.rows[0].r==="queued").length,3);
 assert.equal((await q("SELECT count(*)::int n FROM testnet_payouts")).rows[0].n,3);
 const leases=await Promise.all(Array.from({length:8},()=>q("SELECT * FROM gottchi_lease_payout('base',$1,$2)",["0x"+"1".repeat(40),randomUUID()])));
 assert.equal(leases.reduce((n,x)=>n+x.rowCount,0),1);
 const leased=leases.find(x=>x.rowCount).rows[0];const job=leased.payout_id;
 assert.equal(leased.recovery_version,1);assert.ok(leased.worker_lease);assert.equal(leased.distributor_address,"0x"+"1".repeat(40));
 await q("UPDATE campaign_control SET paused=true WHERE id=1");
 assert.equal((await q("SELECT gottchi_requeue_unsigned(1000,$1) AS ok",[job])).rows[0].ok,false);
 await q("UPDATE testnet_payouts SET updated_at=now()-interval '6 minutes' WHERE payout_id=$1",[job]);
 assert.equal((await q("SELECT gottchi_requeue_unsigned(1000,$1) AS ok",[job])).rows[0].ok,true);
 assert.equal((await q("SELECT worker_lease FROM testnet_payouts WHERE payout_id=$1",[job])).rows[0].worker_lease,null);
 await q("UPDATE campaign_control SET paused=false WHERE id=1");
 const newLease=randomUUID();const newer=(await q("SELECT * FROM gottchi_lease_payout('base',$1,$2)",["0x"+"1".repeat(40),newLease])).rows[0];assert.equal(newer.payout_id,job);
 const hash="0x"+"a".repeat(64);
 assert.equal((await q("SELECT gottchi_prepare_payout($1,$2,$3) AS ok",[job,leased.worker_lease,hash])).rows[0].ok,false);
 assert.equal((await q("SELECT gottchi_prepare_payout($1,$2,$3) AS ok",[job,newLease,hash])).rows[0].ok,true);
 await q("UPDATE campaign_control SET paused=true WHERE id=1");await q("UPDATE testnet_payouts SET updated_at=now()-interval '6 minutes' WHERE payout_id=$1",[job]);
 assert.equal((await q("SELECT gottchi_requeue_unsigned(1000,$1) AS ok",[job])).rows[0].ok,false);
 await q("UPDATE testnet_payouts SET status='confirmed' WHERE payout_id=$1",[job]);
 const first=(await q("SELECT confirmed_at FROM testnet_payouts WHERE payout_id=$1",[job])).rows[0].confirmed_at;
 assert.ok(first);await q("UPDATE testnet_payouts SET status='confirmed' WHERE payout_id=$1",[job]);
 assert.deepEqual((await q("SELECT confirmed_at FROM testnet_payouts WHERE payout_id=$1",[job])).rows[0].confirmed_at,first);
 const day=(await q("SELECT claims,confirmations,signups,first_proofs FROM pilot_daily WHERE day=0")).rows[0];assert.equal(Number(day.claims),3);assert.equal(Number(day.confirmations),1);assert.equal(Number(day.signups),12);assert.equal(Number(day.first_proofs),12);
 // Phase IV: all three networks; reserved amounts include referral + burn, regardless of payout status.
 await q("UPDATE campaign_control SET paused=true,max_claims=8,budget=1000 WHERE id=1");
 await q("UPDATE network_control SET paused=false,max_claims=2,budget=250 WHERE chain='optimism'");
 await q("UPDATE network_control SET paused=false,max_claims=3,budget=450 WHERE chain='ink'");
 await q("UPDATE campaign_control SET paused=false WHERE id=1");
 const extra=Array.from({length:10},(_,i)=>({id:2000+i,w:"0x"+(200+i).toString(16).padStart(40,"0"),chain:i<5?"optimism":"ink",ref:i===4?null:users[0][0]}));
 for(const u of extra)await q("INSERT INTO users(telegram_id,wallet,verified_wallet_at,selected_chain,referred_by) VALUES($1,$2,now(),$3,$4)",[u.id,u.w,u.chain,u.ref]);
 const queue=u=>q("SELECT gottchi_testnet_claim($1,$2,$3,1,$4) AS r",[u.id,u.w,u.chain,randomUUID()]);
 const op=await Promise.all(extra.slice(0,4).map(queue));
 assert.equal(op.filter(x=>x.rows[0].r==="queued").length,1);
 assert.equal(op.filter(x=>x.rows[0].r==="network_limit").length,3);
 assert.equal((await queue(extra[4])).rows[0].r,"queued");
 const ink=await Promise.all(extra.slice(5).map(queue));
 assert.equal(ink.filter(x=>x.rows[0].r==="queued").length,3);
 const usage=(await q("SELECT chain,used_claims,used_tokens FROM network_budget_usage ORDER BY chain")).rows;
 assert.deepEqual(usage,[{chain:"base",used_claims:"3",used_tokens:"300"},{chain:"ink",used_claims:"3",used_tokens:"450"},{chain:"optimism",used_claims:"2",used_tokens:"250"}]);
 await assert.rejects(q("UPDATE testnet_payouts SET amount=1 WHERE payout_id=$1",[job]),/immutable/);
 await assert.rejects(q("DELETE FROM testnet_payouts WHERE payout_id=$1",[job]),/preserved/);
 await assert.rejects(q("TRUNCATE testnet_payouts"),/preserved|foreign key/);
 const unused=extra.slice(0,4).find((_,i)=>op[i].rows[0].r!=="queued");
 await assert.rejects(q("INSERT INTO testnet_payouts(payout_id,telegram_id,wallet,chain,amount,referral_amount) VALUES($1,$2,$3,'optimism',1,0)",[randomUUID(),unused.id,unused.w]),/budget exhausted/);
 await q("UPDATE network_control SET paused=true WHERE chain='optimism'");
 assert.equal((await q("SELECT * FROM gottchi_lease_payout('optimism',$1,$2)",["0x"+"2".repeat(40),randomUUID()])).rowCount,0);
 await q("UPDATE network_control SET paused=false WHERE chain='optimism'");
 await q("UPDATE campaign_control SET budget=999 WHERE id=1");
 assert.equal((await q("SELECT * FROM gottchi_lease_payout('ink',$1,$2)",["0x"+"3".repeat(40),randomUUID()])).rowCount,0);
 await q("UPDATE campaign_control SET budget=1000 WHERE id=1");
 const inkLease=randomUUID(),inkJob=(await q("SELECT * FROM gottchi_lease_payout('ink',$1,$2)",["0x"+"3".repeat(40),inkLease])).rows[0];
 assert.ok(inkJob);
 await q("UPDATE network_control SET paused=true WHERE chain='ink'");
 assert.equal((await q("SELECT gottchi_prepare_payout($1,$2,$3) AS ok",[inkJob.payout_id,inkLease,"0x"+"b".repeat(64)])).rows[0].ok,false);
 await q("UPDATE network_control SET paused=true");
 console.log(JSON.stringify({mode:"isolated_network_budget_test",usage,concurrentReservations:true,immutableReservations:true,networkPauseGate:true,globalBudgetGate:true}));

 const inc=await Promise.all([1,2,3].map(()=>q("SELECT gottchi_incident('base','rpc','high',1000) AS id")));assert.equal(new Set(inc.map(r=>r.rows[0].id)).size,1);
 assert.equal((await q("SELECT gottchi_resolve_incident($1,1000) AS ok",[inc[0].rows[0].id])).rows[0].ok,true);
 assert.equal((await q("SELECT gottchi_resolve_incident($1,1000) AS ok",[inc[0].rows[0].id])).rows[0].ok,false);
 await q("UPDATE pilot_control SET starts_at=now()-interval '337 hours' WHERE id=1");
 assert.equal((await q("SELECT gottchi_pilot_open() AS ok")).rows[0].ok,false);
 const updates=await Promise.all(Array.from({length:12},()=>q("INSERT INTO telegram_updates(bot_id,update_id) VALUES(1,1) ON CONFLICT DO NOTHING RETURNING update_id")));
 assert.equal(updates.reduce((n,x)=>n+x.rowCount,0),1);
 const p=(await q("INSERT INTO sponsor_partners(name,website,active) VALUES('CI','https://example.org',true) RETURNING id")).rows[0].id;
 const c=(await q("INSERT INTO sponsored_campaigns(partner_id,chain,title,description,destination,status,starts_at,ends_at,max_views) VALUES($1,'base','CI','CI','https://example.org','active',now()-interval '1 hour',now()+interval '1 hour',2) RETURNING id",[p])).rows[0].id;
 await q("UPDATE sponsor_control SET enabled=true");
 const views=await Promise.all(users.map(([id])=>q("SELECT * FROM gottchi_sponsor_reserve($1,$2)",[id,c])));
 assert.equal(views.reduce((n,x)=>n+x.rowCount,0),2);
 await q("SELECT gottchi_sponsor_money(1000,$1,'GBP',1000,'ci_receipt')",[c]);
 const receipt=(await q("SELECT id FROM sponsor_revenue WHERE reference='ci_receipt'")).rows[0].id;
 const refunds=await Promise.all([1,2,3].map(i=>q("SELECT gottchi_sponsor_money(1000,$1,'GBP',600,$2,$3) AS r",[c,"refund_"+i,receipt])));
 assert.equal(refunds.filter(x=>x.rows[0].r==="recorded").length,1);
 // Backup rehearsal uses synthetic CI data only, never Neon or a deployed database.
 // Lock the source fixture while retaining payout evidence and historical records.
 await q("UPDATE campaign_control SET paused=true WHERE id=1");
 await q("UPDATE testnet_control SET enabled=false WHERE id=1");
 await q("UPDATE sponsor_control SET enabled=false WHERE id=1");
 await q("UPDATE pilot_control SET approved=false,starts_at=NULL WHERE id=1");
 await q("UPDATE release_control SET security_reviewed=false,staging_verified=false,reviewed_commit=NULL,approved_at=NULL WHERE id=1");
 const snapshot=async client=>{
  const {rows:tables}=await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename");
  const result={};
  for(const {tablename} of tables){
   if(!/^[a-z_][a-z0-9_]*$/.test(tablename))throw Error("Unexpected CI table name");
   result[tablename]=(await client.query('SELECT to_jsonb(t)::text AS row FROM public."'+tablename+'" t ORDER BY to_jsonb(t)::text')).rows.map(x=>x.row);
  }
  return result;
 };
 const before=await snapshot(pool);
 const docker=(args,opts={})=>execFileSync("docker",args,{maxBuffer:32*1024*1024,timeout:30000,...opts});
 const containers=docker(["ps","--filter","ancestor=postgres:18","--format","{{.ID}}"]).toString().trim().split(/\s+/).filter(Boolean);
 if(containers.length!==1||!(/^[a-f0-9]{12,64}$/).test(containers[0]))throw Error("Expected one isolated CI PostgreSQL service");
 const container=containers[0];
 const restoreName="gottchi_restore_ci_"+randomUUID().replaceAll("-","");
 // Confirm container source contains the same synthetic payout hash before dumping.
 const check=docker(["exec",container,"psql","-U","gottchi","-d","gottchi_ci","-At","-c","SELECT count(*) FROM testnet_payouts WHERE tx_hash='0x"+ "a".repeat(64)+"'"]).toString().trim();
 assert.equal(check,"1");
 const dump=docker(["exec",container,"pg_dump","-U","gottchi","-d","gottchi_ci","--format=custom","--no-owner","--no-privileges"]);
 assert.ok(dump.length>0);
 await q('CREATE DATABASE "'+restoreName+'"');
 docker(["exec","-i",container,"pg_restore","-U","gottchi","--dbname",restoreName,"--exit-on-error","--no-owner","--no-privileges"],{input:dump});
 const restoreUrl=new URL(url);restoreUrl.pathname="/"+restoreName;
 const restored=new pg.Pool({connectionString:restoreUrl.toString(),max:2});t.after(()=>restored.end());
 assert.deepEqual(await snapshot(restored),before);
 const flags=(await restored.query("SELECT c.paused,t.enabled,s.enabled AS sponsors,p.approved,r.approved_at IS NOT NULL AS release_approved,gottchi_pilot_open() AS pilot_open FROM campaign_control c CROSS JOIN testnet_control t CROSS JOIN sponsor_control s CROSS JOIN pilot_control p CROSS JOIN release_control r WHERE c.id=1 AND t.id=1 AND s.id=1 AND p.id=1 AND r.id=1")).rows[0];
 assert.deepEqual(flags,{paused:true,enabled:false,sponsors:false,approved:false,release_approved:false,pilot_open:false});
 assert.equal((await restored.query("SELECT gottchi_requeue_unsigned(1000,$1) AS ok",[job])).rows[0].ok,false);
 console.log(JSON.stringify({mode:"synthetic_ci_backup_restore",tables:Object.keys(before).length,backupBytes:dump.length,backupSHA256:createHash("sha256").update(dump).digest("hex"),payoutEvidencePreserved:true,locked:true,productionBackup:false,roleGrantsRestored:false}));

});
