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
type State={version:1;active?:Run;latest:ReviewReport|null;classifier?:2;labels?:Run};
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

// Refresh card labels only when the complete set of tasks still belongs to
// the same owners and companies. Never discard in-flight association work.
function refreshLabels(state:State,scan:Run){
  const previous=state.active?[...state.active.groups,...state.active.rows.filter(r=>!r.companyId)]:state.latest!.rows;
  const current=new Map([...scan.groups,...scan.rows].flatMap(g=>g.tasks.map(t=>[t.id,{company:g.companyId,task:t}] as const)));
  const same=(group:Group)=>group.tasks.every(t=>{
    const item=current.get(t.id);
    return item?.company===group.companyId&&item.task.owner===t.owner;
  });
  const savedRows=state.active?[...state.active.rows,...state.active.pending?.provisional??[]]:state.latest!.rows;
  if(scan.changed||previous.reduce((n,g)=>n+g.tasks.length,0)!==current.size||!previous.every(same)||!savedRows.every(same)){
    scan.progress.mismatch=true;
    return;
  }
  for(const group of previous)group.tasks=group.tasks.map(t=>current.get(t.id)!.task);
  for(const row of savedRows){
    row.tasks=row.tasks.map(t=>current.get(t.id)!.task);
    if(row.tasks.some(t=>!t.managed)){row.eligible=false;row.protected=true}
  }
  if(state.active)state.active.progress.unclassified=scan.progress.unclassified;
  else if(state.latest){
    const report=state.latest;
    report.team=summarizeReview(report.rows);
    report.byOwner={marita:summarizeReview(report.rows,"marita"),daniel:summarizeReview(report.rows,"daniel")};
    delete report.outdated;
  }
  state.classifier=2;
  delete state.labels;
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
      if(state.classifier!==2){
        if(state.latest)state.latest.outdated=true;
        if(state.active?.progress.stage==="companies"||!state.active&&state.latest){
          state.labels??=newRun();
          state.labels.progress.refreshing=true;
        }
      }
      return state;
    }catch(error){
      if((error as NodeJS.ErrnoException).code==="ENOENT")return {version:1,classifier:2,latest:null};
      throw error;
    }
  }
  let busy=false;
  const view=(state:State):ReviewView=>({progress:state.labels?.progress??state.active?.progress??null,latest:state.latest});
  async function step(action:"start"|"continue"|"restart"){
    if(busy)throw new FollowupTaskError("A review batch is already running. Resume in a moment.");
    busy=true;
    try{
      const state=await read();
      if(action==="restart"||(!state.active&&!state.labels&&action==="start")){
        state.active=newRun();state.classifier=2;delete state.labels;
      }
      const run=state.active;
      if(state.labels){
        if(state.labels.progress.mismatch)return view(state);
        await indexNext(crm,state.labels);
        if(state.labels.progress.stage==="companies")refreshLabels(state,state.labels);
      }else if(!run)return view(state);
      else if(run.progress.stage!=="companies")await indexNext(crm,run);
      else{
        const p=run.progress;
        if(run.pending)await confirmReviewBatch(crm,run.pending);
        else run.pending=await reviewCompanies(crm,run.groups.slice(p.checked,p.checked+batchSize),await dial());
        p.verifying=run.pending.checks.length;
        if(!p.verifying){
          run.rows.push(...run.pending.provisional);
          p.checked+=run.pending.provisional.length;
          delete run.pending;
        }
      }
      if(run&&state.classifier===2&&run.progress.stage==="companies"&&run.progress.checked===run.progress.companies){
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
