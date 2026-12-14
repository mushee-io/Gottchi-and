BEGIN;
-- statement
CREATE OR REPLACE FUNCTION gottchi_lease_payout(p_chain text,p_address text,p_lease uuid) RETURNS SETOF testnet_payouts LANGUAGE plpgsql AS $$
BEGIN
 IF p_chain NOT IN ('base','optimism','ink') OR p_address IS NULL OR p_address !~ '^0x[0-9a-f]{40}$' OR p_address='0x'||repeat('0',40) OR p_lease IS NULL THEN RETURN; END IF;
 PERFORM 1 FROM campaign_control WHERE id=1 AND NOT paused FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM testnet_control WHERE id=1 AND enabled) THEN RETURN; END IF;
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
 UPDATE testnet_payouts p SET status='broadcast',tx_hash=p_hash,updated_at=now()
 FROM users u WHERE p.payout_id=p_job AND p.worker_lease=p_lease AND p.recovery_version=1 AND p.status='processing' AND p.tx_hash IS NULL AND p.distributor_address IS NOT NULL AND u.telegram_id=p.telegram_id AND NOT u.blocked AND (p.referrer_id IS NULL OR EXISTS(SELECT 1 FROM users r WHERE r.telegram_id=p.referrer_id AND NOT r.blocked));
 RETURN FOUND;
END $$;
-- statement
CREATE OR REPLACE FUNCTION gottchi_take_payout(p_chain text) RETURNS SETOF testnet_payouts LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;
-- statement
COMMIT;
