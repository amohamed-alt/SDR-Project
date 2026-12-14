"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Check, ClipboardPlus, ExternalLink, ListChecks, RefreshCw, Search, X } from "lucide-react";
import { repLabel } from "@/lib/outreach-copy";
import {repHeaders,type ManagerMode} from "@/lib/rep-view";
import { SDR_OWNERS, type SdrKey } from "@/lib/sdr-owners";
import { type CountryRule, defaultRule, matchesCountry, mixSummary, pickByCountry } from "@/lib/country-mix";
import type { WorkspaceAssignment, WorkspaceCandidate, WorkspaceCandidatesResponse } from "@/lib/workspace-task-types";
import { CountryPicker } from "./CountryPicker";
import { TaskPlanner } from "./TaskPlanner";
import {isNumberOwner,newPhones,phoneCoverage,phoneKey,type Coverage} from "@/lib/workspace-numbers";
import styles from "./WorkspaceAssign.module.css";

type Props = { owner:SdrKey; manager:boolean; managerMode?:ManagerMode; lang?:"ar"|"en"; today:string; onChanged:()=>void; fresh?:boolean };
type TaskRequest = { id:string; owner:SdrKey; count:number; filled:number; note:string; country?:string };
type AssignmentResult = { items: WorkspaceAssignment[] };
type Stage = "select"|"review"|"result";
const owners = Object.keys(SDR_OWNERS) as SdrKey[];
const remaining = (r:TaskRequest) => r.count - r.filled;
const contactName = (c:WorkspaceCandidate) => [c.firstName,c.lastName].filter(Boolean).join(" ") || c.phone;
const route = "/api/workspace/";
const scanPages = 5;

function candidatesUrl(rule:CountryRule, after:string|null, target:SdrKey, fresh=false) {
  const params=new URLSearchParams({target});
  if(fresh)params.set("owner",target);
  if (rule.mode!=="all") params.append("countries",rule.primary);
  if (rule.mode==="mix") params.append("countries",rule.secondary);
  if (after) params.set("after",after);
  return "candidates"+(params.size?"?"+params.toString():"");
}

function mergeCompanies(rows:WorkspaceCandidate[], incoming:WorkspaceCandidate[]) {
  const companies=new Set(rows.map(c=>c.companyId));
  const people=new Set(rows.map(c=>c.contactId));
  const merged=[...rows];
  for(const c of incoming) {
    if (!c.companyId || !c.contactId || companies.has(c.companyId) || people.has(c.contactId)) continue;
    companies.add(c.companyId);
    people.add(c.contactId);
    merged.push(c);
  }
  return merged;
}

async function api<T>(endpoint:string, payload?:unknown, signal?:AbortSignal,headers?:Record<string,string>):Promise<T> {
  const response = await fetch(route+endpoint, {
    cache:"no-store", signal,headers,
    ...(payload ? {method:"POST",headers:{"Content-Type":"application/json",...headers},body:JSON.stringify(payload)} : {}),
  });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

function issue(err:unknown,otherwise:string) {
  if (err instanceof Error) {
    if (err.message==="401" || err.message==="403") return "Check your access and sign in again.";
    if (err.message==="409") return "The request or assignment changed. Refresh and review before continuing.";
  }
  return otherwise;
}

export function WorkspaceAssign(props:Props) {
  return <WorkspaceAction key={[props.owner,props.manager,props.managerMode].join("-")} {...props}/>;
}
export default WorkspaceAssign;

function WorkspaceAction(props:Props) {
  const { manager } = props;
  const dialog=useRef<HTMLDialogElement>(null);
  const title=useId();
  const [open,setOpen]=useState(false);
  const [revision,setRevision]=useState(0);
  const [requests,setRequests]=useState<TaskRequest[] | null>(null);
  const [recipient,setRecipient]=useState(props.owner);
  const [fresh,setFresh]=useState(false);
  const [error,setError]=useState("");
  const [writing,setWriting]=useState(false);

  useEffect(()=>{
    const abort=new AbortController();
    api<{items:TaskRequest[]}>("requests",undefined,abort.signal,repHeaders(props.owner,props.managerMode)).then(data=>{
      if (!abort.signal.aborted) { setRequests(props.managerMode?data.items.filter(r=>r.owner===props.owner):data.items); setError(""); }
    }).catch(err=>{
      if (!abort.signal.aborted) {
        setError(issue(err,"Could not load task requests."));
      }
    });
    return ()=>abort.abort();
  },[revision,props.owner,props.managerMode]);

  function refresh() {
    setError(""); setRequests(null); setRevision(n=>n+1);
  }
  function launch(target:SdrKey,onlyNew=false) {
    setFresh(onlyNew);
    setRecipient(target); refresh(); setOpen(true); dialog.current?.showModal();
  }
  const pending=requests?.[0];
  return <>
    {manager?<section className={styles.panel}>
      <div className={styles.panelTop}>
        <div><h2>Team requests</h2>
          <p>Fill requests from each SDR’s own new inventory. Assign tasks creates work for eligible new companies separately.</p>
        </div>
        {isNumberOwner(props.owner)&&<button className={styles.trigger} aria-haspopup="dialog" type="button" onClick={()=>launch(props.owner,true)}>
          <ClipboardPlus size={17} aria-hidden/>Add new numbers
        </button>}
        <button className={styles.trigger} aria-haspopup="dialog" type="button" onClick={()=>launch(props.owner)}>
          <ListChecks size={17} aria-hidden/>Assign tasks
        </button>
      </div>
      {error?<div role="alert" className={styles.error}>{error}</div>:!requests?<p role="status">Checking requests…</p>:
        !requests.length?<p>No open requests right now.</p>:
        <div className={styles.openList}>
          {requests.map(r=><article key={r.id}>
            <div className={styles.panelTop}>
              <strong>{repLabel(r.owner,"en")} · {r.country||"All countries"}</strong>
              <small><bdi dir="ltr">{r.filled} / {r.count}</bdi> assigned</small>
            </div>
            <progress value={r.filled} max={r.count} aria-label={repLabel(r.owner,"en")}/>
            {r.note&&<p dir="auto">{r.note}</p>}
            {r.country!==undefined?<TaskPlanner owner={r.owner} today={props.today} stockRequest={{id:r.id,remaining:remaining(r)}}
              onChanged={()=>{refresh();props.onChanged()}}/>:<button type="button" className={styles.respond} onClick={()=>launch(r.owner)} aria-haspopup="dialog">
              Fill request · {remaining(r)} left
            </button>}
          </article>)}
        </div>}
      <button className={styles.reload} type="button" onClick={refresh} disabled={!error&&!requests}><RefreshCw size={15}/>Refresh requests</button>
    </section>:<button className={styles.trigger} type="button" aria-haspopup="dialog" onClick={()=>launch(props.owner)} dir="ltr">
      <ClipboardPlus size={17} aria-hidden/>{pending?"My request":"Request tasks"}
      {pending&&<bdi dir="ltr">{pending.filled} / {pending.count}</bdi>}
    </button>}
    <dialog ref={dialog} className={styles.modal} data-wide={manager} aria-labelledby={title} lang="en"
      dir="ltr" onCancel={e=>{if(writing)e.preventDefault()}} onClose={()=>{setOpen(false);if(manager)refresh()}}>
      <header className={styles.header}>
        <h2 id={title}>{manager?fresh?"Add new numbers":"Assign call tasks":"Request more tasks"}</h2>
        <button type="button" className={styles.close} aria-label="Close" disabled={writing} onClick={()=>dialog.current?.close()}><X size={19}/></button>
      </header>
      {open && (error?<div className={styles.body}>
        <p role="alert" className={styles.error}>{error}</p>
        <button type="button" onClick={refresh}><RefreshCw size={15}/>Retry</button>
      </div>:!requests?<div className={styles.body} role="status">Checking requests…</div>:
      manager?<ManagerForm {...props} fresh={fresh} owner={recipient} requests={fresh?[]:requests.filter(r=>r.country===undefined)} setWriting={setWriting} refresh={refresh}/>:
      <RequestForm owner={props.owner} managerMode={props.managerMode} request={pending} writing={writing} setWriting={setWriting} refresh={refresh}
        onCreated={r=>{setRequests([r]); props.onChanged()}}/>)}
    </dialog>
  </>;
}

function RequestForm({owner,managerMode,request,writing,setWriting,onCreated,refresh}:{
  owner:SdrKey; managerMode?:ManagerMode;
  request?:TaskRequest; writing:boolean; setWriting:(v:boolean)=>void;
  onCreated:(r:TaskRequest)=>void; refresh:()=>void;
}) {
  const [error,setError]=useState("");
  async function cancel(){
    if(writing||!request)return;
    setWriting(true);setError("");
    try{
      if(managerMode==="simulate"){setError("Simulated closure · The original request is unchanged.");return;}
      if(managerMode==="live"&&!window.confirm("Close the remaining request for "+repLabel(owner,"en")+"?"))return;
      await api("requests",{action:"cancel",id:request.id},undefined,repHeaders(owner,managerMode));
      refresh();
    }catch(err){setError(issue(err,"Could not close the request. Refresh to check status."))}
    finally{setWriting(false)}
  }
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (writing || request) return;
    const data=new FormData(e.currentTarget);
    setWriting(true);setError("");
    try {
      const input={count:Number(data.get("count")),country:String(data.get("country")||""),note:String(data.get("note")||"").trim()};
      if(managerMode==="simulate"){onCreated({...input,id:"simulation",owner,filled:0});return;}
      onCreated(await api<TaskRequest>("requests",input,undefined,repHeaders(owner,managerMode)));
    } catch(err) {
      setError(issue(err,"Could not confirm your request. Check its status before retrying."));
    } finally {setWriting(false)}
  }
  if (request) return <div className={styles.body}>
    <div className={styles.notice} role="status">
      <strong>{request.id==="simulation"?"Simulation · No request sent":"Abdullah has your request"} · {request.country||"All countries"}</strong>
      <progress max={request.count} value={request.filled} aria-label="Assigned tasks"/>
      <p>Assigned <bdi dir="ltr">{request.filled} / {request.count}</bdi> · Remaining {remaining(request)}</p>
      {request.note&&<p dir="auto">{request.note}</p>}
    </div>
    <p>Closing the request keeps all tasks already assigned.</p>
    {error&&<p role="alert" className={styles.error}>{error}</p>}
    <button type="button" onClick={refresh} disabled={writing}><RefreshCw size={15}/>Refresh status</button>
    {request.id!=="simulation"&&<button type="button" onClick={cancel} disabled={writing}>{managerMode==="simulate"?"Simulate closure":"Close remaining request"}</button>}
  </div>;
  return <form className={styles.body} onSubmit={submit}>
    <p>Request more work for today from your own new task inventory. Follow-ups stay at their original times.</p>
    <label>Country<select name="country" disabled={writing}>
      <option value="">All countries</option>
      {["Saudi Arabia","United Arab Emirates","Egypt","Kuwait","Qatar","Bahrain","Oman","Jordan","Lebanon"].map(country=>
        <option value={country} key={country}>{country}</option>)}
    </select></label>
    <label>Number of tasks<input required type="number" name="count" min={1} max={500} step={1} defaultValue={10} disabled={writing}/></label>
    <label>Note for Abdullah, optional
      <textarea rows={3} name="note" dir="auto" maxLength={320} disabled={writing}
        placeholder="For example, prioritize healthcare companies"/>
    </label>
    {error&&<div role="alert" className={styles.error}>{error} <button type="button" onClick={refresh}>Check status</button></div>}
    <button type="submit" className={styles.primary} disabled={writing}>{writing?"Saving request…":managerMode==="simulate"?"Simulate request":managerMode==="live"?"Request for "+repLabel(owner,"en"):"Send request to Abdullah"}</button>
  </form>;
}

function ManagerForm({owner,today,onChanged,requests,setWriting,refresh,fresh=false}:Props&{
  requests:TaskRequest[]; setWriting:(v:boolean)=>void; refresh:()=>void;
}) {
  const [target,setTarget]=useState(owner);
  const [due,setDue]=useState(today);
  const [link,setLink]=useState(true);
  const [contacts,setContacts]=useState<WorkspaceCandidate[]>([]);
  const [cursor,setCursor]=useState<string|null>(null);
  const [scanned,setScanned]=useState(0);
  const [started,setStarted]=useState(false);
  const [query,setQuery]=useState("");
  const [selected,setSelected]=useState<string[]>([]);
  const [stage,setStage]=useState<Stage>("select");
  const [items,setItems]=useState<WorkspaceAssignment[]>([]);
  const [working,setBusy]=useState(false);
  const [error,setError]=useState("");
  const request=requests.find(r=>r.owner===target);
  const linked=link&&request;
  const limit=linked?Math.min(25,remaining(linked)):25;
  const [rule,setRule]=useState<CountryRule>(()=>fresh?{...defaultRule(10),mode:"mix",percentage:60}:defaultRule(Math.min(10,limit)));
  const [coverage,setCoverage]=useState<Coverage>();
  const [progress,setProgress]=useState<{page:number;max:number}|null>(null);
  const [scanNote,setScanNote]=useState("");
  const [stale,setStale]=useState(false);
  const busy=working||stale||(fresh&&!coverage);
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  useEffect(()=>{
    if(!fresh||!isNumberOwner(owner))return;
    const scan=new AbortController();
    phoneCoverage((rep,after)=>api("tasks?owner="+rep+"&scope=today"+(after?"&after="+encodeURIComponent(after):""),undefined,scan.signal))
      .then(data=>{
        if(scan.signal.aborted)return;
        setCoverage(data);
        const gap=75-data.byOwner[owner].callable;
        if(gap>0)setRule(current=>({...current,count:Math.min(gap,25)}));
      })
      .catch(()=>{if(!scan.signal.aborted)setError("Could not verify both queues. Refresh and try again.")});
    return ()=>scan.abort();
  },[fresh,owner]);

  const targeted=rule.mode!=="all";
  const goal=targeted?rule.count:limit;
  const valid=Number.isInteger(goal)&&goal>0&&goal<=limit&&
    (rule.mode!=="mix"||Number.isInteger(rule.percentage)&&rule.percentage>0&&rule.percentage<100&&rule.primary!==rule.secondary);
  const selectedRows=contacts.filter(c=>selected.includes(c.contactId));
  const inQuery=(c:WorkspaceCandidate)=>[c.company,contactName(c),c.country,c.title].join(" ").toLowerCase().includes(query.trim().toLowerCase());
  const inScope=(c:WorkspaceCandidate)=>matchesCountry(rule,c.country)&&inQuery(c);
  const picked=pickByCountry(rule,selectedRows);
  const conflict=selected.length>goal || targeted&&picked.picked.length!==selected.length;
  const ready=!stale&&valid&&!conflict&&selected.length>0&&(!targeted||selected.length===goal&&!picked.missing);
  const visible=contacts.filter(c=>inScope(c)||conflict&&selected.includes(c.contactId));
  const unselected=visible.filter(c=>!selected.includes(c.contactId));
  const add=unselected.slice(0,Math.max(0,limit-selected.length));
  const eligible=items.filter(i=>i.status==="eligible");
  const created=items.filter(i=>i.status==="created"&&!i.reused);
  const rep=repLabel(target,"en");
  const results=stage==="result";
  const selecting=stage==="select";
  const previewRows=selectedRows.filter(c=>(results?created:eligible).some(i=>i.contactId===c.contactId));
  const canConfirm=ready&&eligible.length>0&&(!targeted || eligible.length===goal&&previewRows.length===goal);
  const panel=useRef<HTMLDivElement>(null);

  function editSelection() {
    const kept=new Set(eligible.map(i=>i.contactId));
    setContacts(contacts.filter(c=>!selected.includes(c.contactId)||kept.has(c.contactId)));
    setSelected(selected.filter(id=>kept.has(id)));
    setError("");setScanNote("");setStage("select");
    panel.current?.scrollTo(0,0);
  }
  function changeRule(next:CountryRule) {
    if(busy)return;
    if(next.mode!==rule.mode||next.primary!==rule.primary||next.secondary!==rule.secondary) {
      // Each server-side country filter has its own cursor. Keep all manual picks visible.
      setStarted(false);setCursor(null);setScanned(0);setQuery("");
    }
    setScanNote("");setError("");setRule(next);
  }
  function fitLimit(max:number) {
    if(rule.count>max)setRule({...rule,count:max});
  }
  function changeOwner(next:SdrKey) {
    setContacts([]);setCursor(null);setScanned(0);setStarted(false);setQuery("");
    const nextRequest=requests.find(r=>r.owner===next);
    fitLimit(nextRequest?Math.min(25,remaining(nextRequest)):25);
    setTarget(next);setLink(true);setSelected([]);setError("");setScanNote("");
  }
  async function load(fill=false) {
    if (busy||controller.current||fill&&(!targeted||!valid||conflict||ready)) return;
    const scan=new AbortController();
    controller.current=scan;
    setBusy(true);setError("");setScanNote("");
    let pool=contacts, after=cursor;
    const max=fill?(fresh?80:scanPages):1;
    const visited=new Set<string|null>();
    function topUp() {
      // Give manually selected companies priority, even if a search hides them.
      const extras=pool.filter(c=>!selected.includes(c.contactId)&&inScope(c));
      const next=pickByCountry(rule,[...selectedRows,...extras]);
      setSelected([...selected,...next.picked.map(c=>c.contactId).filter(id=>!selected.includes(id))]);
      return !next.missing;
    }
    try {
      if(fill&&topUp())return;
      if(started&&!after)return;
      for(let page=1;page<=max;page++) {
        setProgress({page,max});
        visited.add(after);
        const data=await api<WorkspaceCandidatesResponse>(candidatesUrl(rule,after,target,fresh),undefined,scan.signal);
        if(scan.signal.aborted)return;
        if(data.after&&visited.has(data.after))throw new Error("Repeated cursor");
        pool=mergeCompanies(pool,data.items);
        if(fresh&&coverage)pool=newPhones(coverage,pool);
        after=data.after;
        setContacts(pool);setCursor(after);setScanned(n=>n+data.scanned);setStarted(true);
        if(fill&&topUp())return;
        if(!after)return;
      }
      if(fill)setScanNote("More records are available. Select by country again to continue.");
    } catch(err) {
      if(!scan.signal.aborted)setError(issue(err,"Could not verify company history. Please retry."));
    } finally {
      if(scan.signal.aborted)setScanNote("Stopped. Your selection is saved in this dialog.");
      controller.current=null;setProgress(null);setBusy(false);
    }
  }
  async function run(confirm:boolean) {
    const contactIds=confirm?eligible.map(i=>i.contactId):selected;
    if (busy||!ready||confirm&&!canConfirm||!contactIds.length||contactIds.length>limit||!due||due<today) return;
    const countries=Object.fromEntries(selectedRows.filter(c=>contactIds.includes(c.contactId)).map(c=>[c.contactId,c.country||""]));
    if(Object.keys(countries).length!==contactIds.length)return;
    setBusy(true);setWriting(confirm);setError("");
    try {
      const data=await api<AssignmentResult>("assign",{
        owner:target,due,contactIds,confirm,...(linked?{requestId:linked.id}:{}),...(targeted?{countries}:{}),
        ...(fresh?{newNumbers:Object.fromEntries(selectedRows.filter(c=>contactIds.includes(c.contactId)).map(c=>[c.contactId,phoneKey(c.phone)]))}:{}),
      });
      setItems(confirm?[...data.items,...items.filter(i=>i.status!=="eligible")]:data.items);
      setStage(confirm?"result":"review");
      panel.current?.scrollTo(0,0);
      if (confirm) onChanged();
    } catch(err) {
      if((targeted||fresh)&&err instanceof Error&&err.message==="409") {
        setStale(true);
        panel.current?.scrollTo(0,0);
      } else setError(issue(err,confirm?"Assignment unconfirmed. Check existing tasks before retrying.":
        "Preview unavailable. Please retry."));
      if (confirm) {setStage("result");setItems([])}
    } finally {setBusy(false);setWriting(false)}
  }
  return <>
    <div ref={panel} className={styles.body}>
      {stale&&<div role="alert" className={styles.error}>
        The request, country or eligibility changed. Refresh data to discard this selection and check companies again.
        <button type="button" onClick={refresh}>Refresh data</button>
      </div>}
      {selecting ? <>
        {!!requests.length&&<div className={styles.requests}>
          <strong>Open requests</strong>
          {requests.map(r=><button key={r.id} type="button" aria-pressed={!!linked&&linked.id===r.id} disabled={busy||target===r.owner&&link}
            onClick={()=>changeOwner(r.owner)}>{repLabel(r.owner,"en")} · {remaining(r)} left</button>)}
        </div>}
        {fresh&&isNumberOwner(owner)&&<div className={styles.notice} role="status">
          {coverage?<><strong>{rep} · {coverage.byOwner[owner].open} open today · {coverage.byOwner[owner].callable} distinct callable numbers</strong>
            <p>Search {rep}’s accounts only. Skip numbers and companies in either queue today. New tasks leave existing follow-ups in place.</p></>:
            error?"Queue check unavailable":"Checking today’s tasks for Marita and Daniel…"}
        </div>}
        <div className={styles.fields}>
          <label>Assign to<select value={target} onChange={e=>changeOwner(e.target.value as SdrKey)} disabled={busy||fresh}>
            {owners.map(o=><option value={o} key={o}>{repLabel(o,"en")} · {SDR_OWNERS[o].brand}</option>)}
          </select></label>
          <label>Due at end of day in Riyadh
            <input type="date" dir="ltr" value={due} min={today} max="9999-12-31" required disabled={busy||fresh} onChange={e=>setDue(e.target.value)}/>
          </label>
        </div>
        {request&&<div className={styles.notice}>
          <label className={styles.inline}><input type="checkbox" checked={link} disabled={busy} onChange={e=>{
            if(e.target.checked)fitLimit(Math.min(25,remaining(request)));
            setLink(e.target.checked);setScanNote("");
          }}/>
            Count toward the request from {rep} · <bdi dir="ltr">{request.filled} / {request.count}</bdi>
          </label>
          {request.note&&<p dir="auto">{request.note}</p>}
        </div>}
        <div>
          <h3>Companies with no connected calls or active follow-ups</h3>
          <p>Checks the full history of each company and its linked contacts. One call task per company.</p>
        </div>
        <CountryPicker rule={rule} onChange={changeRule} onPick={()=>load(true)} max={limit}
          countries={contacts.map(c=>c.country||"")} disabled={busy} pickDisabled={conflict||ready||stale}/>
        <div className={styles.scan} role="status">
          {targeted&&valid&&!conflict&&!stale&&<p>{ready?"Selection complete. Preview the tasks to check eligibility.":
            <><strong>{picked.shortfall}.</strong> {started&&!cursor?
              "All records checked. Adjust the target or choose All countries for a manual batch.":
              "Select by country keeps your picks and checks up to "+(fresh?80:scanPages)+" more pages."}</>}</p>}
          {conflict&&<div className={styles.error}>Your selection exceeds this target or includes another country.
            Remove the extra companies or choose All countries for a manual batch.</div>}
          {targeted&&query.trim()&&<p>Automatic selection also uses the search text below.</p>}
          {started&&<p>{contacts.filter(c=>matchesCountry(rule,c.country)).length} eligible companies loaded · {scanned} contacts checked in this search</p>}
          {progress?<div className={styles.inline}>
            <progress aria-label="Pages checked" max={progress.max} value={progress.page-1}/>
            <span>Checking page {progress.page} of {progress.max}…</span>
            <button type="button" onClick={()=>controller.current?.abort()}>Stop</button>
          </div>:scanNote&&<p>{scanNote}</p>}
        </div>
        {!!contacts.length&&<>
          <div className={styles.toolbar}>
            <label className={styles.search}><Search size={16} aria-hidden/>
              <input type="search" value={query} disabled={busy} onChange={e=>{setQuery(e.target.value);setScanNote("")}}
                aria-label="Search loaded records" placeholder="Company, name or country"/>
            </label>
            {!targeted&&<button type="button" disabled={!add.length||busy} onClick={()=>setSelected([...selected,...add.map(c=>c.contactId)])}>
              {add.length<unselected.length&&add.length?"Select first":"Select all"} {add.length||""}
            </button>}
            <button type="button" disabled={!selected.length||busy} onClick={()=>{setSelected([]);setScanNote("")}}>Clear</button>
          </div>
          <div className={styles.list}>
            {visible.map(c=>{
              const checked=selected.includes(c.contactId);
              const fits=valid&&!conflict&&selected.length<goal&&(!targeted||
                pickByCountry(rule,[...selectedRows,c]).picked.length===selected.length+1);
              return <div key={c.contactId} className={styles.row} data-selected={checked}>
                <label className={styles.person}>
                  <input type="checkbox" checked={checked} disabled={busy||(!checked&&!fits)}
                    onChange={()=>{setSelected(checked?selected.filter(id=>id!==c.contactId):[...selected,c.contactId]);setScanNote("")}}/>
                  <span><strong dir="auto">{c.company}</strong><small dir="auto">{c.country||"Unknown country"}</small></span>
                  <span><bdi>{contactName(c)}</bdi><small dir="auto">{c.title}</small>{fresh&&<small dir="ltr">{c.phone}</small>}</span>
                </label>
                {c.contactUrl&&<a href={c.contactUrl} target="_blank" rel="noopener noreferrer" aria-label={"Open record for "+contactName(c)}><ExternalLink size={16}/></a>}
              </div>;
            })}
            {!visible.length&&<p>No matches in the loaded records.</p>}
          </div>
        </>}
        {(!started||cursor)?<button type="button" disabled={busy||!valid} onClick={()=>load()}>
          <Search size={16}/>{started?"Check next batch":"Find eligible companies"}
        </button>:<p>All available records checked.</p>}
      </>:<>
        <div className={styles.notice} role="status">
          <strong>{results?(items.length?created.length+" new tasks verified":"Check assignment status"):
            "Review before assigning"}</strong>
          <p>{rep} · <bdi>{due}</bdi> · End of day in Riyadh</p>
          <p>Created by Abdullah{linked?" · Linked to open request":""}</p>
          {!!previewRows.length&&<p>{results?"Assigned":"Eligible"} {previewRows.length} · {mixSummary(previewRows)}</p>}
        </div>
        {!results&&targeted&&!canConfirm?<div role="alert" className={styles.error}>
          {pickByCountry(rule,previewRows).shortfall}. Edit selection to keep eligible companies and fill the remaining places.
        </div>:!results&&<p>Confirm to create call tasks for eligible companies only. No messages will be sent.</p>}
        <div className={styles.list}>
          {items.map(item=>{
            const c=contacts.find(x=>x.contactId===item.contactId);
            const warning=item.status==="blocked"||item.status==="failed";
            return <div key={item.contactId} className={styles.row}>
              <span><strong dir="auto">{c?.company}</strong><small>{c&&<bdi>{contactName(c)}</bdi>} · {c?.country||"Unknown country"}</small>{fresh&&<small dir="ltr">{c?.phone}</small>}</span>
              <div className={styles.outcome} data-warning={warning}>
                {item.status==="eligible"?"Ready to assign":item.status==="created"?
                  (item.reused?"Already exists":"Assigned"):
                  item.status==="blocked"?"Excluded":"Unconfirmed"}
                {item.reason&&<small>{item.reason}</small>}
              </div>
            </div>;
          })}
        </div>
      </>}
      {working&&!progress&&<p role="status">{selecting?"Checking records…":"Creating and verifying tasks…"}</p>}
      {error&&<div role="alert" className={styles.error}>{error} <button type="button" onClick={refresh}>Refresh data</button></div>}
    </div>
    <footer className={styles.footer}>
      {selecting?<>
        <div className={styles.totals}><strong>Selected <bdi dir="ltr">{selected.length} / {goal||limit}</bdi></strong>
          {!!selected.length&&<small>{mixSummary(selectedRows)}</small>}
        </div>
        <button type="button" className={styles.primary} disabled={busy||!ready||!due||due<today} onClick={()=>run(false)}>
          Preview tasks
        </button>
      </>:results?<button type="button" onClick={refresh}><RefreshCw size={15}/>Refresh requests</button>:<>
        <button type="button" disabled={busy} onClick={editSelection}>Edit selection</button>
        <button type="button" className={styles.primary} disabled={busy||!canConfirm} onClick={()=>run(true)}>
          <Check size={16}/>Confirm assignment ({eligible.length})
        </button>
      </>}
    </footer>
  </>;
}
