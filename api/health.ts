import {releaseVersion} from "../src/release-rules.mjs";
import { checkDatabase } from "../src/database.js";
export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== "GET") return new Response("Method not allowed", {status:405,headers:{Allow:"GET"}});
    try {
      await checkDatabase();
      return Response.json({status:"ok",database:"ok",release:releaseVersion},{headers:{"Cache-Control":"no-store"}});
    } catch {
      return Response.json({status:"unavailable"},{status:503,headers:{"Cache-Control":"no-store"}});
    }
  }
};
