import {createHash,randomBytes} from "node:crypto";
import {mkdir,readdir,writeFile} from "node:fs/promises";
import path from "node:path";
import type {SdrKey} from "./sdr-owners.ts";

// An explicit stop applies to this HubSpot person, across queue owners.
// Never infer it from a pause, notes, a no-show or a declined meeting.
const folder=(contactId:string)=>path.join(process.env.SDR_WORKSPACE_DIR||"/app/data/workspace","contact-stops",
 createHash("sha256").update("contact:"+contactId).digest("hex"));
const valid=/^[a-f0-9]{32}$/;
export async function getStop(contactId:string):Promise<string>{
 if(!contactId)return "";
 const files=await readdir(folder(contactId)).catch(e=>{if(e.code==="ENOENT")return [] as string[];throw e});
 const names=new Set(files);
 return files.filter(name=>valid.test(name)&&!names.has(name+".cleared")).sort().at(-1)??"";
}
export async function addStop(contactId:string,actor:SdrKey|"manager"){
 if(!/^[1-9]\d*$/.test(contactId))throw Error("Invalid person");
 const current=await getStop(contactId);
 if(current)return current;
 const key=randomBytes(16).toString("hex");
 const dir=folder(contactId);
 await mkdir(dir,{recursive:true,mode:0o700});
 await writeFile(path.join(dir,key),JSON.stringify({actor,at:Date.now()}),{flag:"wx",mode:0o600});
 return key;
}
// Append a separate receipt. An old tab cannot release a later stop.
export async function releaseStop(contactId:string,key:string){
 if(!valid.test(key)||key!==await getStop(contactId))return false;
 try{
   await writeFile(path.join(folder(contactId),key+".cleared"),JSON.stringify({actor:"manager",at:Date.now(),permissionVerified:true}),{flag:"wx",mode:0o600});
   return !(await getStop(contactId));
 }catch(error){
   if((error as NodeJS.ErrnoException).code==="EEXIST")return false;
   throw error;
 }
}
