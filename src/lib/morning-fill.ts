import {setTimeout as wait} from "node:timers/promises";
import {newPhones,phoneCoverage,phoneKey,type Coverage,type NumberOwner} from "./workspace-numbers.ts";
import type {WorkspaceCandidate,WorkspaceTask} from "./workspace-task-types.ts";
import type {MorningStatus} from "./morning-schedule.ts";

type Store=Pick<typeof import("./workspace-tasks.ts").workspaceTasks,"list"|"candidates"|"assign">;
type Report=NonNullable<MorningStatus["results"]>;
type Reason=Report[NumberOwner]["reason"];
const owners=["marita","daniel"] as const;
const target=75, sa="Saudi Arabia", ae="United Arab Emirates";
const preferred=(c:WorkspaceCandidate)=>c.country===sa||c.country===ae;
const dayInRiyadh=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Riyadh"});

function pool(owner:NumberOwner,initial:number) {
  return {
    owner, initial, rows:[] as WorkspaceCandidate[], pages:0, after:undefined as string|undefined,
    exhausted:false, stopped:false, reason:"inventory" as Reason, added:0, saudi:0, emirates:0, batch:8,
  };
}
type Pool=ReturnType<typeof pool>;

function choose(p:Pool,coverage:Coverage) {
  // Apply the split to newly added numbers only. Existing commitments stay put.
  const count=Math.max(0,target-Math.max(p.initial+p.added,coverage.byOwner[p.owner].callable));
  const needSaudi=Math.round((p.added+count)*0.6)-p.saudi;
  const needEmirates=p.added+count-Math.round((p.added+count)*0.6)-p.emirates;
  const candidates=newPhones(coverage,p.rows.slice().sort((a,b)=>Number(preferred(b))-Number(preferred(a))));
  const saudi=candidates.filter(c=>c.country===sa).slice(0,Math.max(0,needSaudi));
  const emirates=candidates.filter(c=>c.country===ae).slice(0,Math.max(0,needEmirates));
  const picked=new Set([...saudi,...emirates]);
  // Interleave the two markets so partially filled days also approximate the mix.
  const ordered:WorkspaceCandidate[]=[];
  let i=0,j=0;
  while(i<saudi.length || j<emirates.length) {
    const takeSaudi=Math.round((p.added+i+j+1)*0.6)>p.saudi+i;
    ordered.push((takeSaudi && i<saudi.length) || j>=emirates.length ? saudi[i++] : emirates[j++]);
  }
  return {
    count, matched:picked.size>=count,
    choices:[...ordered,...candidates.filter(c=>!picked.has(c))].slice(0,Math.min(p.batch,count)),
  };
}

type Clock={now?:()=>number;sleep?:(ms:number)=>Promise<unknown>};
export async function runMorning(store:Store,day:string,{now=Date.now,sleep=wait}:Clock={}):Promise<Report> {
  const start=now(), scanUntil=start+25*60_000;
  const cutoff=Math.min(start+50*60_000,Date.parse(day+"T07:55:00+03:00"));
  if(dayInRiyadh.format(new Date(start))!==day || start>=cutoff)throw Error("Outside morning window");

  // A partial/stale queue is never treated as empty. Read both owners again
  // until newly confirmed task IDs have actually reached the search index.
  async function check(expected=new Map<string,{owner:NumberOwner;lead:WorkspaceCandidate}>()) {
    for(const delay of [0,2000,4000,8000,16000]){
      if(delay)await sleep(delay);
      const rows=new Map<string,WorkspaceTask>();
      try{
        const counts=await phoneCoverage(async(owner,after)=>{
          const page=await store.list(owner,"today",after);
          for(const row of page.tasks)rows.set(row.id,row);
          return page;
        });
        if([...expected].every(([id,{owner,lead}])=>{
          const row=rows.get(id);
          return row?.owner===owner && !row.doNotContact && !row.workspaceChannels?.call && !row.ownershipConflict &&
            row.contactId===lead.contactId && row.companyId===lead.companyId && phoneKey(row.phone)===phoneKey(lead.phone);
        }))return counts;
      }catch{ /* Retry queue reads only. */ }
    }
    throw Error("Unverified morning coverage");
  }
  let coverage=await check();
  const pools=owners.map(owner=>pool(owner,coverage.byOwner[owner].callable));
  while(pools.some(p=>!p.stopped)){
    for(const p of pools){
      if(p.stopped)continue;
      const {owner}=p;
      const {count,matched,choices}=choose(p,coverage);
      if(count===0){p.stopped=true;continue;}
      if(now()>=cutoff){p.stopped=true;p.reason="limit";continue;}
      // Read one page per turn, from this rep only. Do not spend the other
      // rep's time budget waiting for scarce preferred markets.
      if(!matched && !p.exhausted && p.pages<400 && now()<scanUntil){
        try{
          const page=await store.candidates(owner,p.after,[],owner);
          if(page.after!==null && (!/^\d{1,20}$/.test(page.after) || BigInt(page.after)<=BigInt(p.after||"0") || !page.scanned)){
            throw Error("Unverified inventory cursor");
          }
          p.rows.push(...page.items);
          p.pages++;
          p.after=page.after||undefined;
          p.exhausted=!p.after;
        }catch{p.exhausted=true;p.reason="verification";}
        continue;
      }
      if(!p.exhausted && !matched)p.reason="limit";
      if(!choices.length){p.stopped=true;continue;}
      const numbers=Object.fromEntries(choices.map(c=>[c.contactId,phoneKey(c.phone)]));
      const ids=choices.map(c=>c.contactId);
      const expected=new Map<string,{owner:NumberOwner;lead:WorkspaceCandidate}>();
      const selected=new Map(choices.map(c=>[c.contactId,c]));
      // Only a new, owner-checked, company-journaled CALL is possible here.
      // The store rechecks both queues and the target before the first write.
      let confirming=false, split=false;
      try{
        const preview=await store.assign(owner,ids,day,false,undefined,numbers,target);
        if(preview.items.length!==ids.length || preview.items.some(item=>item.status!=="eligible"))throw Error("Stale");
        if(now()>=cutoff){p.reason="limit";p.stopped=true;continue;}
        confirming=true;
        const result=await store.assign(owner,ids,day,true,undefined,numbers,target);
        const pending=new Set(ids);
        for(const item of result.items){
          if(!pending.delete(item.contactId))throw Error("Unknown result");
          if(item.status==="blocked")continue;
          if(item.status!=="created" || !item.taskId || expected.has(item.taskId))throw Error("Unconfirmed assignment");
          const lead=selected.get(item.contactId)!;
          expected.set(item.taskId,{owner,lead});
          if(!item.reused){
            p.added++;
            if(lead.country===sa)p.saudi++;
            if(lead.country===ae)p.emirates++;
          }
        }
        if(pending.size)throw Error("Incomplete assignment");
      }catch(error){
        // An explicit pre-write conflict is safe to skip. Never replay a
        // confirmation after a lost response, even if search is still empty.
        if((error as {status?:number})?.status===409){
          // Without a country map the store returns row-level statuses once
          // writes start. A thrown 409 is a failed preflight, so isolate it.
          split=ids.length>1;
          p.batch=1;
        }else{
          p.reason=confirming?"uncertain":"verification";
          p.stopped=true;
        }
      }
      if(!split)p.rows=p.rows.filter(row=>!selected.has(row.contactId));
      coverage=await check(expected);
      if(p.reason==="uncertain"){
        // Other owners must not consume a number whose creation is in doubt.
        for(const q of pools){
          if(q!==p && !q.stopped)q.reason="verification";
          q.stopped=true;
        }
        break;
      }
    }
  }
  const final=await check();
  function summary(p:Pool) {
    const callable=final.byOwner[p.owner].callable;
    const reason=callable>=target && p.reason!=="uncertain" ? "ready" as const : p.reason;
    return {callable,added:p.added,reason};
  }
  return {marita:summary(pools[0]),daniel:summary(pools[1])};
}
