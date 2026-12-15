import {randomUUID} from "node:crypto";
import {mkdir,readFile,rename,writeFile} from "node:fs/promises";
import path from "node:path";
import {FollowupTaskError} from "./rm-task-journal.ts";
import {reviewDialHistory,type DialLookup} from "./workspace-review-dial.ts";
import {reviewSeeds,reviewCompanies,missingRow,confirmReviewBatch,type Group,type ReviewCrm} from "./workspace-review-evidence.ts";
import {summarizeReview,type ReviewReport,type ReviewView,type ReviewRow} from "./workspace-review-types.ts";

type Progress=NonNullable<ReviewView["progress"]>;
type Run={progress:Progress;after?:string;groups:Group[];rows:ReviewRow[];changed:number;
  pending?:Awaited<ReturnType<typeof reviewCompanies>>};
type State={version:1;active?:Run;latest:ReviewReport|null};
const batchSize=70;
function newRun():Run{
  return {progress:{startedAt:new Date().toISOString(),stage:"marita",scanned:0,unclassified:0,
    companies:0,checked:0,total:{}},groups:[],rows:[],changed:0};
}
async function indexNext(crm:ReviewCrm,run:Run){
  const p=run.progress;
  const owner=p.stage;
  if(owner==="companies")return;
  const page=await reviewSeeds(crm,owner,run.after);
  p.total[owner]??=page.total;
  const groups=new Map(run.groups.map(group=>[group.companyId,group]));
  const seen=new Set([...run.groups,...run.rows].flatMap(g=>g.tasks.map(t=>t.id)));
  run.changed+=page.changed;
  for(const {task,companyId} of page.items){
    if(seen.has(task.id)){run.changed++;continue}
    seen.add(task.id);p.scanned++;
    if(task.kind==="unknown")p.unclassified++;
    if(!companyId){
      run.rows.push(missingRow({companyId,tasks:[task]},"Missing or conflicting company links"));
      continue;
    }
    const group=groups.get(companyId)??{companyId,tasks:[]};
    group.tasks.push(task);
    groups.set(companyId,group);
  }
  run.groups=[...groups.values()];
  p.companies=groups.size;
  run.after=page.next??undefined;
  if(!page.next){
    const actual=[...run.rows,...run.groups].reduce((n,g)=>n+g.tasks.filter(t=>t.owner===owner).length,0);
    run.changed=Math.max(run.changed,Math.abs((p.total[owner]??actual)-actual));
    p.stage=owner==="marita"?"daniel":"companies";
  }
}
function finish(run:Run):ReviewReport{
  const {rows,changed,progress:p}=run;
  const team=summarizeReview(rows);
  if(run.pending||team.tasks!==p.scanned||team.companies!==p.companies||team.unclassified!==p.unclassified)
    throw new FollowupTaskError("Incomplete task review. Start a new scan.",502);
  return {startedAt:p.startedAt,finishedAt:new Date().toISOString(),team,changed,rows,
    byOwner:{marita:summarizeReview(rows,"marita"),daniel:summarizeReview(rows,"daniel")}};
}

// One atomic checkpoint per read-only batch. A failed scan never replaces
// the last complete report. No untrusted cursors or CRM IDs come from the UI.
export function createInventoryReview(crm:ReviewCrm,
  directory=path.join(process.env.SDR_WORKSPACE_DIR||"/app/data/workspace","inventory-review"),
  dial:()=>Promise<DialLookup>=reviewDialHistory){
  const file=path.join(directory,"snapshot.json");
  async function read():Promise<State>{
    try{
      const state=JSON.parse(await readFile(/* turbopackIgnore: true */ file,"utf8")) as State;
      if(state.version!==1)throw Error("Invalid snapshot");
      return state;
    }catch(error){
      if((error as NodeJS.ErrnoException).code==="ENOENT")return {version:1,latest:null};
      throw error;
    }
  }
  let busy=false;
  const view=(state:State):ReviewView=>({progress:state.active?.progress??null,latest:state.latest});
  async function step(action:"start"|"continue"|"restart"){
    if(busy)throw new FollowupTaskError("A review batch is already running. Resume in a moment.");
    busy=true;
    try{
      const state=await read();
      if(action==="restart"||(!state.active&&action==="start"))state.active=newRun();
      const run=state.active;
      if(!run)return view(state);
      const p=run.progress;
      if(p.stage!=="companies")await indexNext(crm,run);
      else{
        if(run.pending)await confirmReviewBatch(crm,run.pending);
        else run.pending=await reviewCompanies(crm,run.groups.slice(p.checked,p.checked+batchSize),await dial());
        p.verifying=run.pending.checks.length;
        if(!p.verifying){
          run.rows.push(...run.pending.provisional);
          p.checked+=run.pending.provisional.length;
          delete run.pending;
        }
      }
      if(p.stage==="companies"&&p.checked===p.companies){
        state.latest=finish(run);
        delete state.active;
      }
      const pending=file+"."+randomUUID()+".tmp";
      await mkdir(/* turbopackIgnore: true */directory,{recursive:true,mode:0o700});
      await writeFile(/* turbopackIgnore: true */pending,JSON.stringify(state),{flag:"wx",mode:0o600});
      await rename(/* turbopackIgnore: true */pending,/* turbopackIgnore: true */file);
      return view(state);
    }finally{busy=false}
  }
  return {get:async()=>view(await read()),step};
}
