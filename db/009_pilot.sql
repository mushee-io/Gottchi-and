BEGIN;
-- statement
CREATE TABLE IF NOT EXISTS pilot_control(id integer PRIMARY KEY CHECK(id=1),starts_at timestamptz,approved boolean NOT NULL DEFAULT false,CHECK(NOT approved OR starts_at IS NOT NULL));
-- statement
INSERT INTO pilot_control(id) VALUES(1) ON CONFLICT DO NOTHING;
-- statement
CREATE OR REPLACE FUNCTION gottchi_pilot_open() RETURNS boolean LANGUAGE sql VOLATILE AS $$ SELECT coalesce((SELECT approved AND starts_at<=clock_timestamp() AND clock_timestamp()<starts_at+interval '336 hours' FROM pilot_control WHERE id=1),false) $$;
-- statement
ALTER TABLE users ADD COLUMN IF NOT EXISTS first_verified_at timestamptz;
-- statement
ALTER TABLE testnet_payouts ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;
-- statement
CREATE OR REPLACE FUNCTION gottchi_first_proof() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF TG_OP='INSERT' THEN IF NEW.verified_wallet_at IS NOT NULL THEN NEW.first_verified_at=NEW.verified_wallet_at; END IF; ELSE IF OLD.first_verified_at IS NOT NULL THEN NEW.first_verified_at=OLD.first_verified_at; ELSIF NEW.verified_wallet_at IS NOT NULL THEN NEW.first_verified_at=NEW.verified_wallet_at; END IF; END IF; RETURN NEW; END $$;
-- statement
CREATE OR REPLACE TRIGGER gottchi_first_proof_trigger BEFORE INSERT OR UPDATE OF verified_wallet_at ON users FOR EACH ROW EXECUTE FUNCTION gottchi_first_proof();
-- statement
CREATE OR REPLACE FUNCTION gottchi_confirmed_time() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF OLD.confirmed_at IS NOT NULL THEN NEW.confirmed_at=OLD.confirmed_at; ELSIF NEW.status='confirmed' AND OLD.status<>'confirmed' THEN NEW.confirmed_at=clock_timestamp(); END IF; RETURN NEW; END $$;
-- statement
CREATE OR REPLACE TRIGGER gottchi_confirmed_time_trigger BEFORE UPDATE OF status ON testnet_payouts FOR EACH ROW EXECUTE FUNCTION gottchi_confirmed_time();
-- statement
CREATE INDEX IF NOT EXISTS pilot_user_created_idx ON users(created_at);
-- statement
CREATE INDEX IF NOT EXISTS pilot_user_proof_idx ON users(first_verified_at) WHERE first_verified_at IS NOT NULL;
-- statement
CREATE INDEX IF NOT EXISTS pilot_payout_created_idx ON testnet_payouts(created_at);
-- statement
CREATE INDEX IF NOT EXISTS pilot_payout_confirmed_idx ON testnet_payouts(confirmed_at) WHERE confirmed_at IS NOT NULL;
-- statement
CREATE TABLE IF NOT EXISTS pilot_network_health(chain text PRIMARY KEY CHECK(chain IN ('base','optimism','ink')),status text NOT NULL CHECK(status IN ('unconfigured','rpc_error','wrong_chain','contract_mismatch','paused','insufficient_funds','ready')),checked_at timestamptz NOT NULL DEFAULT now(),latency_ms integer CHECK(latency_ms BETWEEN 0 AND 120000),block_number text CHECK(block_number ~ '^[0-9]{1,30}$'));
-- statement
CREATE TABLE IF NOT EXISTS pilot_incidents(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,scope text NOT NULL CHECK(scope IN ('base','optimism','ink','telegram','database','worker','security')),code text NOT NULL CHECK(code IN ('rpc','wrong_chain','contract','funds','paused','stale_queue','delivery','security','other')),severity text NOT NULL CHECK(severity IN ('low','medium','high','critical')),opened_at timestamptz NOT NULL DEFAULT now(),last_seen_at timestamptz NOT NULL DEFAULT now(),resolved_at timestamptz,opened_by bigint,resolved_by bigint);
-- statement
CREATE UNIQUE INDEX IF NOT EXISTS pilot_open_incident_idx ON pilot_incidents(scope,code) WHERE resolved_at IS NULL;
-- statement
CREATE OR REPLACE FUNCTION gottchi_incident(p_scope text,p_code text,p_severity text,p_actor bigint DEFAULT NULL) RETURNS bigint LANGUAGE plpgsql AS $$ DECLARE n bigint; BEGIN INSERT INTO pilot_incidents(scope,code,severity,opened_by) VALUES(p_scope,p_code,p_severity,p_actor) ON CONFLICT(scope,code) WHERE resolved_at IS NULL DO UPDATE SET last_seen_at=now(),severity=CASE WHEN array_position(ARRAY['low','medium','high','critical'],excluded.severity)>array_position(ARRAY['low','medium','high','critical'],pilot_incidents.severity) THEN excluded.severity ELSE pilot_incidents.severity END RETURNING id INTO n; IF p_actor IS NOT NULL THEN INSERT INTO admin_audit(actor,action,detail) VALUES(p_actor,'pilot_incident',jsonb_build_object('id',n,'code',p_code)); END IF; RETURN n; END $$;
-- statement
CREATE OR REPLACE FUNCTION gottchi_resolve_incident(p_id bigint,p_actor bigint) RETURNS boolean LANGUAGE plpgsql AS $$ BEGIN UPDATE pilot_incidents SET resolved_at=now(),resolved_by=p_actor WHERE id=p_id AND resolved_at IS NULL; IF NOT FOUND THEN RETURN false; END IF; INSERT INTO admin_audit(actor,action,detail) VALUES(p_actor,'pilot_incident_resolved',jsonb_build_object('id',p_id)); RETURN true; END $$;
-- statement
CREATE OR REPLACE VIEW pilot_daily AS SELECT d.n AS day, p.starts_at+d.n*interval '24 hours' AS starts_at,p.starts_at+(d.n+1)*interval '24 hours' AS ends_at,
 (SELECT count(*) FROM users u WHERE u.created_at>=p.starts_at+d.n*interval '24 hours' AND u.created_at<p.starts_at+(d.n+1)*interval '24 hours') AS signups,
 (SELECT count(*) FROM users u WHERE u.referred_by IS NOT NULL AND u.created_at>=p.starts_at+d.n*interval '24 hours' AND u.created_at<p.starts_at+(d.n+1)*interval '24 hours') AS referred_signups,
 (SELECT count(*) FROM users u WHERE u.first_verified_at>=p.starts_at+d.n*interval '24 hours' AND u.first_verified_at<p.starts_at+(d.n+1)*interval '24 hours') AS first_proofs,
 (SELECT count(*) FROM testnet_payouts q WHERE q.created_at>=p.starts_at+d.n*interval '24 hours' AND q.created_at<p.starts_at+(d.n+1)*interval '24 hours') AS claims,
 (SELECT count(*) FROM testnet_payouts q WHERE q.confirmed_at>=p.starts_at+d.n*interval '24 hours' AND q.confirmed_at<p.starts_at+(d.n+1)*interval '24 hours') AS confirmations,
 (SELECT count(*) FROM testnet_payouts q WHERE q.referrer_id IS NOT NULL AND q.confirmed_at>=p.starts_at+d.n*interval '24 hours' AND q.confirmed_at<p.starts_at+(d.n+1)*interval '24 hours') AS rewarded_referrals,
 (SELECT coalesce(sum(q.amount::bigint),0) FROM testnet_payouts q WHERE q.confirmed_at>=p.starts_at+d.n*interval '24 hours' AND q.confirmed_at<p.starts_at+(d.n+1)*interval '24 hours') AS claimant_tokens,
 (SELECT coalesce(sum(q.referral_amount::bigint/2),0) FROM testnet_payouts q WHERE q.confirmed_at>=p.starts_at+d.n*interval '24 hours' AND q.confirmed_at<p.starts_at+(d.n+1)*interval '24 hours') AS burned_tokens
 FROM pilot_control p CROSS JOIN generate_series(0,13) d(n) WHERE p.id=1 AND p.starts_at IS NOT NULL;
-- statement
CREATE OR REPLACE VIEW pilot_queue AS SELECT c.chain, count(q.payout_id) FILTER(WHERE q.status='queued') AS queued,count(q.payout_id) FILTER(WHERE q.status IN ('processing','broadcast')) AS inflight,count(q.payout_id) FILTER(WHERE q.status='review') AS review,count(q.payout_id) FILTER(WHERE q.status IN ('queued','processing','broadcast') AND q.updated_at<now()-interval '10 minutes') AS stale,count(q.payout_id) FILTER(WHERE q.status='confirmed') AS confirmed,round(avg(extract(epoch FROM q.confirmed_at-q.created_at)) FILTER(WHERE q.confirmed_at IS NOT NULL)) AS avg_confirmation_seconds FROM (VALUES('base'),('optimism'),('ink')) c(chain) LEFT JOIN testnet_payouts q ON q.chain=c.chain GROUP BY c.chain;
-- statement
CREATE OR REPLACE FUNCTION gottchi_testnet_claim(p_id bigint,p_wallet text,p_chain text,p_revision integer,p_payout uuid) RETURNS text LANGUAGE plpgsql AS $$
DECLARE cfg campaign_control%ROWTYPE; usr users%ROWTYPE; used bigint; qty bigint; ref bigint; refwallet text; bonus integer;
BEGIN
 SELECT * INTO cfg FROM campaign_control WHERE id=1 FOR UPDATE;
 IF NOT FOUND OR cfg.paused OR NOT EXISTS(SELECT 1 FROM testnet_control WHERE id=1 AND enabled) THEN RETURN 'paused'; END IF;
 IF NOT gottchi_pilot_open() THEN RETURN 'pilot_closed'; END IF;
 IF cfg.revision<>p_revision THEN RETURN 'changed'; END IF;
 IF jsonb_array_length(cfg.tasks)=0 THEN RETURN 'tasks_required'; END IF;
 IF p_chain NOT IN ('base','optimism','ink') THEN RETURN 'unsupported'; END IF;
 SELECT * INTO usr FROM users WHERE telegram_id=p_id FOR UPDATE;
 IF NOT FOUND OR usr.blocked THEN RETURN 'restricted'; END IF;
 IF EXISTS(SELECT 1 FROM claims WHERE telegram_id=p_id OR wallet=p_wallet) OR EXISTS(SELECT 1 FROM testnet_payouts WHERE telegram_id=p_id OR wallet=p_wallet) THEN RETURN 'already_claimed'; END IF;
 IF usr.verified_wallet_at IS NULL OR usr.wallet IS DISTINCT FROM p_wallet OR usr.selected_chain IS DISTINCT FROM p_chain THEN RETURN 'wallet_required'; END IF;
 SELECT telegram_id,wallet INTO ref,refwallet FROM users WHERE telegram_id=usr.referred_by AND NOT blocked AND verified_wallet_at IS NOT NULL AND wallet IS NOT NULL;
 IF cfg.referral_amount>0 AND usr.referred_by IS NOT NULL AND ref IS NULL THEN RETURN 'referrer_unverified'; END IF;
 bonus:=CASE WHEN ref IS NULL THEN 0 ELSE cfg.referral_amount END;
 IF bonus=0 THEN ref:=NULL;refwallet:=NULL; END IF;
 SELECT count(*),coalesce(sum(amount::bigint+referral_amount),0) INTO qty,used FROM (SELECT amount,referral_amount FROM claims UNION ALL SELECT amount,referral_amount FROM testnet_payouts) a;
 IF qty>=cfg.max_claims OR used+cfg.amount+bonus>cfg.budget THEN RETURN 'limit'; END IF;
 INSERT INTO testnet_payouts(payout_id,telegram_id,wallet,chain,amount,referrer_id,referral_wallet,referral_amount) VALUES(p_payout,p_id,p_wallet,p_chain,cfg.amount,ref,refwallet,bonus) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN 'duplicate'; END IF; RETURN 'queued';
END $$;
-- statement
CREATE OR REPLACE FUNCTION gottchi_lease_payout(p_chain text,p_address text,p_lease uuid) RETURNS SETOF testnet_payouts LANGUAGE plpgsql AS $$
BEGIN
 IF p_chain NOT IN ('base','optimism','ink') OR p_address IS NULL OR p_address !~ '^0x[0-9a-f]{40}$' OR p_address='0x'||repeat('0',40) OR p_lease IS NULL THEN RETURN; END IF;
 PERFORM 1 FROM campaign_control WHERE id=1 AND NOT paused FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM testnet_control WHERE id=1 AND enabled) THEN RETURN; END IF;
 IF NOT gottchi_pilot_open() THEN RETURN; END IF;
 IF EXISTS(SELECT 1 FROM testnet_payouts WHERE chain=p_chain AND status IN ('processing','broadcast','review')) THEN RETURN; END IF;
 RETURN QUERY UPDATE testnet_payouts SET status='processing',distributor_address=p_address,recovery_version=1,worker_lease=p_lease,updated_at=now()
 WHERE payout_id=(SELECT p.payout_id FROM testnet_payouts p JOIN users u ON u.telegram_id=p.telegram_id LEFT JOIN users r ON r.telegram_id=p.referrer_id WHERE p.chain=p_chain AND p.status='queued' AND p.tx_hash IS NULL AND NOT u.blocked AND (p.referrer_id IS NULL OR NOT r.blocked) ORDER BY p.created_at,p.payout_id LIMIT 1 FOR UPDATE OF p SKIP LOCKED) RETURNING *;
END $$;
-- statement
CREATE OR REPLACE FUNCTION gottchi_prepare_payout(p_job uuid,p_lease uuid,p_hash text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
 IF p_lease IS NULL OR p_hash IS NULL OR p_hash !~ '^0x[0-9a-f]{64}$' THEN RETURN false; END IF;
 PERFORM 1 FROM campaign_control WHERE id=1 AND NOT paused FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM testnet_control WHERE id=1 AND enabled) THEN RETURN false; END IF;
 IF NOT gottchi_pilot_open() THEN RETURN false; END IF;
 UPDATE testnet_payouts p SET status='broadcast',tx_hash=p_hash,updated_at=now()
 FROM users u WHERE p.payout_id=p_job AND p.worker_lease=p_lease AND p.recovery_version=1 AND p.status='processing' AND p.tx_hash IS NULL AND p.distributor_address IS NOT NULL AND u.telegram_id=p.telegram_id AND NOT u.blocked AND (p.referrer_id IS NULL OR EXISTS(SELECT 1 FROM users r WHERE r.telegram_id=p.referrer_id AND NOT r.blocked));
 RETURN FOUND;
END $$;
-- statement
COMMIT;
