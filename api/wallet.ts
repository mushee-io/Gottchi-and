import {readFile} from "node:fs/promises";
export default {async fetch(request:Request):Promise<Response>{
 if(request.method!=="GET")return new Response("Method not allowed",{status:405,headers:{Allow:"GET"}});
 try{return new Response(await readFile("assets/wallet.html","utf8"),{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});}catch{return new Response("Unavailable",{status:503});}
}};
