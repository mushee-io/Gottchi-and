# Phase II — isolated worker and manual reconciliation
Status: preparation only. No public testnet transactions, funding, bot registration, deployment receipts or actual contract addresses exist for this milestone. Keep existing web backend and Neon database intact. All payout switches remain off. Vercel-managed Neon permissions and independent review remain pending.

## Isolation
Use a dedicated Node 22 local process or future private container with unprivileged OS user, read-only checkout, no incoming ports, restricted network egress to the selected HTTPS RPC providers and no shared Vercel credentials. The new deployment receipt monitor needs no database, private keys or Telegram credentials. Copy config/readonly-worker.env.example into a private local environment file outside the repository. Do not enable any existing supervisor, worker, pilot monitor or notifier. This is a configuration template, not a provisioned host or enforced network policy.
Future payout worker, only after separate human approval: distinct operator per chain, a dedicated least-privilege DB role (never owner or release/pilot editor), single worker per chain, operator secret only in that chain's isolated host, no deployer/admin secret or bot token. Monitor and notifier on separate identities. Require verified contracts and receipts before preparing those hosts. No automation or cron has been installed.

## Deployment records
Use config/deployment-record.example.json as an empty record for Base Sepolia, OP Sepolia and Ink Sepolia. Populate only after separately authorised paused deployment. Record the exact source commit (check out that commit for verification), compiler string, approved supply, chain ID, public role addresses and deployed addresses, and the three original transaction hashes. Preserve original receipts and explorer verification independently. No seed phrases, RPC secrets, signed transaction bytes or personal user data in records. Store an immutable copy of every evidence report in access-controlled storage; do not overwrite prior reports. The monitor checks compiler equality, exact creation/funding inputs, sender, destination, created addresses, sequential nonces and block ordering, matching Transfer event, canonical receipt block, minimum confirmations, current exact runtime code and paused configuration/full treasury. It cannot prove checkout provenance from a record's SHA alone or prove L1 finality; independently cross-check both. Verify at least two independent RPC/explorer sources before approval.

## Read-only observation
Run npm ci in a reviewed checkout. With locked staging environment loaded and no credentials in the record:
node scripts/deployment-receipt-monitor.mjs base /path/to/deployment-record.json
Repeat for optimism and ink. Exit code nonzero on missing/invalid evidence or incomplete verification. No signing, sending, funding, DB writes or scheduled polling. A blank template is intentionally invalid for verification. Public RPC endpoints may rate-limit. No live test has been performed because there are no deployed addresses/hashes. A successful report is evidence of initial paused configuration only, not permission to launch.

## Recovery decision table
- not_observed: receipt not returned; could be pending, dropped, wrong provider or never broadcast. Preserve hash, inspect explorer and independent RPC, check sender nonce and existing contract/processed state. Never infer safe retry.
- rpc_unavailable: leave state unchanged, check network/provider, compare independent RPC; do not write or rebroadcast.
- confirming: wait and re-check manually, no re-submission.
- reorg_or_inconsistent: freeze affected chain, preserve old/new block evidence and investigate; confirmations are not L1 finality.
- reverted: preserve receipt and tx hash, inspect revert and balances, require human reconciliation before any new transaction.
- confirmed_success: receipt success alone is not deployment or payout proof. Require exact calldata, addresses, expected logs and runtime state; for payouts use existing payout ID and Paid event reconciliation with authorized worker later.
- review or mismatch: stop chain; do not overwrite tx hash, clear signed jobs, reset nonce, rerun deployment, unpause, or grant approval. If incident requires changing switches or on-chain pause, obtain separate authorisation; none performed here.

If a future payout worker times out after signing: durable tx hash is persisted before broadcast; treat any saved hash as potentially broadcast. Preserve the payout ID, distributor, lease, tx hash and evidence; reconcile on-chain processed(id), canonical receipts and event contents. Only the existing human-reviewed unsigned recovery procedure can consider an aged unsigned job while paused; never use it on a hash-bearing job. Do not run any recovery SQL now. Verify release state and roles before any pilot approval.
