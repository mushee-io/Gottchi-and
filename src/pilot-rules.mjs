export const pilotChains=Object.freeze(["base","optimism","ink"]);
export const scopes=Object.freeze([...pilotChains,"telegram","database","worker","security"]);
export const codes=Object.freeze(["rpc","wrong_chain","contract","funds","paused","stale_queue","delivery","security","other"]);
export const severities=Object.freeze(["low","medium","high","critical"]);
export function parseIncident(text){const [scope,code,severity,...rest]=String(text).trim().split(/\s+/);return !rest.length&&scopes.includes(scope)&&codes.includes(code)&&severities.includes(severity)?{scope,code,severity}:null;}
export function pilotPhase(start,approved,now=Date.now()){const s=Date.parse(String(start));if(!Number.isFinite(s))return "unscheduled";if(now>=s+14*86400000)return "ended";if(!approved)return "unapproved";return now<s?"scheduled":"active";}
export function healthState({expectedId,actualId,contractsMatch,paused,gas,treasury,minGas,minTreasury}){if(expectedId!==actualId)return "wrong_chain";if(!contractsMatch)return "contract_mismatch";if(paused)return "paused";if(gas<minGas||treasury<minTreasury)return "insufficient_funds";return "ready";}
export function safeRpc(value){try{const u=new URL(String(value));return u.protocol==="https:"&&!u.username&&!u.password&&!u.hash?u.href:null;}catch{return null;}}
