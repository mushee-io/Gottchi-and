import {releaseVersion} from "../src/release-rules.mjs";
import { checkDatabase } from "../src/database.js";
export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== "GET") return new Response("Method not allowed", {status:405,headers:{Allow:"GET"}});
    try {
      await checkDatabase();
      return Response.json({status:"ok",database:"ok",release:releaseVersion},{headers:{"Cache-Control":"no-store"}});
    } catch (error) {
      // Never log credentials, connection strings, SQL text or raw error messages.
      const err = error as {code?: unknown};
      const code = typeof err?.code === "string" && /^[0-9A-Z]{5}$/.test(err.code) ? err.code : "unknown";
      const reason = !process.env.DATABASE_URL?.trim() ? "missing_database_url" : code === "28P01" || code === "28000" ? "database_authentication" : code === "42501" ? "database_permissions" : code === "42P01" || code === "42703" ? "database_schema" : "database_check_failed";
      console.error("Gottchi health:", reason, "code:", code);
      return Response.json({status:"unavailable"},{status:503,headers:{"Cache-Control":"no-store"}});
    }
  }
};
