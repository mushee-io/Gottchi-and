BEGIN;
-- Phase IV: default-deny network controls; apply only to a locked staging database.
-- statement
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM campaign_control WHERE id=1 AND paused) OR NOT EXISTS(SELECT 1 FROM testnet_control WHERE id=1 AND NOT enabled) OR NOT EXISTS(SELECT 1 FROM pilot_control WHERE id=1 AND NOT approved) OR NOT EXISTS(SELECT 1 FROM release_control WHERE id=1 AND approved_at IS NULL) OR gottchi_pilot_open() THEN RAISE EXCEPTION 'Locked staging required'; END IF;
END $$;
-- statement
CREATE TABLE network_control(
 chain text PRIMARY KEY CHECK(chain IN ('base','optimism','ink')),
 paused boolean NOT NULL DEFAULT true,
 max_claims integer NOT NULL DEFAULT 0 CHECK(max_claims BETWEEN 0 AND 1000000),
 budget bigint NOT NULL DEFAULT 0 CHECK(budget BETWEEN 0 AND 999999999)
);
-- statement
INSERT INTO network_control(chain) VALUES('base'),('optimism'),('ink');
-- statement
CREATE INDEX IF NOT EXISTS testnet_payouts_chain_budget_idx ON testnet_payouts(chain);
-- statement
CREATE OR REPLACE VIEW network_budget_usage AS
 SELECT n.chain,n.paused,n.max_claims,n.budget,coalesce(u.claims,0)::bigint AS used_claims,coalesce(u.tokens,0)::bigint AS used_tokens
 FROM network_control n LEFT JOIN (
 SELECT chain,count(*) AS claims,sum(amount::bigint+referral_amount)::bigint AS tokens FROM (
 SELECT chain,amount,referral_amount FROM claims UNION ALL SELECT chain,amount,referral_amount FROM testnet_payouts
 ) a GROUP BY chain
 ) u USING(chain);
-- statement
CREATE OR REPLACE FUNCTION gottchi_network_budget_ok(p_chain text,p_tokens bigint,p_claims bigint) RETURNS boolean LANGUAGE sql VOLATILE AS $$
 SELECT coalesce((
 SELECT NOT n.paused AND n.max_claims>0 AND n.budget>0 AND p_tokens>=0 AND p_claims>=0
 AND n.used_claims+p_claims<=n.max_claims AND n.used_tokens+p_tokens<=n.budget
 AND (SELECT count(*) FROM network_control)=3
 AND (SELECT sum(max_claims::bigint) FROM network_control)<=c.max_claims
 AND (SELECT sum(budget) FROM network_control)<=c.budget
 AND (SELECT count(*) FROM claims)+(SELECT count(*) FROM testnet_payouts)+p_claims<=c.max_claims
 AND (SELECT coalesce(sum(amount::bigint+referral_amount),0) FROM claims)+(SELECT coalesce(sum(amount::bigint+referral_amount),0) FROM testnet_payouts)+p_tokens<=c.budget
 FROM network_budget_usage n CROSS JOIN campaign_control c WHERE n.chain=p_chain AND c.id=1
 ),false)
$$;
-- statement
CREATE OR REPLACE FUNCTION gottchi_network_insert_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 -- Serialize reservations, including direct inserts, on the existing campaign row.
 -- A real row write also prevents stale repeatable-read snapshots from reserving concurrently.
 UPDATE campaign_control SET revision=revision WHERE id=1 AND NOT paused;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM testnet_control WHERE id=1 AND enabled) OR NOT gottchi_pilot_open() THEN RAISE EXCEPTION 'Payout reservations disabled'; END IF;
 IF NOT gottchi_network_budget_ok(NEW.chain,NEW.amount::bigint+NEW.referral_amount,1) THEN RAISE EXCEPTION 'Network or global budget exhausted'; END IF;
 RETURN NEW;
END $$;
-- statement
CREATE TRIGGER gottchi_network_insert_guard BEFORE INSERT ON testnet_payouts FOR EACH ROW EXECUTE FUNCTION gottchi_network_insert_guard();
-- statement
CREATE OR REPLACE FUNCTION gottchi_reservation_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP<>'UPDATE' THEN RAISE EXCEPTION 'Payout reservations must be preserved'; END IF;
 IF ROW(NEW.payout_id,NEW.telegram_id,NEW.wallet,NEW.chain,NEW.amount,NEW.referrer_id,NEW.referral_wallet,NEW.referral_amount,NEW.created_at)
 IS DISTINCT FROM ROW(OLD.payout_id,OLD.telegram_id,OLD.wallet,OLD.chain,OLD.amount,OLD.referrer_id,OLD.referral_wallet,OLD.referral_amount,OLD.created_at) THEN
 RAISE EXCEPTION 'Payout reservation identity and allocation are immutable';
 END IF;
 RETURN NEW;
END $$;
-- statement
CREATE TRIGGER gottchi_reservation_immutable BEFORE UPDATE OR DELETE ON testnet_payouts FOR EACH ROW EXECUTE FUNCTION gottchi_reservation_immutable();
-- statement
CREATE TRIGGER gottchi_reservation_no_truncate BEFORE TRUNCATE ON testnet_payouts FOR EACH STATEMENT EXECUTE FUNCTION gottchi_reservation_immutable();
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
 IF NOT gottchi_network_budget_ok(p_chain,cfg.amount::bigint+bonus,1) THEN RETURN 'network_limit'; END IF;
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
 IF NOT gottchi_network_budget_ok(p_chain,0,0) THEN RETURN; END IF;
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
 FROM users u WHERE p.payout_id=p_job AND p.worker_lease=p_lease AND p.recovery_version=1 AND p.status='processing' AND p.tx_hash IS NULL AND p.distributor_address IS NOT NULL AND gottchi_network_budget_ok(p.chain,0,0) AND u.telegram_id=p.telegram_id AND NOT u.blocked AND (p.referrer_id IS NULL OR EXISTS(SELECT 1 FROM users r WHERE r.telegram_id=p.referrer_id AND NOT r.blocked));
 RETURN FOUND;
END $$;
-- statement

COMMIT;
