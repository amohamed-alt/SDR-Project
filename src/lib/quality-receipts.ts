import {createHash} from "node:crypto";
import {mkdir,readdir,readFile,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {makeReviewTicket} from "./mail-review-ref.ts";
import {SDR_OWNERS,type SdrKey} from "./sdr-owners.ts";

const activityRoot="/app/data/workspace-activities";
type External="whatsapp"|"linkedin";
type Channel=External|"gmail";
type Receipt={check?:string;owner:SdrKey|"unknown";at:number;state:"logged"|"unconfirmed"|"uncertain"};

// Use the same one-way key as the CRM creation journal. Never save external
// message text, destination, provider credentials or CRM IDs in this index.
export async function trackConfirmation(key:string,owner:SdrKey,channel:External,at:number,directory=activityRoot){
  const name=createHash("sha256").update(key).digest("hex")+".json";
  const dir=join(directory,"confirmations");
  await mkdir(/* turbopackIgnore: true */ dir,{recursive:true,mode:0o700});
  try{
    await writeFile(/* turbopackIgnore: true */ join(dir,name),JSON.stringify({owner,channel,at}),{flag:"wx",mode:0o600});
  }catch(error){if((error as NodeJS.ErrnoException).code!=="EEXIST")throw error;}
}

const missing=(error:unknown)=>(error as NodeJS.ErrnoException).code==="ENOENT";
async function scan(dir:string,pattern:RegExp,read:(name:string,data:Record<string,unknown>)=>Promise<void>){
  let unavailable=false,skipped=0,noDirectory=false;
  const names=await readdir(/* turbopackIgnore: true */ dir,{withFileTypes:true}).catch(error=>{
    if(missing(error))noDirectory=true;
    else unavailable=true;
    return [];
  });
  const files=names.filter(file=>file.isFile()&&pattern.test(file.name));
  for(let offset=0;offset<files.length;offset+=16){
    await Promise.all(files.slice(offset,offset+16).map(async file=>{
      try{
        const raw=await readFile(/* turbopackIgnore: true */ join(dir,file.name),"utf8");
        await read(file.name,JSON.parse(raw));
      }catch{skipped++;}
    }));
  }
  return {unavailable,skipped,noDirectory};
}

export async function readQualityReceipts(start:number,end:number,directory=activityRoot,
  gmail=join(process.env.SDR_WORKSPACE_DIR||"/app/data/workspace","gmail")){
  const rows:Record<Channel,Receipt[]>={gmail:[],whatsapp:[],linkedin:[]};
  const owner=(value:unknown)=>typeof value==="string"&&Object.hasOwn(SDR_OWNERS,value)?value as SdrKey:"unknown";
  const [mail,external]=await Promise.all([
    scan(gmail,/^[\w-]{43}\.json$/,async(name,data)=>{
      const at=Date.parse(String(data.sentAt||data.startedAt||""));
      if(!Number.isFinite(at)||typeof data.fingerprint!=="string")throw Error();
      if(at<start||at>end)return;
      const sent=typeof data.messageId==="string"&&data.messageId.trim()&&typeof data.sentAt==="string"&&Number.isFinite(Date.parse(data.sentAt));
      const check=sent&&data.logged!==true?makeReviewTicket(name,data):undefined;
      rows.gmail.push({at,...(check&&{check}),owner:owner(data.owner),state:!sent?"uncertain":data.logged===true?"logged":"unconfirmed"});
    }),
    scan(join(directory,"confirmations"),/^[a-f0-9]{64}\.json$/,async(name,marker)=>{
      const channel=marker.channel;
      if((channel!=="whatsapp"&&channel!=="linkedin")||typeof marker.at!=="number")throw Error();
      if(marker.at<start||marker.at>end)return;
      const raw=await readFile(/* turbopackIgnore: true */ join(directory,name),"utf8").catch(err=>{
        if(!missing(err))throw err;
        return null;
      });
      const journal=raw?JSON.parse(raw):null;
      // A retry of an older, already verified communication cannot create a
      // second send for today. Use its original journal time when available.
      const at=journal?Date.parse(journal.startedAt):marker.at;
      if(!Number.isFinite(at))throw Error();
      if(at>=start&&at<=end)rows[channel].push({at,owner:owner(marker.owner),
        state:journal?.version===1&&/^[1-9]\d*$/.test(journal.taskId)?"logged":"unconfirmed"});
    }),
  ]);
  const summarize=(channel:Channel,source:typeof mail)=>{
    const receipts=rows[channel];
    const gaps=receipts.filter(r=>r.state!=="logged").sort((a,b)=>b.at-a.at);
    const uncertain=receipts.filter(r=>r.state==="uncertain").length;
    return {channel,...source,confirmed:receipts.length-uncertain,logged:receipts.length-gaps.length,
      uncertain,unconfirmed:gaps.length-uncertain,gaps:gaps.slice(0,30)};
  };
  return [summarize("gmail",mail),summarize("whatsapp",external),summarize("linkedin",external)];
}
