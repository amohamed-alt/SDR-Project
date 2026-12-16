"use client";
import {useEffect,useState} from "react";
import type {SdrKey} from "@/lib/sdr-owners";
import type {WorkspaceScope,WorkspaceTask,WorkspaceTasksResponse} from "@/lib/workspace-task-types";
import {repHeaders,type ManagerMode} from "@/lib/rep-view";

type Snapshot = {
  key:string;
  data?:WorkspaceTasksResponse;
  scan:"loading"|"ready"|"error";
  completed:number;
  moved:number;
};
const initial=(key:string):Snapshot=>({key,scan:"loading",completed:0,moved:0});
const byDue=(a:WorkspaceTask,b:WorkspaceTask)=>
  (Date.parse(a.due)||Number.MAX_SAFE_INTEGER)-(Date.parse(b.due)||Number.MAX_SAFE_INTEGER);

// GET pages are safe to retry. Keep the same cursor while an inventory check
// shares HubSpot's request budget, and abandon retries on an owner change.
async function readPage(params:URLSearchParams,signal:AbortSignal,headers:Record<string,string>) {
  for(let attempt=0;attempt<4;attempt++){
    signal.throwIfAborted();
    const response=await fetch("/api/workspace/tasks?"+params,{headers,cache:"no-store",
      signal:AbortSignal.any([signal,AbortSignal.timeout(60000)])}).catch(()=>null);
    signal.throwIfAborted();
    if(response?.ok)return await response.json() as WorkspaceTasksResponse;
    if(attempt===3||response&&response.status!==429&&response.status<500)break;
    const delay=response?.headers.get("Retry-After");
    const wait=delay?(/^\d+$/.test(delay)?Number(delay)*1000:Date.parse(delay)-Date.now()):0;
    if(wait>60000)break;
    await new Promise<void>(resolve=>{
      const finish=()=>{clearTimeout(timer);signal.removeEventListener("abort",finish);resolve()};
      const timer=setTimeout(finish,Math.max(1000*2**attempt,wait||0));
      signal.addEventListener("abort",finish,{once:true});
    });
  }
  throw Error("Task page unavailable");
}

// Keep the current rows interactive while reading each subsequent HubSpot page.
// The stable cursor is an object ID, so completing a task cannot shift an offset.
export function useTaskStream(owner:SdrKey,scope:WorkspaceScope,revision:number,enabled=true,mode?:ManagerMode){
  const key=enabled?[owner,scope,revision,mode??"rep"].join("/"):"";
  const [snapshot,set]=useState<Snapshot>(()=>initial(key));
  if(snapshot.key!==key)set(initial(key));
  useEffect(()=>{
    if(!key)return;
    const controller=new AbortController();
    const seen=new Set<string>(), cursors=new Set<string>();
    const load=async()=>{
      let after="";
      do{
        const params=new URLSearchParams({owner,scope,paging:"stable"});
        if(after)params.set("after",after);
        const page=await readPage(params,controller.signal,repHeaders(owner,mode));
        if(controller.signal.aborted)return;
        if(page.owner!==owner||!Array.isArray(page.tasks)||page.tasks.some(row=>row.owner!==owner||!row.id))throw Error();
        const incoming=page.tasks.filter(row=>{
          if(seen.has(row.id))return false;
          seen.add(row.id);return true;
        });
        const next=page.after||"";
        if(next&&cursors.has(next))throw Error();
        cursors.add(next);
        const first=!after;
        set(previous=>{
          const state=first||previous.key!==key?initial(key):previous;
          const tasks=[...(state.data?.tasks||[]),...incoming].sort(byDue);
          const total=next?Math.max(tasks.length,state.data?.total??page.total??0):tasks.length;
          return {...state,scan:next?"loading":"ready",data:{tasks,owner,total,after:next||null}};
        });
        after=next;
      }while(after&&!controller.signal.aborted);
    };
    load().catch(()=>{if(!controller.signal.aborted)set(prev=>({...(prev.key===key?prev:initial(key)),scan:"error"}))});
    return ()=>controller.abort();
  },[key,owner,scope,mode]);
  const current=snapshot.key===key?snapshot:initial(key);
  const update=(change:(data:WorkspaceTasksResponse)=>WorkspaceTasksResponse)=>
    set(prev=>prev.key===key&&prev.data?{...prev,data:change(prev.data)}:prev);
  const finish=(id:string,due?:string)=>set(prev=>{
    if(prev.key!==key||!prev.data?.tasks.some(t=>t.id===id))return prev;
    const retain=!!due&&(scope==="all"||(scope==="today"&&
      new Date(due).toLocaleDateString("sv-SE",{timeZone:"Asia/Riyadh"})===
      new Date().toLocaleDateString("sv-SE",{timeZone:"Asia/Riyadh"})));
    const tasks=retain?prev.data.tasks.map(t=>t.id===id?{...t,due}:t).sort(byDue):
      prev.data.tasks.filter(t=>t.id!==id);
    return {...prev,completed:prev.completed+(due?0:1),moved:prev.moved+(due&&!retain?1:0),
      data:{...prev.data,tasks,total:Math.max(tasks.length,prev.data.total-(retain?0:1))}};
  });
  const recordMail=(task:WorkspaceTask,receipt:NonNullable<WorkspaceTask["mailReceipt"]>)=>update(data=>{
    const match=data.tasks.find(row=>row.id===task.id&&row.owner===task.owner&&row.contactId===task.contactId&&row.companyId===task.companyId);
    if(!match||match.mailReceipt===receipt||match.mailReceipt==="logged")return data;
    return {...data,tasks:data.tasks.map(row=>row===match?{...row,mailReceipt:receipt}:row)};
  });
  return {...current,error:current.scan==="error",update,finish,recordMail};
}
