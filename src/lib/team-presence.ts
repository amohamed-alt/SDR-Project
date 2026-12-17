import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { openWorkspace, sealWorkspace } from "./workspace-sealed.ts";

export const areas = ["Command Center","Worklist","Outreach","Performance","Team","Assign","Simulation"] as const;
export type Area = typeof areas[number];
type Identity = {label:string; role:"Guest"|"Manager"|"Viewer"|"SDR"; sessionId:string};
type Visit = Pick<Identity,"label"|"role"> & {
  day:string; first:number; last:number; activeMs:number; area:Area; visits:number; lastSession:string;
};
const format=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Riyadh"});
const dayAt=(at:number)=>format.format(at);
const daysKept=14;
const folder=()=>path.join(process.env.SDR_WORKSPACE_DIR||"/app/data/workspace","team-view");
const context="team-presence-v1";
function read(now:number):Visit[]{
  const oldest=dayAt(now-(daysKept-1)*86_400_000);
  let raw:string;
  try{raw=readFileSync(path.join(folder(),"visits"),"utf8")}
  catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT")return [];throw e}
  const rows=openWorkspace(context,raw);
  if(!Array.isArray(rows))throw Error("Invalid activity store");
  return (rows as Visit[]).filter(row=>row.day>=oldest);
}

// The workspace has one Node writer. Keep each read/modify/rename synchronous
// and the file bounded to one aggregate per verified identity and day.
export function recordPresence(identity:Identity,area:Area,elapsedMs:number,now=Date.now()){
  const rows=read(now),day=dayAt(now);
  const session=createHash("sha256").update("presence\0"+identity.sessionId).digest("hex");
  let row=rows.find(r=>r.day===day&&r.label===identity.label&&r.role===identity.role);
  if(!row){
    if(rows.length>=20000)throw Error("Activity store full");
    row={day,label:identity.label,role:identity.role,first:now,last:now,activeMs:0,area,visits:1,lastSession:session};
    rows.push(row);
  }else{
    const gap=Math.max(0,now-row.last);
    if(gap<1000&&session===row.lastSession&&area===row.area)return;
    // A foreground interval cannot credit time already observed in another tab.
    if(gap>30*60_000||session!==row.lastSession&&gap>90_000)row.visits++;
    if(Number.isFinite(elapsedMs))row.activeMs+=Math.max(0,Math.min(32000,Math.floor(elapsedMs),gap));
    row.area=area;
    row.last=Math.max(now,row.last);
    row.lastSession=session;
  }
  const file=path.join(folder(),"visits");
  const temp=file+"."+randomUUID();
  const payload=sealWorkspace(context,rows);
  mkdirSync(folder(),{recursive:true,mode:0o700});
  writeFileSync(temp,payload,{mode:0o600,flag:"wx"});
  renameSync(temp,file);
}
export function recordGuestEntry(guest:{email:string;sessionId:string;expiresAt:number}):boolean{
  if(!guest.email||!guest.sessionId||guest.expiresAt<=Date.now())return false;
  try{recordPresence({label:guest.email,role:"Guest",sessionId:guest.sessionId},"Simulation",0);return true}
  catch{return false}
}
export function teamSnapshot(now=Date.now()){
  return {today:dayAt(now),now,daysKept,visits:read(now).sort((a,b)=>b.last-a.last)
    .map(({label,role,day,first,last,activeMs,area,visits})=>({label,role,day,first,last,activeMs,area,visits}))};
}
export type TeamSnapshot=ReturnType<typeof teamSnapshot>;
