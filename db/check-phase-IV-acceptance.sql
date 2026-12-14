-- Read-only Phase IV acceptance check, after migration 011 on an isolated staging DB.
-- Run using the actual web runtime role; no approval or database mutation.
SELECT
 (SELECT count(*) FROM network_control) AS network_rows,
 (SELECT count(*) FROM network_control WHERE paused AND max_claims=0 AND budget=0) AS locked_zero_networks,
 (SELECT count(*) FROM network_budget_usage WHERE used_claims<>0 OR used_tokens<>0) AS networks_with_reservations,
 (SELECT count(*) FROM pg_trigger WHERE tgrelid='public.testnet_payouts'::regclass AND NOT tgisinternal AND tgenabled IN ('O','A') AND tgname IN ('gottchi_network_insert_guard','gottchi_reservation_immutable','gottchi_reservation_no_truncate')) AS enabled_budget_triggers,
 (has_table_privilege(current_user,'public.network_control','INSERT,UPDATE,DELETE,TRUNCATE') OR has_any_column_privilege(current_user,'public.network_control','INSERT,UPDATE') OR pg_has_role(current_user,(SELECT relowner FROM pg_class WHERE oid='public.network_control'::regclass),'MEMBER')) AS can_change_network_limits,
 (has_table_privilege(current_user,'public.testnet_payouts','INSERT,UPDATE,DELETE,TRUNCATE') OR has_any_column_privilege(current_user,'public.testnet_payouts','INSERT,UPDATE')) AS can_write_payouts,
 c.paused AS campaign_paused,t.enabled AS payouts_enabled,s.enabled AS sponsors_enabled,p.approved AS pilot_approved,r.approved_at IS NOT NULL AS release_approved,gottchi_pilot_open() AS pilot_open
 FROM campaign_control c CROSS JOIN testnet_control t CROSS JOIN sponsor_control s CROSS JOIN pilot_control p CROSS JOIN release_control r
 WHERE c.id=1 AND t.id=1 AND s.id=1 AND p.id=1 AND r.id=1;
