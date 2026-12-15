import {createCipheriv,createDecipheriv,createHmac,randomBytes} from "node:crypto";

// Domain-separated keys bind each encrypted value to its purpose and record.
// The storage master already protects the workspace's OAuth grants.
function key(context:string){
  const raw=process.env.GOOGLE_TOKEN_ENCRYPTION_KEY?.trim()||"";
  const master=Buffer.from(raw,/^[a-f0-9]{64}$/i.test(raw)?"hex":"base64");
  if(master.length!==32 || !context || process.env.DEMO_MODE==="true")throw Error("Secure workspace storage unavailable");
  return createHmac("sha256",master).update("workspace-sealed-v1\0"+context).digest();
}

export function sealWorkspace(context:string,value:unknown){
  const iv=randomBytes(12), cipher=createCipheriv("aes-256-gcm",key(context),iv);
  const data=Buffer.concat([cipher.update(JSON.stringify(value),"utf8"),cipher.final()]);
  return [iv,cipher.getAuthTag(),data].map(part=>part.toString("base64url")).join(".");
}

export function openWorkspace(context:string,value:string):unknown{
  const [iv,tag,data,extra]=value.split(".").map(x=>Buffer.from(x,"base64url"));
  if(iv.length!==12||tag?.length!==16||!data?.length||extra)throw Error("Invalid workspace data");
  const cipher=createDecipheriv("aes-256-gcm",key(context),iv);
  cipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([cipher.update(data),cipher.final()]).toString("utf8"));
}
