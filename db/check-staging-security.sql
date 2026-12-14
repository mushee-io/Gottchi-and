-- Read-only RC checks. Run on Vercel-linked Gottchi / main / connected database.
-- Select the actual DATABASE_URL login role in the editor when possible.
-- No changes to settings or records.
SELECT current_database() AS database_name, current_user AS checked_role,
 c.paused AS campaign_paused,t.enabled AS payouts_enabled,s.enabled AS sponsors_enabled,
 p.approved AS pilot_approved,p.starts_at AS pilot_start,
 r.security_reviewed,r.staging_verified,r.approved_at IS NOT NULL AS release_approved,
 gottchi_pilot_open() AS pilot_open,
 (SELECT count(*) FROM users) AS users,
 (SELECT count(*) FROM testnet_payouts) AS payout_rows,
 (SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE') AS visible_tables,
 (SELECT rolcreaterole OR rolcreatedb OR rolsuper OR rolbypassrls FROM pg_roles WHERE rolname=current_user) AS elevated_role,
 pg_has_role(current_user,(SELECT relowner FROM pg_class WHERE oid='public.users'::regclass),'MEMBER') AS owns_users,
 has_schema_privilege(current_user,'public','CREATE') AS can_create_schema_objects,
 (SELECT count(*) FROM pg_tables WHERE schemaname='public' AND (has_table_privilege(current_user,format('%I.%I',schemaname,tablename),'INSERT,UPDATE,DELETE,TRUNCATE') OR has_any_column_privilege(current_user,format('%I.%I',schemaname,tablename),'INSERT,UPDATE'))) AS writable_tables,
 (has_table_privilege(current_user,'public.release_control','INSERT,UPDATE,DELETE,TRUNCATE') OR has_any_column_privilege(current_user,'public.release_control','INSERT,UPDATE') OR has_table_privilege(current_user,'public.pilot_control','INSERT,UPDATE,DELETE,TRUNCATE') OR has_any_column_privilege(current_user,'public.pilot_control','INSERT,UPDATE')) AS can_modify_approval
FROM campaign_control c CROSS JOIN testnet_control t CROSS JOIN sponsor_control s CROSS JOIN pilot_control p CROSS JOIN release_control r
WHERE c.id=1 AND t.id=1 AND s.id=1 AND p.id=1 AND r.id=1;
