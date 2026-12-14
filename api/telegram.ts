import { webhookCallback } from "grammy";
import { createBot } from "../src/bot.js";
import { required } from "../src/config.js";
import { validWebhookSecret } from "../src/security/webhook.js";

let handle: ((request: Request) => Promise<Response>) | undefined;
export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== "POST") return new Response("Method not allowed", {status:405,headers:{Allow:"POST"}});
    try {
      if (!validWebhookSecret(request.headers.get("x-telegram-bot-api-secret-token"), required("TELEGRAM_WEBHOOK_SECRET"))) {
        return new Response("Unauthorized", {status:401});
      }
      if (!request.headers.get("content-type")?.includes("application/json")) return new Response("Unsupported media type", {status:415});
      handle ??= webhookCallback(createBot(required("BOT_TOKEN")), "std/http", {timeoutMilliseconds: 20000});
      return await handle(request);
    } catch {
      console.error("Gottchi webhook processing failed");
      return new Response("Temporary failure", {status:503});
    }
  }
};
