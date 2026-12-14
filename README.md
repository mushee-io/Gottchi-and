# Gottchi — 1.0.0 release candidate
Native Telegram airdrop bot, test tokens only: Base Sepolia, OP Sepolia and Ink Sepolia. No mainnet support. BotFather deferred; all services disabled by default. Current entry point: [Release candidate runbook](docs/V1.0-release.md). Prior milestone docs are historical, not current configuration authority.
 
## Validate
`npm ci`, `npm run check`, `npm test`, `npm run contracts:compile`, `npm run contracts:test`. CI additionally runs isolated PostgreSQL concurrency checks and both dependency audits. Do not execute the CI database test against a live database.
 
## Prepare staging
Apply db/001 through db/010 in order to a dedicated database. Set GOTTCHI_STAGE=staging and GOTTCHI_MODE=disabled. Keep switches off. Use `npm run release:check -- bot --database` to check config and DB permissions without printing credentials. `npm run release:smoke` tests the configured staging origin, without calling Telegram or authorising a payout. See runbook for environment isolation and launch checklist.
 
## History
[V0.5 contracts](docs/V0.5-testnet.md) · [V0.6 finalisation](docs/V0.6-finalisation.md) · [V0.7 sponsors](docs/V0.7-sponsors.md) · [V0.8 security](docs/V0.8-security.md) · [V0.9 pilot](docs/V0.9-pilot.md).
