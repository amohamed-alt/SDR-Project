"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Check, ClipboardPlus, ExternalLink, ListChecks, RefreshCw, Search, X } from "lucide-react";
import { repLabel } from "@/lib/outreach-copy";
import { SDR_OWNERS, type SdrKey } from "@/lib/sdr-owners";
import type { WorkspaceAssignment, WorkspaceCandidate, WorkspaceCandidatesResponse } from "@/lib/workspace-task-types";
import styles from "./WorkspaceAssign.module.css";

type Props = { owner:SdrKey; manager:boolean; lang:"ar"|"en"; today:string; onChanged:()=>void };
type TaskRequest = { id:string; owner:SdrKey; count:number; filled:number; note:string };
type AssignmentResult = { items: WorkspaceAssignment[] };
type Translate = (ar:string, en:string)=>string;
type Stage = "select"|"review"|"result";
const owners = Object.keys(SDR_OWNERS) as SdrKey[];
const translate = (lang:Props["lang"]):Translate => (ar,en)=>lang==="ar"?ar:en;
const remaining = (r:TaskRequest) => r.count - r.filled;
const contactName = (c:WorkspaceCandidate) => [c.firstName,c.lastName].filter(Boolean).join(" ") || c.phone;
const route = "/api/workspace/";

async function api<T>(endpoint:string, payload?:unknown, signal?:AbortSignal):Promise<T> {
  const response = await fetch(route+endpoint, {
    cache:"no-store", signal,
    ...(payload ? {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)} : {}),
  });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

function issue(err:unknown,t:Translate,otherwise:string) {
  if (err instanceof Error) {
    if (err.message==="401" || err.message==="403") return t("راجع صلاحياتك وسجّل الدخول من جديد.","Check your access and sign in again.");
    if (err.message==="409") return t("حالة الطلب أو الإسناد اتغيّرت. حدّث البيانات وراجعها.","The request or assignment changed. Refresh and review before continuing.");
  }
  return otherwise;
}

export function WorkspaceAssign(props:Props) {
  return <WorkspaceAction key={props.owner+"-"+props.manager} {...props}/>;
}
export default WorkspaceAssign;

function WorkspaceAction(props:Props) {
  const { manager,lang } = props;
  const t=translate(lang);
  const dialog=useRef<HTMLDialogElement>(null);
  const title=useId();
  const [open,setOpen]=useState(false);
  const [revision,setRevision]=useState(0);
  const [requests,setRequests]=useState<TaskRequest[] | null>(null);
  const [recipient,setRecipient]=useState(props.owner);
  const [error,setError]=useState("");
  const [writing,setWriting]=useState(false);

  useEffect(()=>{
    const abort=new AbortController();
    api<{items:TaskRequest[]}>("requests",undefined,abort.signal).then(data=>{
      if (!abort.signal.aborted) { setRequests(data.items); setError(""); }
    }).catch(err=>{
      if (!abort.signal.aborted) {
        const tr=translate(lang);
        setError(issue(err,tr,tr("تعذّر تحميل طلبات المهام.","Could not load task requests.")));
      }
    });
    return ()=>abort.abort();
  },[revision,lang]);

  function refresh() {
    setError(""); setRequests(null); setRevision(n=>n+1);
  }
  function launch(target:SdrKey) {
    setRecipient(target); refresh(); setOpen(true); dialog.current?.showModal();
  }
  const pending=requests?.[0];
  return <>
    {manager?<section className={styles.panel}>
      <div className={styles.panelTop}>
        <div><h2>{t("طلبات الفريق","Team requests")}</h2>
          <p>{t("وزّع مهام الاتصال على الشركات اللي مفيش معاها مكالمة متصلة أو متابعة مفتوحة.","Assign call tasks for companies with no connected calls or open follow-ups.")}</p>
        </div>
        <button className={styles.trigger} aria-haspopup="dialog" type="button" onClick={()=>launch(props.owner)}>
          <ListChecks size={17} aria-hidden/>{t("توزيع المهام","Assign tasks")}
        </button>
      </div>
      {error?<div role="alert" className={styles.error}>{error}</div>:!requests?<p role="status">{t("بنراجع الطلبات…","Checking requests…")}</p>:
        !requests.length?<p>{t("مفيش طلبات مفتوحة دلوقتي.","No open requests right now.")}</p>:
        <div className={styles.openList}>
          {requests.map(r=><article key={r.id}>
            <div className={styles.panelTop}>
              <strong>{repLabel(r.owner,lang)}</strong>
              <small><bdi dir="ltr">{r.filled} / {r.count}</bdi> {t("اتسندت","assigned")}</small>
            </div>
            <progress value={r.filled} max={r.count} aria-label={repLabel(r.owner,lang)}/>
            {r.note&&<p dir="auto">{r.note}</p>}
            <button type="button" className={styles.respond} onClick={()=>launch(r.owner)} aria-haspopup="dialog">
              {t("استكمال الطلب","Fill request")} · {remaining(r)} {t("متبقي","left")}
            </button>
          </article>)}
        </div>}
      <button className={styles.reload} type="button" onClick={refresh} disabled={!error&&!requests}><RefreshCw size={15}/>{t("تحديث الطلبات","Refresh requests")}</button>
    </section>:<button className={styles.trigger} type="button" aria-haspopup="dialog" onClick={()=>launch(props.owner)} dir={lang==="ar"?"rtl":"ltr"}>
      <ClipboardPlus size={17} aria-hidden/>{pending?t("طلبي","My request"):t("طلب مهام","Request tasks")}
      {pending&&<bdi dir="ltr">{pending.filled} / {pending.count}</bdi>}
    </button>}
    <dialog ref={dialog} className={styles.modal} data-wide={manager} aria-labelledby={title} lang={lang}
      dir={lang==="ar"?"rtl":"ltr"} onCancel={e=>{if(writing)e.preventDefault()}} onClose={()=>{setOpen(false);if(manager)refresh()}}>
      <header className={styles.header}>
        <h2 id={title}>{manager?t("توزيع مهام الاتصال","Assign call tasks"):t("طلب مهام إضافية","Request more tasks")}</h2>
        <button type="button" className={styles.close} aria-label={t("إغلاق","Close")} disabled={writing} onClick={()=>dialog.current?.close()}><X size={19}/></button>
      </header>
      {open && (error?<div className={styles.body}>
        <p role="alert" className={styles.error}>{error}</p>
        <button type="button" onClick={refresh}><RefreshCw size={15}/>{t("حاول تاني","Retry")}</button>
      </div>:!requests?<div className={styles.body} role="status">{t("بنراجع الطلبات…","Checking requests…")}</div>:
      manager?<ManagerForm {...props} owner={recipient} requests={requests} setWriting={setWriting} refresh={refresh}/>:
      <RequestForm t={t} request={pending} writing={writing} setWriting={setWriting} refresh={refresh}
        onCreated={r=>{setRequests([r]); props.onChanged()}}/>)}
    </dialog>
  </>;
}

function RequestForm({request,t,writing,setWriting,onCreated,refresh}:{
  request?:TaskRequest; t:Translate; writing:boolean; setWriting:(v:boolean)=>void;
  onCreated:(r:TaskRequest)=>void; refresh:()=>void;
}) {
  const [error,setError]=useState("");
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (writing || request) return;
    const data=new FormData(e.currentTarget);
    setWriting(true);setError("");
    try {
      onCreated(await api<TaskRequest>("requests",{count:Number(data.get("count")),note:String(data.get("note")||"").trim()}));
    } catch(err) {
      setError(issue(err,t,t("ماقدرناش نأكد حفظ الطلب. راجع حالته قبل المحاولة تاني.","Could not confirm your request. Check its status before retrying.")));
    } finally {setWriting(false)}
  }
  if (request) return <div className={styles.body}>
    <div className={styles.notice} role="status">
      <strong>{t("طلبك مفتوح عند عبدالله","Abdullah has your request")}</strong>
      <progress max={request.count} value={request.filled} aria-label={t("المهام المسندة","Assigned tasks")}/>
      <p>{t("اتسند لك","Assigned")} <bdi dir="ltr">{request.filled} / {request.count}</bdi> · {t("المتبقي","Remaining")} {remaining(request)}</p>
      {request.note&&<p dir="auto">{request.note}</p>}
    </div>
    <button type="button" onClick={refresh}><RefreshCw size={15}/>{t("تحديث الحالة","Refresh status")}</button>
  </div>;
  return <form className={styles.body} onSubmit={submit}>
    <p>{t("عبدالله هيراجع طلبك ويوزّع المهام عليك.","Abdullah will review your request and assign the tasks.")}</p>
    <label>{t("عدد المهام المطلوبة","Number of tasks")}<input required type="number" name="count" min={1} max={500} step={1} defaultValue={10} disabled={writing}/></label>
    <label>{t("ملاحظة لعبدالله، اختياري","Note for Abdullah, optional")}
      <textarea rows={3} name="note" dir="auto" maxLength={320} disabled={writing}
        placeholder={t("مثلاً، شركات في السعودية","For example, companies in Saudi Arabia")}/>
    </label>
    {error&&<div role="alert" className={styles.error}>{error} <button type="button" onClick={refresh}>{t("مراجعة الحالة","Check status")}</button></div>}
    <button type="submit" className={styles.primary} disabled={writing}>{writing?t("بنحفظ الطلب…","Saving request…"):t("إرسال الطلب لعبدالله","Send request to Abdullah")}</button>
  </form>;
}

function ManagerForm({owner,lang,today,onChanged,requests,setWriting,refresh}:Props&{
  requests:TaskRequest[]; setWriting:(v:boolean)=>void; refresh:()=>void;
}) {
  const t=translate(lang);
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
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const request=requests.find(r=>r.owner===target);
  const linked=link&&request;
  const limit=linked?Math.min(25,remaining(linked)):25;
  const visible=contacts.filter(c=>[c.company,contactName(c),c.country,c.title].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const unselected=visible.filter(c=>!selected.includes(c.contactId));
  const add=unselected.slice(0,limit-selected.length);
  const eligible=items.filter(i=>i.status==="eligible");
  const created=items.filter(i=>i.status==="created"&&!i.reused);
  const rep=repLabel(target,lang);
  const results=stage==="result";
  const selecting=stage==="select";
  const panel=useRef<HTMLDivElement>(null);

  function changeOwner(next:SdrKey) {
    setTarget(next);setLink(true);setSelected([]);setError("");
  }
  async function load() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const data=await api<WorkspaceCandidatesResponse>("candidates"+(cursor?"?after="+encodeURIComponent(cursor):""));
      const seen=new Set(contacts.map(c=>c.companyId));
      setContacts([...contacts,...data.items.filter(c=>!seen.has(c.companyId))]);
      setCursor(data.after); setScanned(n=>n+data.scanned); setStarted(true);
    } catch(err) {
      setError(issue(err,t,t("تعذّر التحقق من سجل الشركات. حاول تاني.","Could not verify company history. Please retry.")));
    } finally {setBusy(false)}
  }
  async function run(confirm:boolean) {
    const contactIds=confirm?eligible.map(i=>i.contactId):selected;
    if (busy||!contactIds.length||contactIds.length>limit||!due||due<today) return;
    setBusy(true);setWriting(confirm);setError("");
    try {
      const data=await api<AssignmentResult>("assign",{
        owner:target,due,contactIds,confirm,...(linked?{requestId:linked.id}:{}),
      });
      setItems(confirm?[...data.items,...items.filter(i=>i.status!=="eligible")]:data.items);
      setStage(confirm?"result":"review");
      panel.current?.scrollTo(0,0);
      if (confirm) onChanged();
    } catch(err) {
      setError(issue(err,t,confirm?t("نتيجة الإسناد مش مؤكدة. راجع المهام قبل أي محاولة تانية.","Assignment unconfirmed. Check existing tasks before retrying."):
        t("تعذّرت مراجعة المهام. جرّب تاني.","Preview unavailable. Please retry.")));
      if (confirm) {setStage("result");setItems([])}
    } finally {setBusy(false);setWriting(false)}
  }
  return <>
    <div ref={panel} className={styles.body}>
      {selecting ? <>
        {!!requests.length&&<div className={styles.requests}>
          <strong>{t("طلبات مفتوحة","Open requests")}</strong>
          {requests.map(r=><button key={r.id} type="button" aria-pressed={!!linked&&linked.id===r.id} disabled={busy||target===r.owner&&link}
            onClick={()=>changeOwner(r.owner)}>{repLabel(r.owner,lang)} · {remaining(r)} {t("متبقي","left")}</button>)}
        </div>}
        <div className={styles.fields}>
          <label>{t("إسناد إلى","Assign to")}<select value={target} onChange={e=>changeOwner(e.target.value as SdrKey)} disabled={busy}>
            {owners.map(o=><option value={o} key={o}>{repLabel(o,lang)} · {SDR_OWNERS[o].brand}</option>)}
          </select></label>
          <label>{t("الاستحقاق بنهاية يوم الرياض","Due at end of day in Riyadh")}
            <input type="date" dir="ltr" value={due} min={today} max="9999-12-31" required disabled={busy} onChange={e=>setDue(e.target.value)}/>
          </label>
        </div>
        {request&&<div className={styles.notice}>
          <label className={styles.inline}><input type="checkbox" checked={link} disabled={busy} onChange={e=>{setLink(e.target.checked);setSelected([])}}/>
            {t("احسب المهام ضمن طلب","Count toward the request from")} {rep} · <bdi dir="ltr">{request.filled} / {request.count}</bdi>
          </label>
          {request.note&&<p dir="auto">{request.note}</p>}
        </div>}
        <div>
          <h3>{t("شركات من غير مكالمات متصلة أو متابعة مفتوحة","Companies with no connected calls or active follow-ups")}</h3>
          <p>{t("بنراجع سجل الشركة وكل جهات الاتصال المرتبطة بيها من البداية. مهمة اتصال واحدة لكل شركة.","Checks the full history of each company and its linked contacts. One call task per company.")}</p>
        </div>
        {started&&<p role="status">{contacts.length} {t("شركة مؤهلة بعد مراجعة","eligible companies after checking")} {scanned} {t("جهة اتصال","contacts")}</p>}
        {!!contacts.length&&<>
          <div className={styles.toolbar}>
            <label className={styles.search}><Search size={16} aria-hidden/>
              <input type="search" value={query} onChange={e=>setQuery(e.target.value)}
                aria-label={t("بحث في النتائج المحمّلة","Search loaded records")} placeholder={t("شركة أو اسم أو بلد","Company, name or country")}/>
            </label>
            <button type="button" disabled={!add.length||busy} onClick={()=>setSelected([...selected,...add.map(c=>c.contactId)])}>
              {add.length<unselected.length&&add.length?t("اختيار أول","Select first"):t("تحديد الكل","Select all")} {add.length||""}
            </button>
            <button type="button" disabled={!selected.length||busy} onClick={()=>setSelected([])}>{t("إلغاء التحديد","Clear")}</button>
          </div>
          <div className={styles.list}>
            {visible.map(c=>{
              const checked=selected.includes(c.contactId);
              return <div key={c.contactId} className={styles.row} data-selected={checked}>
                <label className={styles.person}>
                  <input type="checkbox" checked={checked} disabled={busy||(!checked&&selected.length>=limit)}
                    onChange={()=>setSelected(checked?selected.filter(id=>id!==c.contactId):[...selected,c.contactId])}/>
                  <span><strong dir="auto">{c.company}</strong><small dir="auto">{c.country}</small></span>
                  <span><bdi>{contactName(c)}</bdi><small dir="auto">{c.title}</small></span>
                </label>
                {c.contactUrl&&<a href={c.contactUrl} target="_blank" rel="noopener noreferrer" aria-label={t("فتح سجل ","Open record for ")+contactName(c)}><ExternalLink size={16}/></a>}
              </div>;
            })}
            {!visible.length&&<p>{t("مفيش نتائج مطابقة في السجلات المحمّلة.","No matches in the loaded records.")}</p>}
          </div>
        </>}
        {(!started||cursor)?<button type="button" disabled={busy} onClick={load}>
          <Search size={16}/>{started?t("فحص الدفعة التالية","Check next batch"):t("عرض الشركات المؤهلة","Find eligible companies")}
        </button>:<p>{t("تم فحص كل السجلات المتاحة.","All available records checked.")}</p>}
      </>:<>
        <div className={styles.notice} role="status">
          <strong>{results?(items.length?created.length+" "+t("مهام جديدة مؤكدة","new tasks verified"):t("راجع حالة الإسناد","Check assignment status")):
            t("مراجعة قبل الإسناد","Review before assigning")}</strong>
          <p>{rep} · <bdi>{due}</bdi> · {t("نهاية اليوم بتوقيت الرياض","End of day in Riyadh")}</p>
          <p>{t("المُسنِد عبدالله","Assigned by Abdullah")}{linked?" · "+t("ضمن الطلب المفتوح","Linked to open request"):""}</p>
        </div>
        {!results&&<p>{t("التأكيد هينشئ مهام اتصال للشركات المؤهلة فقط. مفيش رسائل هتتبعت.","Confirm to create call tasks for eligible companies only. No messages will be sent.")}</p>}
        <div className={styles.list}>
          {items.map(item=>{
            const c=contacts.find(x=>x.contactId===item.contactId);
            const warning=item.status==="blocked"||item.status==="failed";
            return <div key={item.contactId} className={styles.row}>
              <span><strong dir="auto">{c?.company}</strong><small dir="auto">{c&&contactName(c)}</small></span>
              <div className={styles.outcome} data-warning={warning}>
                {item.status==="eligible"?t("جاهزة للإسناد","Ready to assign"):item.status==="created"?
                  (item.reused?t("موجودة بالفعل","Already exists"):t("تم الإسناد","Assigned")):
                  item.status==="blocked"?t("مستبعدة","Excluded"):t("غير مؤكدة","Unconfirmed")}
                {item.reason&&<small>{reasonText(item.reason,t)}</small>}
              </div>
            </div>;
          })}
        </div>
      </>}
      {busy&&<p role="status">{selecting?t("بنراجع السجلات…","Checking records…"):t("بننشئ المهام ونتأكد منها…","Creating and verifying tasks…")}</p>}
      {error&&<div role="alert" className={styles.error}>{error} <button type="button" onClick={refresh}>{t("تحديث البيانات","Refresh data")}</button></div>}
    </div>
    <footer className={styles.footer}>
      {selecting?<>
        <strong>{t("المحدد","Selected")} <bdi dir="ltr">{selected.length} / {limit}</bdi></strong>
        <button type="button" className={styles.primary} disabled={busy||!selected.length||!due||due<today} onClick={()=>run(false)}>
          {t("مراجعة المهام","Preview tasks")}
        </button>
      </>:results?<button type="button" onClick={refresh}><RefreshCw size={15}/>{t("تحديث الطلبات","Refresh requests")}</button>:<>
        <button type="button" disabled={busy} onClick={()=>{setError("");setStage("select")}}>{t("تعديل الاختيار","Edit selection")}</button>
        <button type="button" className={styles.primary} disabled={busy||!eligible.length} onClick={()=>run(true)}>
          <Check size={16}/>{t("تأكيد الإسناد","Confirm assignment")} ({eligible.length})
        </button>
      </>}
    </footer>
  </>;
}

function reasonText(reason:string,t:Translate) {
  const translations:Record<string,string>={
    "Primary company or contact could not be verified.":"تعذّر تأكيد الشركة أو جهة الاتصال.",
    "Contact is suppressed or disqualified.":"التواصل موقوف أو جهة الاتصال غير مؤهلة.",
    "A usable phone is required for a call task.":"مفيش رقم صالح للاتصال.",
    "Incomplete company history.":"سجل الشركة ناقص.",
    "Active follow-up or next activity.":"في متابعة أو نشاط قادم.",
    "Unconfirmed call or task history.":"سجل المكالمات أو المهام غير مؤكد.",
    "A connected call or human conversation exists.":"في مكالمة متصلة أو محادثة سابقة.",
    "Unconfirmed call outcome.":"نتيجة مكالمة سابقة غير مؤكدة.",
    "Wrong number recorded for this contact.":"الرقم متسجّل كرقم خاطئ.",
    "Open or unverified follow-up task.":"في مهمة متابعة مفتوحة أو غير مؤكدة.",
    "Company already selected.":"تم اختيار الشركة بالفعل.",
    "Coverage changed, assignment reserved or already created. Review HubSpot.":"حالة الشركة اتغيّرت أو المهمة محجوزة أو موجودة. راجع المهام.",
    "Creation unconfirmed. Check HubSpot before retrying.":"تعذّر تأكيد إنشاء المهمة. راجع المهام قبل المحاولة تاني.",
  };
  return t(translations[reason]||"راجع حالة المهمة قبل المحاولة تاني.",reason);
}
