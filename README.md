# Gottchi — Telegram bot

Milestone 1 only: secure native Telegram webhook, private-chat /start, PostgreSQL registration and health checks. No token, referral, or payout features enabled.

## Setup
1. Create a dedicated test bot with [@BotFather](https://t.me/BotFather). Set display name Gottchi and upload the approved monochrome avatar from the project owner.
2. Create a Neon database; run `db/001_init.sql` in its SQL editor.
3. Import this repository into Vercel (Other framework; root directory "."). Use Node.js 22. Add the variables from .env.example directly in Vercel, never to GitHub. Generate a webhook secret locally with `openssl rand -hex 32`.
4. Install dependencies (`npm install`), run `npm run check` and `npm test`. Commit a reviewed lockfile before public launch.
5. Deploy and check /api/health (HTTP 200 with database ok). Ensure the webhook endpoint is reachable by Telegram without deployment login, but authenticated by its secret header.
6. Locally set BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET and WEBHOOK_URL (full HTTPS URL ending /api/telegram), then run `npm run webhook:register`. This replaces the webhook of the specified bot; use a dedicated test bot.
7. In Telegram send /start twice. Verify the same Telegram ID appears once in the users table. Send an unauthenticated POST to the webhook; expect HTTP 401. Confirm Telegram webhook status via getWebhookInfo.

## Notes
Only Telegram numeric user IDs are persisted at this stage. No usernames, wallet addresses or credentials are collected. Registration is idempotent; duplicate Telegram delivery may still result in a repeated greeting. Health checks reveal no secrets. Use a separate test bot/database before production. All credentials stay in environment variables. No public launch until acceptance checks pass.
