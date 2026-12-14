import { campaign } from "../src/database.js";
export default {async fetch(request:Request):Promise<Response>{
 const headers={"Cache-Control":"no-store"};
 if(request.method!=="GET")return new Response("Method not allowed",{status:405,headers:{...headers,Allow:"GET"}});
 try{const c=await campaign();
 const tasks=Array.isArray(c.tasks)?c.tasks.filter(t=>typeof t.name==="string"&&typeof t.url==="string"&&/^https:\/\/t\.me\/[A-Za-z0-9_+/-]+$/.test(t.url)).slice(0,10).map(t=>({name:t.name.slice(0,100),url:t.url})):[];
 return Response.json({status:"preview",amount:c.amount,referral:c.referral_amount,tasks,claimsEnabled:false},{headers});
 }catch{return Response.json({status:"unavailable",claimsEnabled:false},{status:503,headers});}
}};
