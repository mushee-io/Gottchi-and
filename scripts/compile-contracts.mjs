import solc from "solc";
import {readFileSync,mkdirSync,writeFileSync} from "node:fs";
import {fileURLToPath,pathToFileURL} from "node:url";
import path from "node:path";
const root=fileURLToPath(new URL("../",import.meta.url));
export function compile(){
 const name="contracts/GottchiTest.sol";
 const input={language:"Solidity",sources:{[name]:{content:readFileSync(path.join(root,name),"utf8")}},settings:{optimizer:{enabled:true,runs:200},evmVersion:"paris",outputSelection:{"*":{"*":["abi","evm.bytecode.object","evm.deployedBytecode.object","evm.deployedBytecode.immutableReferences"]}}}};
 const output=JSON.parse(solc.compile(JSON.stringify(input),{import:p=>{
  if(!p.startsWith("@openzeppelin/contracts/")||p.split("/").includes(".."))return {error:"Import not allowed"};
  try{return {contents:readFileSync(path.join(root,"node_modules",p),"utf8")};}catch{return {error:"Dependency import missing: "+p};}
 }}));
 const errors=(output.errors??[]).filter(e=>e.severity==="error");
 if(errors.length)throw Error(errors.map(e=>e.formattedMessage).join("\n"));
 return Object.fromEntries(["GottchiTestToken","GottchiDistributor"].map(n=>{const c=output.contracts[name][n];return [n,{contractName:n,abi:c.abi,bytecode:"0x"+c.evm.bytecode.object,deployedBytecode:"0x"+c.evm.deployedBytecode.object,immutableReferences:c.evm.deployedBytecode.immutableReferences??{},compiler:solc.version()}];}));
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 const out=compile();const dir=path.join(root,"artifacts");mkdirSync(dir,{recursive:true});
 for(const [name,data] of Object.entries(out))writeFileSync(path.join(dir,name+".json"),JSON.stringify(data,null,2)+"\n");
 console.log("Compiled "+Object.keys(out).join(", ")+" with "+solc.version());
}
