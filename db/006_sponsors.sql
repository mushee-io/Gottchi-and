BEGIN;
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
COMMIT;
