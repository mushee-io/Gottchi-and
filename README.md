# Gottchi V0.3 — Telegram demo
Native chat bot with user menu, configurable Telegram tasks, wallet and network selection, simulated claims and referrals, and private /admin control centre. No token transfers, real burns or blockchain calls. One lifetime demo claim per wallet and user. Do not expose this as a production financial product.

## Setup and deferred registration
Run db/001_init.sql, db/002_bot.sql, db/003_admin.sql in order on the dedicated test database. npm install, npm run check, npm test. Use a reviewed lockfile before deployment. Configure BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, DATABASE_URL, ADMIN_TELEGRAM_IDS (comma-separated numeric IDs, no spaces required) privately in Vercel; WEBHOOK_URL is needed locally for the registration script. Never commit credentials. Create the dedicated test bot later, upload the approved avatar and use npm run webhook:register. Verify /api/health, webhook 401 without secret, /start and callback queries. Bot must be an administrator in each configured task chat for reliable membership checks.

## Private admin
/admin opens metrics, flags, pause and resume controls. /campaign 100 50 1000 150000 sets demo claim, total referral allocation (even), max lifetime claims and total budget including burns. /settask 1 @community https://t.me/community Community sets required task, /removetask 1 removes it. Up to 10 slots. Changes pause claims automatically. /block ID and /unblock ID moderate users; /review ID clears open review flags. Admin users are protected against blocking. No public web admin is exposed. Campaign starts paused; configure tasks and use confirmed Resume only after verifying membership access. Existing claims count toward caps. Budget changes do not erase historical records. Referral allocation is split 50/50; blocked referrers are not credited on new claims. Admin writes are audited.

## Security and limitations
Atomic database campaign lock enforces caps, pause, revision and moderation. Per-account 30/minute fixed-window limit, unique wallets and claims, duplicate-wallet flags. Flags are not proof of fraud. Wallet syntax only, not ownership. Live membership rechecked at claim. No payout queue, signed wallet proofs, treasury, actual testnet contract integration, independent security review or production compliance yet. Before public testing establish privacy notice, retention/deletion process, least privilege database credentials, dependency lockfile and end-to-end integration tests. Use dummy wallets until ownership proof is implemented.

## V0.4 — Base, Optimism and Ink only
Apply db/004_testnet.sql. Testnet queue is disabled by default, campaign remains paused. No mainnet or Verychain integration. Wallet proof uses an expiring personal_sign challenge and /proof (EOA only; smart contract wallets not supported). Never sign transactions or approvals for verification. Existing demo claims are not converted to payouts. Testnet ledger is separate; history shows payout status. Admin metrics still show legacy demo totals until upgraded. Compile contracts/GottchiTest.sol with the current pinned Solidity compiler (0.8.39 as of V0.8) and OpenZeppelin 5.4.0; deploy and fund separately on each testnet only after tests/review. Operator key must be isolated from the bot; use dedicated testnet-only keys and minimal balances. Configure verified RPC and token/distributor addresses per worker invocation. Confirm each chain ID; no automatic deployment or sending occurs. Enable the database testnet_control switch and GOTTCHI_MODE=testnet only after approval, then configure tasks and resume. Run npm run testnet:worker -- base (or optimism/ink) manually with TESTNET_WORKER_ENABLED=true. One job per run; repeat to reconcile receipt. Uncertain broadcast/review blocks new payouts on that network; never blindly retry. Preserve job ID and verify the original contract Paid event before manual recovery. Pause contract separately in emergency; in-flight transactions cannot be recalled. No automated scheduler, contract deployment, live transactions, public beta or audit yet.

## V0.5 — contract validation
See [V0.5 testnet guide](docs/V0.5-testnet.md). Contract deployment starts paused. No testnet transfers are enabled by this update.

## V0.6 — Bot finalisation
See [V0.6 guide](docs/V0.6-finalisation.md). No payout or notification services enabled by default.

## V0.7 — Sponsorship infrastructure
See [V0.7 guide](docs/V0.7-sponsors.md). Sponsored discovery defaults off; revenue ledger is manual and does not collect money.

## V0.8 — security and deployment preparation
See [V0.8 security guide](docs/V0.8-security.md). All live services remain disabled.

## V0.9 — Testnet readiness
See [14-day testnet runbook](docs/V0.9-pilot.md). Pilot approval, scheduling, hosting and real testnet deployment remain external. All live switches remain disabled.
