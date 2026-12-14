import { neon } from "@neondatabase/serverless";
import { required } from "./config.js";

function sql() { return neon(required("DATABASE_URL")); }

export async function registerUser(telegramId: number): Promise<void> {
  if (!Number.isSafeInteger(telegramId) || telegramId <= 0) throw new Error("Invalid Telegram ID");
  await sql()`INSERT INTO users (telegram_id) VALUES (${String(telegramId)}::bigint)
    ON CONFLICT (telegram_id) DO NOTHING`;
}

export async function checkDatabase(): Promise<void> {
  await sql()`SELECT telegram_id FROM users LIMIT 0`;
}
