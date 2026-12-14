BEGIN;
-- statement
CREATE TABLE IF NOT EXISTS campaign_control (
 id integer PRIMARY KEY CHECK(id=1),
 paused boolean NOT NULL DEFAULT true,
 revision integer NOT NULL DEFAULT 1,
 amount integer NOT NULL DEFAULT 100 CHECK(amount BETWEEN 1 AND 1000000),
 referral_amount integer NOT NULL DEFAULT 50 CHECK(referral_amount BETWEEN 0 AND 1000000 AND referral_amount % 2=0),
 max_claims integer NOT NULL DEFAULT 1000 CHECK(max_claims BETWEEN 1 AND 1000000),
 budget bigint NOT NULL DEFAULT 150000 CHECK(budget BETWEEN 1 AND 1000000000000),
 tasks jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(tasks)='array' AND jsonb_array_length(tasks)<=10)
);
-- statement
INSERT INTO campaign_control(id) VALUES(1) ON CONFLICT DO NOTHING;
-- statement
ALTER TABLE users ADD COLUMN IF NOT EXISTS blocked boolean NOT NULL DEFAULT false;
-- statement
CREATE TABLE IF NOT EXISTS admin_audit (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor bigint NOT NULL, action text NOT NULL, detail jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now());
-- statement
CREATE TABLE IF NOT EXISTS fraud_flags (telegram_id bigint REFERENCES users(telegram_id), reason text NOT NULL, hits integer NOT NULL DEFAULT 1, reviewed boolean NOT NULL DEFAULT false, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(telegram_id,reason));
-- statement
CREATE TABLE IF NOT EXISTS rate_limits (telegram_id bigint PRIMARY KEY, minute timestamptz NOT NULL, hits integer NOT NULL CHECK(hits BETWEEN 1 AND 31));
-- statement
CREATE INDEX IF NOT EXISTS claims_referrer_idx ON claims(referrer_id);
-- statement
CREATE OR REPLACE FUNCTION gottchi_claim(p_id bigint,p_wallet text,p_chain text,p_revision integer) RETURNS text LANGUAGE plpgsql AS $$
DECLARE cfg campaign_control%ROWTYPE; usr users%ROWTYPE; used bigint; qty bigint; ref bigint; bonus integer;
BEGIN
 SELECT * INTO cfg FROM campaign_control WHERE id=1 FOR UPDATE;
 IF NOT FOUND OR cfg.paused THEN RETURN 'paused'; END IF;
 IF cfg.revision<>p_revision THEN RETURN 'changed'; END IF;
 IF jsonb_array_length(cfg.tasks)=0 THEN RETURN 'tasks_required'; END IF;
 SELECT * INTO usr FROM users WHERE telegram_id=p_id FOR UPDATE;
 IF NOT FOUND OR usr.blocked THEN RETURN 'restricted'; END IF;
 IF EXISTS(SELECT 1 FROM claims WHERE telegram_id=p_id) THEN RETURN 'already_claimed'; END IF;
 IF usr.wallet IS NULL OR usr.wallet IS DISTINCT FROM p_wallet OR usr.selected_chain IS DISTINCT FROM p_chain THEN RETURN 'changed'; END IF;
 SELECT telegram_id INTO ref FROM users WHERE telegram_id=usr.referred_by AND NOT blocked;
 bonus:=CASE WHEN ref IS NULL THEN 0 ELSE cfg.referral_amount END;
 SELECT count(*),coalesce(sum(amount::bigint+referral_amount),0) INTO qty,used FROM claims;
 IF qty>=cfg.max_claims OR used+cfg.amount+bonus>cfg.budget THEN RETURN 'limit'; END IF;
 INSERT INTO claims(telegram_id,wallet,chain,amount,referrer_id,referral_amount) VALUES(p_id,p_wallet,p_chain,cfg.amount,ref,bonus) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN 'duplicate'; END IF;
 RETURN 'ok';
END $$;
-- statement
CREATE OR REPLACE FUNCTION gottchi_wallet(p_id bigint,p_wallet text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM users WHERE telegram_id=p_id AND NOT blocked FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM claims WHERE telegram_id=p_id) THEN RETURN false; END IF;
 IF p_wallet !~ '^0x[0-9a-f]{40}$' OR p_wallet='0x'||repeat('0',40) THEN RETURN false; END IF;
 BEGIN
 UPDATE users SET wallet=p_wallet,awaiting_wallet=false WHERE telegram_id=p_id;
 EXCEPTION WHEN unique_violation THEN
 INSERT INTO fraud_flags(telegram_id,reason) VALUES(p_id,'duplicate_wallet') ON CONFLICT(telegram_id,reason) DO UPDATE SET hits=least(fraud_flags.hits::bigint+1,2147483647)::integer,reviewed=false,updated_at=now();
 RETURN false;
 END;
 RETURN true;
END $$;
-- statement
CREATE OR REPLACE FUNCTION gottchi_chain(p_id bigint,p_chain text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
 IF p_chain NOT IN ('base','optimism','ink','verychain') THEN RETURN false; END IF;
 PERFORM 1 FROM users WHERE telegram_id=p_id AND NOT blocked FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM claims WHERE telegram_id=p_id) THEN RETURN false; END IF;
 UPDATE users SET selected_chain=p_chain WHERE telegram_id=p_id; RETURN true;
END $$;
-- statement
CREATE OR REPLACE FUNCTION gottchi_moderate(p_actor bigint,p_id bigint,p_block boolean) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM campaign_control WHERE id=1 FOR UPDATE;
 UPDATE users SET blocked=p_block WHERE telegram_id=p_id;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO admin_audit(actor,action,detail) VALUES(p_actor,CASE WHEN p_block THEN 'block' ELSE 'unblock' END,jsonb_build_object('target',p_id::text));
 RETURN true;
END $$;
-- statement
COMMIT;
