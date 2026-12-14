-- Gottchi V1.0 RC fresh staging installation.
-- Run only in the intended fresh database with the owner account in Neon SQL Editor.
-- Does not enable Telegram, sponsorships, or token distributions.
BEGIN;
DO $guard$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('users','claims','campaign_control','testnet_payouts','release_control','pilot_control')) THEN
 RAISE EXCEPTION 'Gottchi tables already exist; stop and inspect before migrating';
 END IF;
END $guard$;
-- Migration 001_init
CREATE TABLE IF NOT EXISTS users (
  telegram_id BIGINT PRIMARY KEY CHECK (telegram_id > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);


-- Migration 002_bot
ALTER TABLE users ADD COLUMN IF NOT EXISTS referred_by BIGINT REFERENCES users(telegram_id);
ALTER TABLE users ADD COLUMN IF NOT EXISTS wallet TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS awaiting_wallet BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS users_wallet_unique ON users (lower(wallet)) WHERE wallet IS NOT NULL;
CREATE TABLE IF NOT EXISTS claims (
 telegram_id BIGINT PRIMARY KEY REFERENCES users(telegram_id),
 wallet TEXT NOT NULL UNIQUE,
 chain TEXT NOT NULL CHECK (chain IN ('base','optimism','ink','verychain')),
 amount INTEGER NOT NULL CHECK (amount > 0),
 referrer_id BIGINT REFERENCES users(telegram_id),
 referral_amount INTEGER NOT NULL CHECK (referral_amount >= 0 AND referral_amount % 2 = 0),
 status TEXT NOT NULL DEFAULT 'simulated' CHECK (status = 'simulated'),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 CHECK (referrer_id IS NULL OR referrer_id <> telegram_id),
 CHECK (referrer_id IS NOT NULL OR referral_amount = 0)
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS selected_chain TEXT NOT NULL DEFAULT 'base';


-- Migration 003_admin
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


-- Migration 004_testnet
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


-- Migration 005_finalise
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


-- Migration 006_sponsors
-- statement
CREATE TABLE IF NOT EXISTS sponsor_control(id integer PRIMARY KEY CHECK(id=1),enabled boolean NOT NULL DEFAULT false);
-- statement
INSERT INTO sponsor_control(id) VALUES(1) ON CONFLICT DO NOTHING;
-- statement
CREATE TABLE IF NOT EXISTS sponsor_partners(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,name text NOT NULL CHECK(char_length(name) BETWEEN 1 AND 80),website text NOT NULL CHECK(website ~ '^https://'),active boolean NOT NULL DEFAULT false,created_at timestamptz NOT NULL DEFAULT now());
-- statement
CREATE TABLE IF NOT EXISTS sponsored_campaigns(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,partner_id bigint NOT NULL REFERENCES sponsor_partners(id),chain text NOT NULL CHECK(chain IN ('base','optimism','ink')),title text NOT NULL CHECK(char_length(title) BETWEEN 1 AND 100),description text NOT NULL CHECK(char_length(description) BETWEEN 1 AND 400),destination text NOT NULL CHECK(destination ~ '^https://'),status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','paused','closed')),starts_at timestamptz NOT NULL,ends_at timestamptz NOT NULL,max_views integer NOT NULL CHECK(max_views BETWEEN 1 AND 1000000),created_at timestamptz NOT NULL DEFAULT now(),CHECK(ends_at>starts_at));
-- statement
CREATE TABLE IF NOT EXISTS sponsor_events(campaign_id bigint NOT NULL REFERENCES sponsored_campaigns(id),telegram_id bigint NOT NULL REFERENCES users(telegram_id),kind text NOT NULL CHECK(kind IN ('view_reserved','view','interest')),created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(campaign_id,telegram_id,kind));
-- statement
CREATE INDEX IF NOT EXISTS sponsor_events_campaign_kind_idx ON sponsor_events(campaign_id,kind);
-- statement
CREATE TABLE IF NOT EXISTS sponsor_revenue(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,campaign_id bigint NOT NULL REFERENCES sponsored_campaigns(id),currency text NOT NULL CHECK(currency IN ('GBP','USD','EUR')),minor_units bigint NOT NULL CHECK(minor_units BETWEEN 1 AND 100000000000),reference text NOT NULL UNIQUE CHECK(char_length(reference) BETWEEN 1 AND 80),kind text NOT NULL CHECK(kind IN ('receipt','refund')),original_id bigint REFERENCES sponsor_revenue(id),recorded_by bigint NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),CHECK((kind='receipt' AND original_id IS NULL) OR (kind='refund' AND original_id IS NOT NULL)));
-- statement
CREATE OR REPLACE FUNCTION gottchi_sponsor_reserve(p_user bigint,p_campaign bigint) RETURNS SETOF sponsored_campaigns LANGUAGE plpgsql AS $$
DECLARE c sponsored_campaigns%ROWTYPE;
BEGIN
 PERFORM 1 FROM sponsor_control WHERE id=1 AND enabled FOR UPDATE;
 IF NOT FOUND THEN RETURN; END IF;
 SELECT * INTO c FROM sponsored_campaigns WHERE id=p_campaign AND status='active' AND starts_at<=now() AND ends_at>now() FOR UPDATE;
 IF NOT FOUND THEN RETURN; END IF;
 IF NOT EXISTS(SELECT 1 FROM sponsor_partners WHERE id=c.partner_id AND active) OR NOT EXISTS(SELECT 1 FROM users WHERE telegram_id=p_user AND NOT blocked AND selected_chain=c.chain) THEN RETURN; END IF;
 IF NOT EXISTS(SELECT 1 FROM sponsor_events WHERE campaign_id=p_campaign AND telegram_id=p_user AND kind='view_reserved') THEN
 IF (SELECT count(*) FROM sponsor_events WHERE campaign_id=p_campaign AND kind='view_reserved')>=c.max_views THEN RETURN; END IF;
 INSERT INTO sponsor_events(campaign_id,telegram_id,kind) VALUES(p_campaign,p_user,'view_reserved') ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEXT c;
END $$;
-- statement
CREATE OR REPLACE FUNCTION gottchi_sponsor_event(p_user bigint,p_campaign bigint,p_kind text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
 IF p_kind NOT IN ('view','interest') THEN RETURN false; END IF;
 PERFORM 1 FROM sponsor_control WHERE id=1 AND enabled FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM 1 FROM sponsored_campaigns c JOIN sponsor_partners p ON p.id=c.partner_id JOIN users u ON u.telegram_id=p_user WHERE c.id=p_campaign AND c.status='active' AND p.active AND NOT u.blocked AND u.selected_chain=c.chain AND c.starts_at<=now() AND c.ends_at>now();
 IF NOT FOUND THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM sponsor_events WHERE campaign_id=p_campaign AND telegram_id=p_user AND kind=CASE WHEN p_kind='view' THEN 'view_reserved' ELSE 'view' END) THEN RETURN false; END IF;
 INSERT INTO sponsor_events(campaign_id,telegram_id,kind) VALUES(p_campaign,p_user,p_kind) ON CONFLICT DO NOTHING;
 RETURN true;
END $$;
-- statement
CREATE OR REPLACE FUNCTION gottchi_sponsor_money(p_actor bigint,p_campaign bigint,p_currency text,p_minor bigint,p_ref text,p_original bigint DEFAULT NULL) RETURNS text LANGUAGE plpgsql AS $$
DECLARE orig sponsor_revenue%ROWTYPE; entry_id bigint;
BEGIN
 IF p_minor<=0 OR p_minor>100000000000 OR p_currency NOT IN ('GBP','USD','EUR') THEN RETURN 'invalid'; END IF;
 IF p_original IS NOT NULL THEN
 SELECT * INTO orig FROM sponsor_revenue WHERE id=p_original AND kind='receipt' FOR UPDATE;
 IF NOT FOUND OR orig.campaign_id<>p_campaign OR orig.currency<>p_currency THEN RETURN 'invalid_original'; END IF;
 IF (SELECT coalesce(sum(minor_units),0) FROM sponsor_revenue WHERE original_id=p_original)+p_minor>orig.minor_units THEN RETURN 'refund_limit'; END IF;
 END IF;
 INSERT INTO sponsor_revenue(campaign_id,currency,minor_units,reference,kind,original_id,recorded_by) VALUES(p_campaign,p_currency,p_minor,p_ref,CASE WHEN p_original IS NULL THEN 'receipt' ELSE 'refund' END,p_original,p_actor) ON CONFLICT(reference) DO NOTHING RETURNING id INTO entry_id;
 IF entry_id IS NULL THEN RETURN 'duplicate_reference'; END IF;
 INSERT INTO admin_audit(actor,action,detail) VALUES(p_actor,'sponsor_ledger',jsonb_build_object('entry_id',entry_id,'campaign_id',p_campaign));
 RETURN 'recorded';
END $$;
-- statement


-- Migration 007_security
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


-- Migration 008_atomic_payout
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


-- Migration 009_pilot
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


-- Migration 010_release
-- statement
CREATE TABLE IF NOT EXISTS release_control(id integer PRIMARY KEY CHECK(id=1),security_reviewed boolean NOT NULL DEFAULT false,staging_verified boolean NOT NULL DEFAULT false,reviewed_commit text CHECK(reviewed_commit ~ '^[0-9a-f]{40}$'),approved_at timestamptz,CHECK(approved_at IS NULL OR (security_reviewed AND staging_verified AND reviewed_commit IS NOT NULL)));
-- statement
INSERT INTO release_control(id) VALUES(1) ON CONFLICT DO NOTHING;
-- statement
CREATE OR REPLACE FUNCTION gottchi_pilot_open() RETURNS boolean LANGUAGE sql VOLATILE AS $$ SELECT coalesce((SELECT p.approved AND p.starts_at<=clock_timestamp() AND clock_timestamp()<p.starts_at+interval '336 hours' AND r.security_reviewed AND r.staging_verified AND r.approved_at IS NOT NULL AND r.reviewed_commit IS NOT NULL FROM pilot_control p CROSS JOIN release_control r WHERE p.id=1 AND r.id=1),false) $$;
-- statement

DO $verify$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM campaign_control WHERE id=1 AND paused) OR NOT EXISTS(SELECT 1 FROM testnet_control WHERE id=1 AND NOT enabled) OR NOT EXISTS(SELECT 1 FROM sponsor_control WHERE id=1 AND NOT enabled) OR gottchi_pilot_open() THEN
 RAISE EXCEPTION 'Staging safety gate failed';
 END IF;
END $verify$;
COMMIT;
SELECT 'Gottchi staging schema installed' AS result, (SELECT count(*) FROM users) AS users, (SELECT paused FROM campaign_control WHERE id=1) AS paused, (SELECT enabled FROM testnet_control WHERE id=1) AS payouts_enabled;
