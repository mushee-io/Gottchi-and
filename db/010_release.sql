BEGIN;
-- statement
CREATE TABLE IF NOT EXISTS release_control(id integer PRIMARY KEY CHECK(id=1),security_reviewed boolean NOT NULL DEFAULT false,staging_verified boolean NOT NULL DEFAULT false,reviewed_commit text CHECK(reviewed_commit ~ '^[0-9a-f]{40}$'),approved_at timestamptz,CHECK(approved_at IS NULL OR (security_reviewed AND staging_verified AND reviewed_commit IS NOT NULL)));
-- statement
INSERT INTO release_control(id) VALUES(1) ON CONFLICT DO NOTHING;
-- statement
CREATE OR REPLACE FUNCTION gottchi_pilot_open() RETURNS boolean LANGUAGE sql VOLATILE AS $$ SELECT coalesce((SELECT p.approved AND p.starts_at<=clock_timestamp() AND clock_timestamp()<p.starts_at+interval '336 hours' AND r.security_reviewed AND r.staging_verified AND r.approved_at IS NOT NULL AND r.reviewed_commit IS NOT NULL FROM pilot_control p CROSS JOIN release_control r WHERE p.id=1 AND r.id=1),false) $$;
-- statement
COMMIT;
