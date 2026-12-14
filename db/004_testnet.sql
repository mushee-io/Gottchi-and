BEGIN;
-- statement
ALTER TABLE users ADD COLUMN IF NOT EXISTS verified_wallet_at timestamptz;
-- statement
CREATE TABLE IF NOT EXISTS wallet_challenges (telegram_id bigint PRIMARY KEY REFERENCES users(telegram_id),wallet text NOT NULL,message text NOT NULL,expires_at timestamptz NOT NULL);
-- statement
CREATE TABLE IF NOT EXISTS testnet_control (id integer PRIMARY KEY CHECK(id=1),enabled boolean NOT NULL DEFAULT false);
-- statement
INSERT INTO testnet_control(id) VALUES(1) ON CONFLICT DO NOTHING;
-- statement
CREATE TABLE IF NOT EXISTS testnet_payouts (
 payout_id uuid PRIMARY KEY, telegram_id bigint NOT NULL UNIQUE REFERENCES users(telegram_id),
 wallet text NOT NULL UNIQUE CHECK(wallet ~ '^0x[0-9a-f]{40}$'),chain text NOT NULL CHECK(chain IN ('base','optimism','ink')),
 amount integer NOT NULL CHECK(amount>0),referrer_id bigint REFERENCES users(telegram_id),referral_wallet text,referral_amount integer NOT NULL DEFAULT 0 CHECK(referral_amount>=0 AND referral_amount%2=0),
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','processing','broadcast','confirmed','review')),
 tx_hash text,error_code text,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK((referrer_id IS NULL AND referral_wallet IS NULL AND referral_amount=0) OR (referrer_id IS NOT NULL AND referral_wallet IS NOT NULL AND referral_wallet ~ '^0x[0-9a-f]{40}$' AND referral_amount>0)),CHECK(referrer_id IS NULL OR referrer_id<>telegram_id));
-- statement
CREATE INDEX IF NOT EXISTS testnet_queue_idx ON testnet_payouts(chain,status,created_at);
-- statement
CREATE OR REPLACE FUNCTION gottchi_verified_wallet(p_id bigint,p_wallet text,p_message text) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE ch wallet_challenges%ROWTYPE;
BEGIN
 PERFORM 1 FROM users WHERE telegram_id=p_id AND NOT blocked FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM claims WHERE telegram_id=p_id) OR EXISTS(SELECT 1 FROM testnet_payouts WHERE telegram_id=p_id) THEN RETURN false; END IF;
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
CREATE OR REPLACE FUNCTION gottchi_testnet_claim(p_id bigint,p_wallet text,p_chain text,p_revision integer,p_payout uuid) RETURNS text LANGUAGE plpgsql AS $$
DECLARE cfg campaign_control%ROWTYPE; usr users%ROWTYPE; used bigint; qty bigint; ref bigint; refwallet text; bonus integer;
BEGIN
 SELECT * INTO cfg FROM campaign_control WHERE id=1 FOR UPDATE;
 IF NOT FOUND OR cfg.paused OR NOT EXISTS(SELECT 1 FROM testnet_control WHERE id=1 AND enabled) THEN RETURN 'paused'; END IF;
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
CREATE OR REPLACE FUNCTION gottchi_chain(p_id bigint,p_chain text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
 IF p_chain NOT IN ('base','optimism','ink') THEN RETURN false; END IF;
 PERFORM 1 FROM users WHERE telegram_id=p_id AND NOT blocked FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM claims WHERE telegram_id=p_id) OR EXISTS(SELECT 1 FROM testnet_payouts WHERE telegram_id=p_id) THEN RETURN false; END IF;
 UPDATE users SET selected_chain=p_chain WHERE telegram_id=p_id; RETURN true;
END $$;
-- statement
CREATE OR REPLACE FUNCTION gottchi_take_payout(p_chain text) RETURNS SETOF testnet_payouts LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM campaign_control WHERE id=1 AND NOT paused FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM testnet_control WHERE id=1 AND enabled) THEN RETURN; END IF;
 IF EXISTS(SELECT 1 FROM testnet_payouts WHERE chain=p_chain AND status IN ('processing','broadcast','review')) THEN RETURN; END IF;
 RETURN QUERY UPDATE testnet_payouts SET status='processing',updated_at=now() WHERE payout_id=(SELECT p.payout_id FROM testnet_payouts p JOIN users u ON u.telegram_id=p.telegram_id LEFT JOIN users r ON r.telegram_id=p.referrer_id WHERE p.chain=p_chain AND p.status='queued' AND NOT u.blocked AND (p.referrer_id IS NULL OR NOT r.blocked) ORDER BY p.created_at,p.payout_id LIMIT 1 FOR UPDATE OF p SKIP LOCKED) RETURNING *;
END $$;
-- statement
COMMIT;
