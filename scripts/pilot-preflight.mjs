import {probeAll} from "./pilot-probe.mjs";
const rows=await probeAll();console.log(JSON.stringify({mode:"read_only",networks:rows},null,2));
if(rows.some(x=>!["ready","paused"].includes(x.status)))process.exitCode=1;
