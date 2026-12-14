# Phase II — isolated execution and recovery (staging only)
No services launched by this change. BotFather deferred, payouts disabled, no mainnet or Verychain. No database credentials, private keys, hosting or contract addresses have been provisioned. Current Vercel-managed Neon role and independent review remain release blockers.

## Isolated host design
Use a separate Node 22 process/host for each network (base, optimism, ink). Copy config/worker-staging.env.example outside Git; do not start workers in staging. Keep the web and Telegram deployments free of keys. A future worker gets only its network's operator key, RPC and scoped DB role, never owner or deployer keys or BOT_TOKEN. The monitor uses separate RPC/read credentials; the existing pilot-monitor writes network/incident rows and must remain disabled until approved. The new evidence script needs no DB or signer. Use encrypted secret injection and restrict filesystem/network access; no automatic restarts or cron yet. Future activation requires approved pilot, restricted-role verification and separately approved service flags. No provider or paid hosting selected.

## Deployment evidence
Copy config/testnet-evidence.example.json to a protected local file. Leave placeholders null until separately authorized deployment; no supply assumed. Fill sourceCommit with reviewed checkout SHA and actual public addresses, supply, and three transaction hashes. Preserve receipts in an access-controlled append-only record with timestamp, chain ID, source/compiler, confirmation counts and code hashes; never store keys or personal Telegram identifiers. With network RPC configured locally, run node scripts/testnet-evidence.mjs verify base /path/to/evidence.json (repeat optimism/ink). It validates receipt canonicality and minimum two confirmations, expected constructor and funding calldata, sender, addresses, sequential nonces, exact runtime code and paused initial funded treasury. The source SHA is caller-supplied, not cryptographic proof of checkout; compare independently. Two L2 confirmations are not L1 finality. Confirm through a second provider/explorer and record finality before release approval.

## Read-only monitoring and recovery
Run node scripts/testnet-evidence.mjs observe base 0xHASH (repeat for supported network). Only public RPC receipt, canonical block and head reads. It cannot prove that a successful receipt belongs to a payout; compare recipient, distributor, payout ID, amount, referral and burn against expected Paid event and processed flag before recording any outcome. Never publish payout identifiers or wallet associations. No automatic database update, rebroadcast, replacement, cancellation or retry.

- Missing receipt/RPC error: preserve hash, inspect independent RPC and explorer, compare operator nonce; absence is not proof of nonbroadcast.
- Noncanonical block or too few confirmations: hold, recheck canonical chain and finality; no mutation.
- Reverted receipt or event mismatch: manual incident, preserve records and pause; do not rerun deployment or payout.
- Signed hash persisted but broadcast uncertain: keep hash and lease, inspect receipt and processed flag, no automatic resubmission.
- Unsigned stale job: inspect logs and prove no signed hash; owner-approved requeue only under existing paused recovery rules, never in this milestone.
- Any suspected compromise: stop scheduler/worker if present, disable service flags through authorized dashboard, escalate for separately authorized on-chain pause if necessary. Preserve evidence; rotate credentials privately after investigation. Do not erase payout records or reset signed jobs.

No recovery action here changes chain state. Use the existing pilot release runbook before any future activation.
