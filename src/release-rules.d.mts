export const releaseVersion:string;
export const stages:readonly string[];
export function stageAllowed(env:NodeJS.ProcessEnv):boolean;
export function payoutAllowed(env:NodeJS.ProcessEnv):boolean;
export function safeEndpoint(value:unknown,path:string):string|null;
export function configIssues(env:NodeJS.ProcessEnv,role:string):string[];
