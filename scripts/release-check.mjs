import {configIssues,releaseVersion} from "../src/release-rules.mjs";
import {neon} from "@neondatabase/serverless";
const role=process.argv[2]??"bot",issues=configIssues(process.env,role);
if(process.argv.includes("--database")&&!issues.length){
 try{const sql=neon(process.env.DATABASE_URL);
 const [r]=await sql`SELECT r.security_reviewed,r.staging_verified,r.approved_at IS NOT NULL AS approved,c.paused,t.enabled,s.enabled AS sponsors,p.approved AS pilot_approved,ro.rolsuper OR ro.rolcreaterole OR ro.rolcreatedb OR ro.rolbypassrls AS elevated,(SELECT pg_has_role(current_user,relowner,'MEMBER') FROM pg_class WHERE oid='public.users'::regclass) AS owns_users,has_table_privilege(current_user,'public.release_control','UPDATE') OR has_table_privilege(current_user,'public.release_control','INSERT') OR has_table_privilege(current_user,'public.release_control','DELETE') OR has_table_privilege(current_user,'public.pilot_control','UPDATE') OR has_table_privilege(current_user,'public.pilot_control','INSERT') OR has_table_privilege(current_user,'public.pilot_control','DELETE') AS can_approve FROM release_control r CROSS JOIN pilot_control p CROSS JOIN campaign_control c CROSS JOIN testnet_control t CROSS JOIN sponsor_control s JOIN pg_roles ro ON ro.rolname=current_user WHERE r.id=1 AND p.id=1 AND c.id=1 AND t.id=1 AND s.id=1`;
 if(!r)issues.push("CONTROL_ROWS_MISSING");else{
 if(r.elevated||r.owns_users||r.can_approve)issues.push("DATABASE_ROLE_TOO_PRIVILEGED");
 if(r.sponsors)issues.push("DATABASE_SPONSORS_ENABLED");
 if(process.env.GOTTCHI_STAGE==="staging"&&(!r.paused||r.enabled||r.pilot_approved||r.approved))issues.push("STAGING_DATABASE_NOT_LOCKED");
 if(process.env.GOTTCHI_STAGE==="pilot"&&(!r.security_reviewed||!r.staging_verified||!r.approved))issues.push("RELEASE_NOT_APPROVED");
 }
 }catch{issues.push("DATABASE_CHECK_FAILED");}
}
console.log(JSON.stringify({release:releaseVersion,role,mode:process.argv.includes("--database")?"configuration_and_read_only_database":"configuration_only",passed:issues.length===0,issues},null,2));if(issues.length)process.exitCode=1;
