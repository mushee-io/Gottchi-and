# Gottchi — native Telegram bot (demo)
Version 0.2.0. Onboarding, dashboard, tasks, wallets, network selection, referrals, simulated claims and history. No private keys, no actual blockchain transactions or token distribution. All demo amounts are illustrative (100 claim, 50 referral allocation split 25/25). One demo claim per account and wallet. Real campaigns, ownership proofs, admin controls, treasury, payout queue and on-chain distribution belong to subsequent testnet work.

## Local checks
Run npm install, npm run check, npm test. Pure rules tests can run without dependencies via npm run test:offline. Install a reviewed lockfile before launch.

## Database
Run db/001_init.sql then db/002_bot.sql on a dedicated test database. SQL claim insertion and unique constraints protect duplicate claims. Wallet format is checked, not ownership. Membership is rechecked at claim time, fails closed, and requires the bot to be an administrator in both configured Telegram chats. Referrals are attributed only on first registration. No actual burn is performed. Keep Telegram IDs and wallet links private; publish a privacy policy and implement data retention before public beta.

## Connect later
Create a separate test bot in BotFather when ready and use the approved logo. Configure all variables in .env.example in Vercel, never commit credentials. COMMUNITY_CHAT_ID and ANNOUNCEMENT_CHAT_ID must point to the real configured chats. Set URLs to https://t.me/ links. Generate TELEGRAM_WEBHOOK_SECRET with openssl rand -hex 32. Import repository into Vercel as Other framework, Node 22. Check /api/health. Set WEBHOOK_URL to the full /api/telegram HTTPS endpoint and run npm run webhook:register locally (replaces that test bot's webhook). Check /start, /tasks, /wallet, /claim, /invite, /history using two test accounts. Verify invalid secret gets 401. Do not use real wallets for demos.
