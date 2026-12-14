-- Phase V migration 011 preflight. Read-only. Run against the intended isolated clone as owner.
-- This is not proof of database identity, backup integrity or exact schema version.
SELECT current_database() AS database_name,current_user AS checked_role,
 to_regclass('public.network_control') IS NULL AND to_regclass('public.network_budget_usage') IS NULL AS migration_objects_absent,
 to_regprocedure('public.gottchi_network_budget_ok(text,bigint,bigint)') IS NULL AS budget_function_absent,
 to_regprocedure('public.gottchi_pilot_open()') IS NOT NULL AS pilot_function_present,
 c.paused AS campaign_paused,t.enabled AS payouts_enabled,s.enabled AS sponsors_enabled,
 p.approved AS pilot_approved,p.starts_at IS NULL AS pilot_unscheduled,
 NOT r.security_reviewed AND NOT r.staging_verified AND r.approved_at IS NULL AND r.reviewed_commit IS NULL AS release_unapproved,
 NOT gottchi_pilot_open() AS pilot_closed,
 (SELECT count(*) FROM users) AS users,
 (SELECT count(*) FROM claims) AS legacy_claims,
 (SELECT count(*) FROM testnet_payouts) AS payout_reservations,
 (SELECT count(*) FROM pg_trigger WHERE tgrelid='public.testnet_payouts'::regclass AND NOT tgisinternal AND tgname IN ('gottchi_network_insert_guard','gottchi_reservation_immutable','gottchi_reservation_no_truncate')) AS existing_budget_triggers
FROM campaign_control c CROSS JOIN testnet_control t CROSS JOIN sponsor_control s CROSS JOIN pilot_control p CROSS JOIN release_control r
WHERE c.id=1 AND t.id=1 AND s.id=1 AND p.id=1 AND r.id=1;
