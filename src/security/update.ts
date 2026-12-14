export const MAX_UPDATE_BYTES=65536;
export async function readUpdate(request:Request):Promise<{text:string;id:number}>{
 const length=request.headers.get("content-length");if(length&&(!/^\d+$/.test(length)||Number(length)>MAX_UPDATE_BYTES))throw new RangeError("Body too large");
 if(!request.body)throw Error("Missing body");
 const reader=request.body.getReader();const chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_UPDATE_BYTES){await reader.cancel();throw new RangeError("Body too large");}chunks.push(value);}}finally{reader.releaseLock();}
 const text=new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks));
 const value=JSON.parse(text);if(!value||typeof value!=="object"||!Number.isSafeInteger(value.update_id)||value.update_id<0)throw Error("Invalid update");
 return {text,id:value.update_id};
}
