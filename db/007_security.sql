BEGIN;
-- statement
ALTER TABLE testnet_payouts ADD COLUMN IF NOT EXISTS recovery_version integer NOT NULL DEFAULT 0;
-- statement
ALTER TABLE testnet_payouts ADD COLUMN IF NOT EXISTS worker_lease uuid;
-- statement
CREATE UNIQUE INDEX IF NOT EXISTS testnet_one_inflight_chain ON testnet_payouts(chain) WHERE status IN ('processing','broadcast','review');
-- statement
CREATE INDEX IF NOT EXISTS testnet_referrer_status_idx ON testnet_payouts(referrer_id,status) WHERE referrer_id IS NOT NULL;
-- statement
CREATE INDEX IF NOT EXISTS sponsor_revenue_original_idx ON sponsor_revenue(original_id) WHERE original_id IS NOT NULL;
-- statement
CREATE TABLE IF NOT EXISTS telegram_updates(bot_id bigint NOT NULL,update_id bigint NOT NULL,status text NOT NULL DEFAULT 'processing' CHECK(status IN ('processing','done','review')),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(bot_id,update_id));
-- statement
CREATE INDEX IF NOT EXISTS telegram_updates_age_idx ON telegram_updates(updated_at);
-- statement
CREATE OR REPLACE FUNCTION gottchi_requeue_unsigned(p_actor bigint,p_job uuid) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM campaign_control WHERE id=1 AND paused FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE testnet_payouts SET status='queued',worker_lease=NULL,distributor_address=NULL,error_code=NULL,updated_at=now() WHERE payout_id=p_job AND recovery_version=1 AND tx_hash IS NULL AND status IN ('processing','review') AND updated_at<now()-interval '5 minutes';
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO admin_audit(actor,action,detail) VALUES(p_actor,'unsigned_payout_requeue',jsonb_build_object('payout_id',p_job));
 RETURN true;
END $$;
-- statement
CREATE OR REPLACE FUNCTION gottchi_wallet(p_id bigint,p_wallet text) RETURNS boolean LANGUAGE plpgsql AS $$ BEGIN RETURN false; END $$;
-- statement
CREATE OR REPLACE FUNCTION gottchi_claim(p_id bigint,p_wallet text,p_chain text,p_revision integer) RETURNS text LANGUAGE plpgsql AS $$ BEGIN RETURN 'legacy_disabled'; END $$;
-- statement
COMMIT;
