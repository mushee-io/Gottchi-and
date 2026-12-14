export const pilotChains:readonly string[];
export const scopes:readonly string[];
export const codes:readonly string[];
export const severities:readonly string[];
export function parseIncident(text:unknown):{scope:string;code:string;severity:string}|null;
export function pilotPhase(start:unknown,approved:boolean,now?:number):string;
export function healthState(x:{expectedId:number;actualId:number;contractsMatch:boolean;paused:boolean;gas:bigint;treasury:bigint;minGas:bigint;minTreasury:bigint}):string;
export function safeRpc(value:unknown):string|null;
