BEGIN;
-- statement
ALTER TABLE testnet_payouts ADD COLUMN IF NOT EXISTS distributor_address text;
-- statement
CREATE TABLE IF NOT EXISTS payout_notifications (
 payout_id uuid NOT NULL REFERENCES testnet_payouts(payout_id), recipient bigint NOT NULL REFERENCES users(telegram_id),
 kind text NOT NULL CHECK(kind IN ('claim_confirmed','referral_confirmed','claim_review')),
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sending','sent','review')),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(payout_id,recipient,kind));
-- statement
CREATE INDEX IF NOT EXISTS payout_notifications_status_idx ON payout_notifications(status,created_at);
-- statement
CREATE OR REPLACE FUNCTION gottchi_notice() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status IS DISTINCT FROM OLD.status THEN
 IF NEW.status='confirmed' THEN
 INSERT INTO payout_notifications(payout_id,recipient,kind) VALUES(NEW.payout_id,NEW.telegram_id,'claim_confirmed') ON CONFLICT DO NOTHING;
 IF NEW.referrer_id IS NOT NULL AND NEW.referral_amount>0 THEN
 INSERT INTO payout_notifications(payout_id,recipient,kind) VALUES(NEW.payout_id,NEW.referrer_id,'referral_confirmed') ON CONFLICT DO NOTHING;
 END IF;
 ELSIF NEW.status='review' THEN
 INSERT INTO payout_notifications(payout_id,recipient,kind) VALUES(NEW.payout_id,NEW.telegram_id,'claim_review') ON CONFLICT DO NOTHING;
 END IF;
 END IF;
 RETURN NEW;
END $$;
-- statement
CREATE OR REPLACE TRIGGER gottchi_payout_notice AFTER UPDATE OF status ON testnet_payouts FOR EACH ROW EXECUTE FUNCTION gottchi_notice();
-- statement
CREATE OR REPLACE FUNCTION gottchi_take_notice() RETURNS SETOF payout_notifications LANGUAGE plpgsql AS $$
BEGIN
 RETURN QUERY UPDATE payout_notifications SET status='sending',updated_at=now()
 WHERE (payout_id,recipient,kind)=(SELECT n.payout_id,n.recipient,n.kind FROM payout_notifications n WHERE n.status='queued' ORDER BY n.created_at,n.payout_id,n.recipient,n.kind LIMIT 1 FOR UPDATE SKIP LOCKED)
 RETURNING *;
END $$;
-- statement
CREATE OR REPLACE FUNCTION gottchi_verified_wallet(p_id bigint,p_wallet text,p_message text) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE ch wallet_challenges%ROWTYPE;
BEGIN
 PERFORM 1 FROM campaign_control WHERE id=1 FOR UPDATE;
 PERFORM 1 FROM users WHERE telegram_id=p_id AND NOT blocked FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM claims WHERE telegram_id=p_id) OR EXISTS(SELECT 1 FROM testnet_payouts WHERE telegram_id=p_id) OR EXISTS(SELECT 1 FROM testnet_payouts WHERE referrer_id=p_id AND status<>'confirmed') THEN RETURN false; END IF;
 SELECT * INTO ch FROM wallet_challenges WHERE telegram_id=p_id FOR UPDATE;
 IF NOT FOUND OR ch.wallet<>p_wallet OR ch.message<>p_message OR ch.expires_at<=clock_timestamp() OR p_wallet !~ '^0x[0-9a-f]{40}$' OR p_wallet='0x'||repeat('0',40) THEN RETURN false; END IF;
 BEGIN
 UPDATE users SET wallet=p_wallet,verified_wallet_at=now(),awaiting_wallet=false WHERE telegram_id=p_id;
 EXCEPTION WHEN unique_violation THEN
 INSERT INTO fraud_flags(telegram_id,reason) VALUES(p_id,'duplicate_wallet') ON CONFLICT(telegram_id,reason) DO UPDATE SET hits=least(fraud_flags.hits::bigint+1,2147483647)::integer,reviewed=false,updated_at=now();
 RETURN false;
 END;
 DELETE FROM wallet_challenges WHERE telegram_id=p_id; RETURN true;
END $$;
-- statement
COMMIT;
