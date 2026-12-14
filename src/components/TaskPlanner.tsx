"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CalendarDays, CalendarRange, CheckCircle2, ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { SDR_OWNERS, type SdrKey } from "@/lib/sdr-owners";
import type { TaskKind } from "@/lib/workspace-task-kind";
import type { PlanItem, PlanList, PlanPreview, PlanResult } from "@/lib/workspace-plan-types";
import { type CountryRule, defaultRule, matchesCountry, mixSummary, pickByCountry } from "@/lib/country-mix";
import { CountryPicker } from "./CountryPicker";
import { AccountTransfer } from "./AccountTransfer";
import { LeadInventory } from "./LeadInventory";
import s from "./TaskPlanner.module.css";

type Props = { owner: SdrKey; today: string; onChanged: () => void; stockRequest?:{id:string;remaining:number} };
type Scope = "overdue" | "all";
type Review = { plan: PlanPreview; expires: number };
type Change = PlanResult["results"][number];
type Outcome = Change | { id: string; status: "unknown" | "pending"; reason?: string };
type PendingSelection = { nextRule: CountryRule } | { picked: PlanItem[]; shortfall: string };

const endpoint = "/api/workspace/plan";
const labels: Record<TaskKind, string> = { followup: "Follow-up", new: "New", unknown: "Unclassified" };
const statuses: Record<Outcome["status"], string> = {
  updated: "Updated", unchanged: "Unchanged", skipped: "Skipped", failed: "Failed", unknown: "Unconfirmed", pending: "Not attempted",
};
const maxItems = 500;
const pageSize = 30;
const batchSize = 25;
const week = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const workweek = [0, 1, 2, 3, 4];
const number = (n: number) => n.toLocaleString("en-US");
const date = (day: string) => new Date(day + "T12:00:00Z");
const weekday = (day: string) => date(day).getUTCDay();
const short = (day: string) => date(day).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const stamp = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Riyadh" });
const due = (value: string) => value ? stamp.format(new Date(value)) : "No due date";

function plus(day: string, offset: number) {
  const d = date(day);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}
function firstFive(today: string) {
  return Array.from({ length: 7 }, (_, i) => plus(today, i)).filter(day => weekday(day) < 5);
}
function daysIn(from: string, to: string, today: string) {
  if (!from || !to || to < from || from < today || to > plus(today, 90)) return [];
  const days = [];
  for (let day = from; day <= to; day = plus(day, 1)) days.push(day);
  return days;
}

async function request<T>(query: string, payload?: unknown, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(65_000);
  const response = await fetch(endpoint + query, {
    signal: signal ? AbortSignal.any([timeout, signal]) : timeout, cache: "no-store",
    ...(payload ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) } : {}),
  });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

async function requestPreview(payload: unknown, signal: AbortSignal): Promise<Review> {
  // Start the countdown when the request leaves so a slow response can't
  // extend the preview beyond the server's 20-minute lifetime.
  const expires = Date.now() + 20 * 60_000;
  const plan = await request<PlanPreview>("", payload, signal);
  return { plan, expires };
}

function errorMessage(err: unknown) {
  switch (err instanceof Error ? err.message : "") {
    case "401": case "403": return "Check your access and sign in as manager again.";
    case "409": return "The tasks or the preview changed. Reload tasks and review a fresh schedule.";
    case "400": return "Check the selected tasks and dates, then preview again.";
    case "429": return "Too many requests. Wait a moment before reloading your tasks.";
    default: return "HubSpot did not confirm the request. Refresh the task list before trying again.";
  }
}

function Filters({ from, to, today, days, onRange, onDays }: {
  from: string; to: string; today: string; days: string[];
  onRange: (from: string, to: string) => void; onDays: (days: string[]) => void;
}) {
  const dates = daysIn(from, to, today);
  const end = plus(today, 90);
  const first = firstFive(today);
  return <section className={s.panel}>
    <div className={s.row}>
      <h3><CalendarDays size={18}/> Choose dates</h3>
      <div className={s.segment}>
        <button aria-pressed={days.length === 1 && days[0] === today}
          onClick={() => { onRange(today, today); onDays([today]); }}>Today</button>
        <button aria-pressed={first.join() === days.join()} onClick={() => onRange(first[0], first[4])}>Next 5 workdays</button>
      </div>
    </div>
    <div className={s.pair}>
      <label>Start date<input type="date" min={today} max={end} value={from} onChange={e => onRange(e.target.value, to)}/></label>
      <label>End date<input type="date" min={from || today} max={end} value={to} onChange={e => onRange(from, e.target.value)}/></label>
    </div>
    <p>Choose weekdays or individual dates. Up to 31 dates in the next 90 days, Riyadh time.</p>
    {!dates.length ? <p className={s.error}>Choose a valid range between {short(today)} and {short(end)}.</p> : <>
      <div className={s.calendar} aria-label="Available dates">
        {week.map((name, i) => {
          const group = dates.filter(day => weekday(day) === i);
          const selected = group.length > 0 && group.every(day => days.includes(day));
          return <button key={name} className={s.weekday} disabled={!group.length} aria-pressed={selected}
            aria-label={"Toggle " + name} onClick={() => onDays(selected ? days.filter(day => !group.includes(day)) :
              [...new Set([...days, ...group])].sort())}>{name}</button>;
        })}
        {dates.map((day, i) => <button key={day} className={s.date} style={{ gridColumnStart: i ? undefined : weekday(day) + 1 }}
          aria-label={week[weekday(day)] + " " + short(day)} aria-pressed={days.includes(day)}
          onClick={() => onDays(days.includes(day) ? days.filter(d => d !== day) : [...days, day].sort())}>
          <b>{Number(day.slice(-2))}</b><span>{short(day).split(" ")[1]}</span>
        </button>)}
      </div>
      <div className={s.row}><b>{days.length} {days.length === 1 ? "date" : "dates"} selected</b>
        <button className={s.text} onClick={() => onDays([])} disabled={!days.length}>Clear dates</button></div>
      {days.length > 31 && <p className={s.error}>Remove {days.length - 31} dates to preview the schedule.</p>}
    </>}
  </section>;
}

function TaskPlannerDialog({ owner, today, onChanged, close, stockRequest, quick }: Props & { close: () => void; quick:boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [scope, setScope] = useState<Scope>("overdue");
  const [revision, reload] = useState(0);
  const [list, setList] = useState<PlanList>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [direct, setDirect] = useState(quick);
  const [empty, setEmpty] = useState("");
  const [fillPreview, setFillPreview] = useState(false);
  const [term, search] = useState("");
  const [page, show] = useState(0);
  const [selected, select] = useState<Set<string>>(new Set());
  const [rule, setRule] = useState<CountryRule>(() => defaultRule(75));
  const [pending, setPending] = useState<PendingSelection>();
  const [selectionNote, setSelectionNote] = useState<string>();
  const [start, startAt] = useState(firstFive(today)[0]);
  const [end, endAt] = useState(firstFive(today)[4]);
  const [days, choose] = useState(firstFive(today));
  const [review, setReview] = useState<Review>();
  const [updating, setUpdating] = useState(false);
  const [outcomes, save] = useState<Outcome[]>();
  const [confirmed, confirm] = useState(false);
  const [expired, setExpired] = useState(false);
  const [stop, setStop] = useState(false);
  const writing = useRef(false);
  const stopping = useRef(false);
  const loading = useRef<AbortController | null>(null);
  const rep = SDR_OWNERS[owner];
  const clock = list?.today ?? today;
  const base = "?" + new URLSearchParams({ owner, scope });
  const matchesQuery = (item: PlanItem) => item.kind === "new" &&
    (item.subject + " " + item.id).toLowerCase().includes(term.trim().toLowerCase());
  const matches = (item: PlanItem) => matchesQuery(item) && matchesCountry(rule, item.country);
  const rows = list?.items ?? [];
  const filtered = rows.filter(matches);
  const chosen = rows.filter(item => selected.has(item.id));
  const visible = filtered.slice(page * pageSize, (page + 1) * pageSize);
  const hidden = selected.size - filtered.filter(row => selected.has(row.id)).length;
  const locked = !!busy || !list || !!pending;
  const needsMix = rule.mode === "mix" && selectionNote === undefined;
  const readOnly = !!outcomes;
  const tooMany = filtered.length > maxItems || (rule.mode === "all" && !term.trim() && (list?.total ?? 0) - (list?.protectedCount ?? 0) > maxItems);
  const area = useRef<HTMLDivElement>(null);
  const tasks = useRef<HTMLDivElement>(null);

  function changeRange(from: string, to: string, date = clock) {
    startAt(from); endAt(to);
    choose(daysIn(from, to, date).filter(day => workweek.includes(weekday(day))));
  }

  useEffect(() => {
    const element = ref.current!;
    element.showModal();
    const preventLeave = (event: BeforeUnloadEvent) => {
      if (writing.current) { event.preventDefault(); event.returnValue = true; }
    };
    window.addEventListener("beforeunload", preventLeave);
    return () => {
      loading.current?.abort();
      window.removeEventListener("beforeunload", preventLeave);
      element.close();
    };
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    loading.current = abort;
    if (direct) {
      requestPreview({action:"fill",owner,requestId:stockRequest?.id},abort.signal).then(result=>{
        if(abort.signal.aborted)return;
        if("empty" in result.plan){setEmpty(String(result.plan.empty));return;}
        if(!result.plan.token||!result.plan.moves.length)throw new Error("409");
        setReview(result); setFillPreview(true);
      }).catch(err=>{if(!abort.signal.aborted)setError(errorMessage(err))});
      return ()=>abort.abort();
    }
    request<PlanList>(base, undefined, abort.signal).then(result => {
      if (abort.signal.aborted) return;
      if (result.owner !== owner) throw new Error("409");
      setList(result);
      const first = firstFive(result.today);
      startAt(first[0]); endAt(first[4]); choose(first);
    }).catch(err => { if (!abort.signal.aborted) setError(errorMessage(err)); });
    return () => abort.abort();
  }, [base, revision, owner, direct, stockRequest?.id]);

  useEffect(() => {
    area.current?.scrollTo(0, 0);
    if (!review || readOnly) return;
    const timer = setTimeout(() => setExpired(true), Math.max(0, review.expires - Date.now()));
    return () => clearTimeout(timer);
  }, [review, readOnly]);
  useEffect(() => { tasks.current?.scrollTo(0, 0); }, [page, term, rule]);

  function reset(next: Scope) {
    if (writing.current) return;
    loading.current?.abort();
    setScope(next); reload(value => value + 1); setList(undefined); setError(""); setBusy("");
    select(new Set()); setDirect(!!stockRequest); setEmpty(""); setFillPreview(false); search(""); show(0); setReview(undefined); confirm(false);
    setRule(defaultRule(75)); setPending(undefined); setSelectionNote(undefined);
    save(undefined); setExpired(false); setStop(false); stopping.current = false;
  }

  function changeRule(next: CountryRule) {
    if (chosen.some(row => !matchesCountry(next, row.country))) {
      setPending({ nextRule: next });
      return;
    }
    setError(""); setRule(next); show(0); setSelectionNote(undefined);
  }

  function acceptSelection(picked: PlanItem[], shortfall: string) {
    select(new Set(picked.map(row => row.id)));
    setSelectionNote(shortfall); setPending(undefined); show(0); setError("");
  }

  async function readMore(mode: "all" | "next" | "select" | "country") {
    if (locked || !list) return;
    const abort = new AbortController();
    loading.current = abort;
    setError(""); setBusy("Loading matching tasks…");
    try {
      let data = list;
      let matching = filtered;
      const seen = new Set(rows.map(item => item.id));
      const cursors = new Set<string>();
      while (data.after && (mode !== "select" || matching.length < (tooMany ? maxItems : maxItems + 1))) {
        if (mode === "country" && !pickByCountry(rule, matching).missing) break;
        if (cursors.has(data.after)) throw new Error("409");
        cursors.add(data.after);
        const next = await request<PlanList>(base + "&after=" + encodeURIComponent(data.after), undefined, abort.signal);
        if (abort.signal.aborted) return;
        if (next.owner !== owner || next.today !== data.today) throw new Error("409");
        const added = next.items.filter(item => {
          if (seen.has(item.id)) return false;
          seen.add(item.id); return true;
        });
        data = { ...next, items: [...data.items, ...added], protectedCount:(data.protectedCount||0)+(next.protectedCount||0) };
        setList(data);
        matching = [...matching, ...added.filter(matches)];
        setBusy("Checked " + number(data.items.length+data.protectedCount) + " of " + number(data.total) + " tasks…");
        if (mode === "next") break;
      }
      if (mode === "country") {
        const { picked, missing, shortfall } = pickByCountry(rule, matching);
        const ids = new Set(picked.map(item => item.id));
        if (!picked.length) setError(shortfall || "No tasks match your country selection.");
        else if (missing || chosen.some(item => !ids.has(item.id))) setPending({ picked, shortfall });
        else acceptSelection(picked, "");
      }
      if (mode === "select") {
        const ids = new Set(matching.slice(0, maxItems).map(item => item.id));
        if (matching.length > maxItems && !tooMany) setError("More than 500 tasks match. Narrow the filters or select the first 500.");
        else if (new Set([...selected, ...ids]).size > maxItems) setError("This selection would exceed 500 tasks. Clear the existing selection first.");
        else { select(new Set([...selected, ...ids])); setSelectionNote(undefined); }
      }
      if (mode === "next" && matching.length > filtered.length) show(Math.floor(filtered.length / pageSize));
    } catch (err) { if (!abort.signal.aborted) setError(errorMessage(err)); }
    finally { if (!abort.signal.aborted) setBusy(""); }
  }

  async function topUp() {
    if(locked)return;
    const abort=new AbortController();
    loading.current=abort; setError(""); setBusy("Checking current workload and available new tasks…");
    try {
      const result=await requestPreview({action:"fill",owner,rule},abort.signal);
      if(abort.signal.aborted)return;
      if("empty" in result.plan){setError(String(result.plan.empty));return;}
      if(!result.plan.token||!result.plan.moves.length)throw new Error("409");
      setExpired(false);confirm(false);setFillPreview(true);setReview(result);
    }catch(err){if(!abort.signal.aborted)setError(errorMessage(err))}
    finally{if(!abort.signal.aborted)setBusy("")}
  }

  async function preview() {
    if (locked || needsMix || !chosen.length || chosen.some(row => !matchesCountry(rule, row.country)) ||
      days.length < 1 || days.length > 31) return;
    const abort = new AbortController();
    loading.current = abort;
    setBusy("Checking the current HubSpot workload…"); setError("");
    try {
      const { plan, expires } = await requestPreview({
        action: "preview", owner, scope, dates: days,
        items: chosen.map(({ id, due, updated, country }) => ({ id, due, updated, country: country ?? "" })),
      }, abort.signal);
      if (abort.signal.aborted) return;
      const countries = new Map(chosen.map(row => [row.id, row.country ?? ""]));
      if (!plan.token || plan.moves.length !== chosen.length || new Set(plan.moves.map(move => move.id)).size !== chosen.length ||
        plan.moves.some(move => !selected.has(move.id) || !days.includes(move.day) || (move.country ?? "") !== countries.get(move.id))) throw new Error("409");
      setExpired(false); confirm(false);
      setReview({ plan, expires });
    } catch (err) { if (!abort.signal.aborted) setError(errorMessage(err)); }
    finally { if (!abort.signal.aborted) setBusy(""); }
  }

  async function apply() {
    if (writing.current || !review || !confirmed || readOnly || expired || Date.now() >= review.expires) return;
    const { moves, token } = review.plan;
    writing.current = true;
    setUpdating(true); setError(""); save([]);
    const results: Outcome[] = [];
    try {
      for (let offset = 0; offset < moves.length; offset += batchSize) {
        if (stopping.current || Date.now() >= review.expires) {
          setError(stopping.current ? "Stopped after the last batch." : "This preview expired. Review a new schedule for the remaining tasks.");
          break;
        }
        const batch = moves.slice(offset, offset + batchSize);
        try {
          const response = await request<PlanResult>("", { action: "apply", owner, token, offset, confirm: true });
          const byId = new Map(response.results.map(change => [change.id, change]));
          results.push(...batch.map(({ id }): Outcome => byId.get(id) ?? { id, status: "unknown" }));
          save([...results]);
          if (results.some(row => row.status === "unknown" || row.status === "failed")) {
            setError("Some updates were not confirmed. Check HubSpot before continuing.");
            break;
          }
        } catch (err) {
          const rejected = err instanceof Error && ["400", "401", "403", "409", "429"].includes(err.message);
          results.push(...batch.map(({ id }): Outcome => ({ id, status: rejected ? "skipped" : "unknown" })));
          setError(errorMessage(err));
          break;
        }
      }
    } finally {
      // Never repeat a write after an ambiguous failure, even if a batch only partly succeeded.
      results.push(...moves.slice(results.length).map(({ id }): Outcome => ({ id, status: "pending" })));
      save([...results]); setUpdating(false); writing.current = false;
      if (!stockRequest && results.some(item => item.status === "updated" || item.status === "unknown")) onChanged();
    }
  }

  const errors = error && <div className={s.error} role="alert">{error}
    {!readOnly && <button className={s.text} onClick={() => reset(scope)}>Reload tasks</button>}</div>;
  const count = review?.plan.moves.length ?? selected.size;
  const unchanged = review?.plan.moves.filter(item => item.due === item.target).length || 0;
  return <dialog ref={ref} className={s.dialog} aria-labelledby={title}
    onCancel={event => { event.preventDefault(); if (!writing.current) close(); }}>
    <header className={s.row}>
      <div>
        <span className={s.eyebrow}>{rep.name} · {rep.brand} · HubSpot</span>
        <h2 id={title}>{updating ? "Updating due dates" : readOnly ? "Schedule results" : review ? "Review schedule" : direct ? "Fill today's queue" : "Plan open tasks"}</h2>
      </div>
      <button aria-label="Close" className={s.light} disabled={updating} onClick={close}><X size={18}/></button>
    </header>
    <div className={s.body} ref={area}>
      {!review && direct ? <div className={s.tip} role="status">{empty||error||"Checking today's queue and available stock…"}</div> : !review ? <>
        <div className={s.columns}>
          <section className={s.panel}>
            <div className={s.row}>
              <h3>Choose tasks</h3>
              <div className={s.segment}>
                {(["overdue", "all"] as const).map(key => <button key={key} aria-pressed={scope === key}
                  disabled={!!busy || !!pending} onClick={() => { if (scope !== key) reset(key); }}>{key === "overdue" ? "Overdue" : "All open"}</button>)}
              </div>
            </div>
            <p>{rows.length} managed new · {list?.protectedCount||0} protected in checked pages. Follow-ups, rep-created work and unverified tasks stay fixed.</p>
              <label className={s.search}><Search size={16}/><input type="search" aria-label="Search tasks" value={term} disabled={locked}
                placeholder="Search subject or task ID" onChange={e => { search(e.target.value); show(0); setError(""); }}/></label>
            <CountryPicker rule={rule} onChange={changeRule} onPick={() => readMore("country")} max={maxItems}
              countries={rows.filter(matchesQuery).map(row => row.country || "")} disabled={locked}/>
            <div className={s.row}>
              {rule.mode === "mix" ? <p>Use “Select by country” to apply both shares.</p> :
                <button className={s.text} disabled={locked || (!filtered.length && !list?.after)} onClick={() => readMore("select")}>
                {tooMany ? "Select first 500" : "Select all matching"}
              </button>}
              <button className={s.text} disabled={locked || !selected.size} onClick={() => { select(new Set()); setError(""); setSelectionNote(undefined); }}>Clear selection</button>
            </div>
            {!list ? !error && <p role="status">Loading tasks from HubSpot…</p> : <>
              <div className={s.taskList} ref={tasks}>
                {visible.map(row => <label key={row.id} className={s.task}>
                  <input type="checkbox" checked={selected.has(row.id)} disabled={locked || rule.mode === "mix" || (selected.size >= maxItems && !selected.has(row.id))}
                    onChange={event => {
                      const next = new Set(selected);
                      if (event.target.checked) next.add(row.id); else next.delete(row.id);
                      select(next); setError(""); setSelectionNote(undefined);
                    }}/>
                  <span><b dir="auto">{row.subject || "Task " + row.id}</b>
                    <small><span className={s.country}>{row.country || "Country unknown"}</span> · <span className={row.overdue ? s.late : undefined}>{row.overdue && "Overdue · "}{due(row.due)}</span>{row.priority === "HIGH" && " · High priority"}</small>
                  </span>
                  <span className={s.pill} data-kind={row.kind}>{labels[row.kind]}</span>
                </label>)}
                {!visible.length && <p>{list.after ? "No matches in loaded tasks. Search all tasks to check the rest." : "No tasks match these filters."}</p>}
              </div>
              <div className={s.row}>
                <p>{filtered.length ? page * pageSize + 1 + "–" + (page * pageSize + visible.length) + " of " : ""}{number(filtered.length)} matching</p>
                <div className={s.actions}>
                  <button aria-label="Previous tasks" className={s.light} disabled={locked || !page} onClick={() => show(page - 1)}><ChevronLeft size={15}/></button>
                  <button aria-label="Next tasks" className={s.light} disabled={locked || ((page + 1) * pageSize >= filtered.length && !list.after)}
                    onClick={() => (page + 1) * pageSize < filtered.length ? show(page + 1) : readMore("next")}><ChevronRight size={15}/></button>
                </div>
              </div>
              {list.after && <div className={s.row}><p>{number(rows.length+(list.protectedCount||0))} of {number(list.total)} checked</p>
                <button className={s.text} disabled={locked} onClick={() => readMore("all")}>Search all tasks</button></div>}
            </>}
          </section>
          <div className={s.side}>
            <div className={s.tip}>
              <b>Fill today from {rep.shortName}’s own inventory</b>
              <p>Count all tasks due today first. Fill only the gap from all open managed new tasks, oldest first. Country shares apply to the added tasks. Ignores manual picks and search text.</p>
              {rule.mode==="all"&&<label>Daily queue target <input type="number" min={1} max={500} value={rule.count||""} onChange={e=>setRule({...rule,count:Number(e.target.value)})}/></label>}
              <button className={s.light} style={{marginTop:10}} disabled={locked || rule.count<1||rule.count>500||!Number.isInteger(rule.count) ||
                (rule.mode==="mix"&&(!Number.isInteger(rule.percentage)||rule.percentage<=0||rule.percentage>=100))}
                onClick={topUp}>Preview top-up to {rule.count||0} tasks</button>
            </div>
            <Filters from={start} to={end} today={clock} days={days} onRange={changeRange} onDays={choose}/>
            <div className={s.tip}>
              <b>How scheduling works</b>
              <p>We balance selected new tasks across your dates around existing commitments, oldest due first. Only verified manager and import work is available.</p>
            </div>
            {(owner==="daniel"||owner==="marita")&&<AccountTransfer from={owner} seeds={chosen.map(row=>row.id)} disabled={locked||needsMix}
              onChanged={()=>{reset(scope);onChanged()}}/>}
          </div>
        </div>
      </> : !readOnly ? <>
        <div className={s.tip}>
          <b>{count} {count === 1 ? "task" : "tasks"} · {review.plan.days.length === 1 ? short(review.plan.days[0].day) : review.plan.days.length + " dates"} · {rep.shortName}</b>
          <div className={s.breakdown}>{mixSummary(review.plan.moves)}</div>
          {fillPreview&&<p>{stockRequest?"Requested top-up from this SDR’s own stock.":"Today’s fixed work already counts toward the daily target."} Follow-ups stay unchanged.</p>}
          {(fillPreview?review.plan.shortfall:selectionNote)&&<p className={s.error}>{fillPreview?review.plan.shortfall:selectionNote}</p>}
          <p>Only due dates change. Moved tasks are due at 11:59 pm Riyadh time. Owners stay the same and no duplicate tasks are created.</p>
          {unchanged > 0 && <p>{unchanged} already scheduled for the same day will stay unchanged.</p>}
        </div>
        <div className={s.scroll}>
          <table aria-label="Daily workload">
            <thead><tr><th>Day</th><th>Selected by country</th><th>Existing</th><th>Managed new</th><th>Total</th></tr></thead>
            <tbody>{review.plan.days.map(row => <tr key={row.day}>
              <th>{week[weekday(row.day)]} {short(row.day)}</th>
              <td className={s.mixCell}>{mixSummary(review.plan.moves.filter(move => move.day === row.day)) || "—"}</td>
              <td>{row.existing}</td><td>{row.new}</td>
              <td><b>{row.existing + row.followup + row.new + row.unknown}</b></td>
            </tr>)}</tbody>
          </table>
        </div>
        <p>Existing counts exclude your selection. Expand a date to check individual tasks.</p>
        {review.plan.days.map(row => {
          const moves = review.plan.moves.filter(move => move.day === row.day);
          return moves.length > 0 && <details key={row.day} className={s.detail}>
            <summary>{week[weekday(row.day)]} {short(row.day)} · {moves.length} selected<span className={s.mobileMix}>{mixSummary(moves)}</span></summary>
            {moves.map(move => <div key={move.id} className={s.entry}>
              <div><b dir="auto">{move.subject || "Task " + move.id}</b><small>{move.country || "Country unknown"} · {labels[move.kind]} · #{move.id}</small></div>
              <span>{due(move.due)} → {move.due === move.target ? "Unchanged" : due(move.target)}</span>
            </div>)}
          </details>;
        })}
      </> : <Results review={review} outcomes={outcomes} updating={updating}/>}
      {readOnly && errors}
    </div>
    <footer>
      {!readOnly && !direct && errors}
      {pending && <div className={s.decision}>
        {"nextRule" in pending ? <>
          <p role="alert">Some selected tasks are outside this country filter. Clear the selection to switch?</p>
          <button className={s.primary} onClick={() => {
            select(new Set()); setRule(pending.nextRule); setPending(undefined); setSelectionNote(undefined); show(0); setError("");
          }}>Clear and switch</button>
        </> : <>
          <p role="alert">{pending.shortfall && <b>{pending.shortfall} </b>}{selected.size ? "Replace the current selection? " : ""}
            {pending.picked.length} available · {mixSummary(pending.picked)}</p>
          <button className={s.primary} onClick={() => acceptSelection(pending.picked, pending.shortfall)}>
            {selected.size ? "Replace selection" : "Use available tasks"}
          </button>
        </>}
        <button className={s.light} onClick={() => setPending(undefined)}>Cancel</button>
      </div>}
      {busy && <div className={s.row}><span role="status">{busy}</span>
        <button className={s.text} onClick={() => { loading.current?.abort(); setBusy(""); }}>Cancel loading</button></div>}
      {!review&&direct?<button className={s.light} onClick={close}>Cancel</button>:!review ? <div className={s.row}>
        <div aria-live="polite"><b>{selected.size} of 500 selected</b>
          {!!chosen.length && rule.mode !== "all" && <p className={s.breakdown}>{mixSummary(chosen)}</p>}
          {selectionNote && <p>{selectionNote}</p>}
          {hidden > 0 && <p>{hidden} selected outside current filters</p>}</div>
        <button className={s.primary} onClick={preview} disabled={locked || needsMix || !selected.size || !days.length || days.length > 31}>Preview schedule <ArrowRight size={16}/></button>
      </div> : !readOnly ? <div className={s.row}>
        <button className={s.light} onClick={() => { if(direct){close();return;} setFillPreview(false);setReview(undefined); confirm(false); setError(""); }}><ArrowLeft size={16}/> {direct?"Cancel":"Back to plan"}</button>
        {expired ? <p className={s.error}>Preview expired. Go back and preview again.</p> :
          <label className={s.check}><input type="checkbox" checked={confirmed} onChange={e => confirm(e.target.checked)}/> I confirm these due date changes</label>}
        <button className={s.primary} disabled={!confirmed || expired || unchanged === count} onClick={apply}>Update due dates</button>
      </div> : updating ? <div className={s.row}><p>Keep this window open until the current batch finishes.</p>
        <button className={s.light} disabled={stop} onClick={() => { stopping.current = true; setStop(true); }}>{stop ? "Stopping…" : "Stop after current batch"}</button>
      </div> : <div className={s.row}>
        {!stockRequest && <button className={s.light} onClick={() => reset(scope)}>Reload tasks</button>}
        <button className={s.primary} onClick={close}><CheckCircle2 size={16}/>Done</button>
      </div>}
    </footer>
  </dialog>;
}

function Results({ review, outcomes, updating }: { review: Review; outcomes: Outcome[]; updating: boolean }) {
  const moves = new Map(review.plan.moves.map(move => [move.id, move]));
  const completed = outcomes.filter(change => change.status === "updated" || change.status === "unchanged").length;
  return <>
    <div className={s.tip} role="status">
      <b>{updating ? "Processed " + outcomes.length + " of " + moves.size + " tasks" : completed + " of " + moves.size + " tasks confirmed"}</b>
      {updating && <progress max={moves.size} value={outcomes.length} aria-label="Tasks processed"/>}
      {!updating && completed < moves.size && <p>Review the remaining tasks in HubSpot before preparing another schedule.</p>}
    </div>
    {(Object.keys(statuses) as Array<Outcome["status"]>).map(status => {
      const rows = outcomes.filter(item => item.status === status);
      if (!rows.length) return null;
      return <details className={s.detail} key={status} open={!updating && status !== "updated" && status !== "unchanged"}>
        <summary>{statuses[status]} · {number(rows.length)}</summary>
        {rows.map(row => {
          const item = moves.get(row.id)!;
          return <div className={s.entry} key={row.id}><div><b dir="auto">{item.subject || "Task " + row.id}</b>
            <small>#{row.id} · {item.country || "Country unknown"} · {labels[item.kind]} · Planned for {short(item.day)}</small></div>
            {row.reason && <span>{row.reason}</span>}
          </div>;
        })}
      </details>;
    })}
  </>;
}

export function TaskPlanner(props: Props) {
  const [open, setOpen] = useState<"plan"|"fill">();
  return <>
    {!props.stockRequest&&<LeadInventory initial={props.owner==="daniel"?"daniel":"marita"} onChanged={props.onChanged}/>}
    {!props.stockRequest&&<button type="button" className={s.trigger} aria-haspopup="dialog" onClick={() => setOpen("plan")}>
      <CalendarRange size={17}/>Plan open tasks
    </button>}
    <button type="button" className={s.trigger} aria-haspopup="dialog" onClick={() => setOpen("fill")}>
      <CalendarDays size={17}/>{props.stockRequest?"Fill from stock · "+props.stockRequest.remaining+" left":"Fill today to 75"}
    </button>
    {open && <TaskPlannerDialog key={props.owner} {...props} quick={open==="fill"} close={() => {setOpen(undefined);if(props.stockRequest)props.onChanged()}}/>}
  </>;
}
