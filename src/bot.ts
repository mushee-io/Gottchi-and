import { Bot } from "grammy";
import { registerUser } from "./database.js";

export function createBot(token: string) {
  const bot = new Bot(token);
  bot.command("start", async (ctx) => {
    if (ctx.chat.type !== "private" || !ctx.from || ctx.from.is_bot) return;
    await registerUser(ctx.from.id);
    await ctx.reply("Welcome to Gottchi.\n\nYour account is registered. Rewards and campaigns are not live yet.");
  });
  bot.command("help", async (ctx) => {
    if (ctx.chat.type !== "private") return;
    await ctx.reply("Use /start to register. Gottchi never asks for private keys or seed phrases.");
  });
  return bot;
}
