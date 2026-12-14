BEGIN;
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
COMMIT;
