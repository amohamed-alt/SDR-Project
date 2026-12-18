"use client";

import { useEffect, useState } from "react";
import {
  ArrowUpRight, CalendarCheck, CheckCheck, ChevronLeft, ChevronRight, Download,
  Phone, PhoneCall, RotateCcw, Target, TrendingUp, type LucideIcon,
} from "lucide-react";
import { useMeetingSheet } from "@/hooks/use-meeting-sheet";
import { CALL_TARGET, MONTH_TARGET, WORK_DAYS } from "@/lib/outreach-copy";
import type { SdrSummary } from "@/lib/sdr-comparison";
import { SDR_COMPARISON_KEYS, SDR_OWNERS, type SdrKey } from "@/lib/sdr-owners";
import type { DailyActivityDatum } from "@/lib/types";
import s from "./WorkspaceReports.module.css";

type Range = { from: string; to: string };
type Props = Range & { readOnly?:boolean; tab: "goals" | "performance" | "team"; owner: SdrKey; today: string; revision: number };
type TeamRow = { key: SdrKey; data: SdrSummary | null; refreshing: boolean };
type Report = SdrSummary | { results: TeamRow[] };
const number = (value?: number) => value == null ? "—" : value.toLocaleString("en-US");
const percent = (part: number, all: number) => all ? Math.round(1000 * part / all) / 10 + "%" : "—";
const gap = (goal: number, actual: number) => Math.max(0, goal - actual);
const asDate = (iso: string) => new Date(iso + "T12:00:00Z");
const iso = (date: Date) => date.toISOString().slice(0, 10);
const dateLabel = (date: string, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) =>
  asDate(date).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });
const period = ({ from, to }: Range) => from === to ? dateLabel(from) : dateLabel(from) + " – " + dateLabel(to);
const details = (rep: SdrKey | "comparison", range: Range) => "/?" + new URLSearchParams({ acq: rep, view: "core", ...range });
const meeting = (data: SdrSummary) => data.meetingSheet?.status === "unavailable" ? undefined : data.meetingPerformance;

function useReport(url: string, revision: number) {
  const [reload, setReload] = useState(0);
  const key = [url, revision, reload].join("|");
  const [state, setState] = useState<{ key: string; data?: Report; refreshing?: boolean; error?: string }>();
  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 65_000);
    let active = true;
    async function load() {
      try {
        const response = await fetch(url, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error();
        const data: Report = await response.json();
        if (!data || ("results" in data ? !Array.isArray(data.results) :
          !data.meta || !data.kpis || !Array.isArray(data.dailyActivities))) throw new Error();
        if (active) setState({ key, data, refreshing: response.headers.get("X-Dashboard-Refreshing") === "1" });
      } catch {
        if (active) setState({ key, error: "We couldn't load this report. Check the dates or try again." });
      } finally {
        clearTimeout(timeout);
      }
    }
    void load();
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, [key, url]);
  return { ...(state?.key === key ? state : {}), retry: () => setReload(value => value + 1) };
}

function DateFilter({ today, range, onApply }: { today: string; range: Range; onApply: (dates: Range) => void }) {
  const [draft, setDraft] = useState(range);
  const lastWeek = asDate(today);
  lastWeek.setUTCDate(lastWeek.getUTCDate() - 6);
  const choices = [["Today", today], ["Last 7 days", iso(lastWeek)], ["Month to date", today.slice(0, 7) + "-01"]];
  return <form className={s.filters} onSubmit={event => { event.preventDefault(); onApply(draft); }}>
    <div className={s.segment}>
      {choices.map(([label, from]) => <button key={label} type="button" aria-pressed={range.from === from && range.to === today}
        onClick={() => { const selected = { from, to: today }; setDraft(selected); onApply(selected); }}>{label}</button>)}
    </div>
    <label>From<input type="date" required value={draft.from} max={today}
      onChange={event => setDraft({ ...draft, from: event.target.value })}/></label>
    <label>To<input type="date" required min={draft.from} max={today} value={draft.to}
      onChange={event => setDraft({ ...draft, to: event.target.value })}/></label>
    <button className={s.primary}>Apply</button>
  </form>;
}

function Metric({ icon: Icon, label, value, caption, target }: {
  icon: LucideIcon; label: string; value: string; caption: string; target?: { actual: number; total: number };
}) {
  return <section className={s.card}>
    <div className={s.row}><span className={s.eyebrow}>{label}</span><span className={s.icon}><Icon size={17}/></span></div>
    <div className={s.stat}>{value}{target && <small> / {number(target.total)}</small>}</div>
    {target && <progress aria-label={label} max={target.total} value={target.actual}/>}
    <p>{caption}</p>
  </section>;
}

function DailyCalls({ days, owner, readOnly }: { readOnly?:boolean; days: DailyActivityDatum[]; owner: SdrKey }) {
  const [page, setPage] = useState(0);
  const [selected, select] = useState("");
  const end = days.length - page * 14;
  const visible = days.slice(Math.max(0, end - 14), end);
  const current = visible.find(day => day.date === selected) ?? visible.at(-1);
  const max = Math.max(1, ...visible.map(day => day.calls));
  if (!current) return <section className={s.card}><h2>Daily calls</h2><p>No daily records are available for this period.</p></section>;
  return <section className={s.card}>
    <div className={s.row}>
      <div><h2>Daily calls</h2><p>{period({ from: visible[0].date, to: visible[visible.length - 1].date })}</p></div>
      <div className={s.actions}>
        <span className={s.legend}>Logged</span><span className={s.legend}>Connected</span>
        {days.length > 14 && <>
          <button className={s.button} aria-label="Earlier days" disabled={end <= 14} onClick={() => setPage(page + 1)}><ChevronLeft size={16}/></button>
          <button className={s.button} aria-label="Later days" disabled={!page} onClick={() => setPage(page - 1)}><ChevronRight size={16}/></button>
        </>}
      </div>
    </div>
    <div className={s.scroll}><div className={s.chart}>
      {visible.map(day => <button key={day.date} type="button" aria-pressed={current.date === day.date}
        aria-label={dateLabel(day.date) + ", " + number(day.calls) + " logged, " + number(day.connected) + " connected"}
        onClick={() => select(day.date)}>
        <strong>{number(day.calls)}</strong>
        <span className={s.bar} style={{ height: Math.max(2, day.calls / max * 155) }}>
          <span style={{ height: day.calls ? 100 * day.connected / day.calls + "%" : 0 }}/>
        </span>
        <span>{Number(day.date.slice(-2))}</span>
      </button>)}
    </div></div>
    <div className={s.highlight} aria-live="polite">
      <div><b>{dateLabel(current.date, { weekday: "long", day: "numeric", month: "short" })}</b>
        <p>{number(current.calls)} calls · {number(current.connected)} connected · {percent(current.connected, current.calls)} connection rate</p></div>
      {!readOnly&&<a className={s.link} href={details(owner, { from: current.date, to: current.date })}>Day report <ArrowUpRight size={15}/></a>}
    </div>
  </section>;
}

function Performance({ data, owner, range, readOnly }: { readOnly?:boolean; data: SdrSummary; owner: SdrKey; range: Range }) {
  const { kpis: k } = data;
  const m = meeting(data);
  const days = [...data.dailyActivities].sort((a, b) => a.date.localeCompare(b.date));
  const active = days.filter(day => day.calls > 0);
  const best = active.reduce<DailyActivityDatum | undefined>((top, day) => !top || day.connected > top.connected ? day : top, undefined);
  return <>
    <div className={s.cards}>
      <Metric icon={Phone} label="Calls logged" value={number(k.calls)} caption={active.length ? number(Math.round(k.calls / active.length)) + " per active day" : "No calls logged in this period"}/>
      <Metric icon={PhoneCall} label="Connected calls" value={number(k.connectedCalls)} caption={number(k.calls - k.connectedCalls) + " without a connection"}/>
      <Metric icon={TrendingUp} label="Connection rate" value={percent(k.connectedCalls, k.calls)} caption={k.connectedCalls ? "One connection every " + (k.calls / k.connectedCalls).toFixed(1) + " calls" : "Connected calls divided by logged calls"}/>
    </div>
    <div className={s.split}>
      <DailyCalls days={days} owner={owner} readOnly={readOnly}/>
      <section className={s.card}>
        <div className={s.row}><h2>Meetings</h2><span className={s.pill}>{data.meetingSheet ? "Meeting tracker" : "HubSpot"}</span></div>
        {m ? <>
          <dl className={s.list}>
            <div><dt>Booked</dt><dd>{number(m.booked)}</dd></div>
            <div><dt>Inbound</dt><dd>{number(m.inbound)}</dd></div>
            <div><dt>Outbound</dt><dd>{number(m.outbound)}</dd></div>
            <div><dt>Held</dt><dd>{number(m.held)}</dd></div>
            <div><dt>{data.meetingSheet ? "Awaiting outcome" : "Upcoming"}</dt><dd>{number(data.meetingSheet ? m.missingOutcomes : m.upcoming)}</dd></div>
            <div><dt>Attendance</dt><dd>{percent(m.held, m.elapsed)}</dd></div>
          </dl>
          <p>{data.meetingSheet ? "Bookings use meeting dates. Inbound and outbound totals exclude cancellations and reschedules." : "Attendance covers meetings that have already taken place or were due."}</p>
        </> : <p>Meeting data is unavailable for this period. Call totals are still visible.</p>}
        {!readOnly&&<a href={details(owner, range)} className={s.link}>Open full report <ArrowUpRight size={15}/></a>}
      </section>
    </div>
    <div className={s.takeaway}><b>Next step</b><span>{best?.connected
      ? dateLabel(best.date) + " led with " + number(best.connected) + " connections from " + number(best.calls) + " calls. Review that day’s outreach before your next block."
      : "Review your call outcomes and check contact details before your next call block."}</span></div>
  </>;
}

function Team({ rows, range, retry }: { rows: TeamRow[]; range: Range; retry: () => void }) {
  const [workload, setWorkload] = useState(false);
  const team = SDR_COMPARISON_KEYS.map(key => ({ rep: SDR_OWNERS[key], data: rows.find(row => row.key === key)?.data }));
  const metrics: [string, (data: SdrSummary) => string][] = workload ? [
    ["Contacts", data => number(data.kpis.portfolioContacts)],
    ["Open tasks", data => number(data.kpis.openTasks)],
    ["Overdue tasks", data => number(data.kpis.overdueTasks)],
    ["Due today", data => number(data.kpis.dueToday)],
    ["Due tomorrow", data => number(data.kpis.dueTomorrow)],
    ["Overdue share", data => percent(data.kpis.overdueTasks, data.kpis.openTasks)],
  ] : [
    ["Calls logged", data => number(data.kpis.calls)],
    ["Connected", data => number(data.kpis.connectedCalls)],
    ["Connection rate", data => percent(data.kpis.connectedCalls, data.kpis.calls)],
    ["Meetings booked", data => number(meeting(data)?.booked)],
    ["Meetings held", data => number(meeting(data)?.held)],
    ["Tasks completed", data => number(data.kpis.completedTasks)],
    ["Emails sent", data => number(data.kpis.emailsSent)],
  ];
  return <>
    <div className={s.people}>
      {team.map(({ rep, data }) => <section key={rep.key} className={s.card}>
        <div className={s.row}>
          <div className={s.person}><span>{rep.initials}</span><div><h2>{rep.name}</h2><p>{rep.brand}</p></div></div>
          <a href={details(rep.key, range)} className={s.link}>View report <ArrowUpRight size={15}/></a>
        </div>
        {data ? <>
          <div className={s.row}>
            <span className={s.stat}>{number(data.kpis.calls)} <small>calls logged</small></span>
            <span className={s.pill}>{percent(data.kpis.connectedCalls, data.kpis.calls)} connected</span>
          </div>
          <progress value={data.kpis.connectedCalls} max={data.kpis.calls || 1} aria-label={rep.shortName + " connections out of calls"}/>
          <p>{number(data.kpis.connectedCalls)} connections · {meeting(data) ? number(meeting(data)?.held) + " meetings held" : "Meeting tracker unavailable"}</p>
        </> : <div className={s.highlight}><b>Report unavailable</b><button className={s.button} onClick={retry}>Retry</button></div>}
      </section>)}
    </div>
    <div className={s.split}>
      <section className={s.card}>
        <div className={s.row}>
          <h2>Side by side</h2>
          <div className={s.segment}>
            <button aria-pressed={!workload} onClick={() => setWorkload(false)}>Activity</button>
            <button aria-pressed={workload} onClick={() => setWorkload(true)}>Workload</button>
          </div>
        </div>
        <p>{workload ? "Current portfolio and task queue at the last sync" : "Activity recorded during " + period(range)}</p>
        <div className={s.scroll}>
          <table aria-label={workload ? "Workload comparison" : "Activity comparison"}>
            <thead><tr><th scope="col">Metric</th>{team.map(({ rep }) => <th scope="col" key={rep.key}>{rep.shortName}</th>)}</tr></thead>
            <tbody>{metrics.map(([label, get]) => <tr key={label}>
              <th scope="row">{label}</th>
              {team.map(({ rep, data }) => <td key={rep.key}>{data ? get(data) : "—"}</td>)}
            </tr>)}</tbody>
          </table>
        </div>
      </section>
      <section className={s.card}>
        <h2>Coaching notes</h2>
        {team.map(({ rep, data }) => <div key={rep.key} className={s.note}>
          <span className={s.pill}>{rep.shortName}</span>
          {!data ? <p>Waiting for a current report.</p> : workload ?
            <p>{data.kpis.overdueTasks ? "Start with the " + number(data.kpis.overdueTasks) + " overdue tasks." : "No overdue tasks."} Check the {number(data.kpis.dueToday)} due today before adding more accounts.</p>
            : <p>{data.kpis.connectedCalls ? "Review follow-ups from " + number(data.kpis.connectedCalls) + " connected calls." : "Review the call list and number quality before the next block."} {meeting(data)?.missingOutcomes ? number(meeting(data)?.missingOutcomes) + " meetings still need an outcome." : ""}</p>}
        </div>)}
        <a href={details("comparison", range)} className={s.link}>Full comparison <ArrowUpRight size={15}/></a>
      </section>
    </div>
  </>;
}

function remainingDays(today: string, last: string) {
  const dates: string[] = [];
  for (const date = asDate(today); iso(date) < last;) {
    date.setUTCDate(date.getUTCDate() + 1);
    if (date.getUTCDay() < 5) dates.push(iso(date));
  }
  return dates;
}

// Split the combined target first so inbound and outbound peaks cannot stack.
function planMeetings(amounts: number[], index: number, days: number) {
  const total = amounts.reduce((sum, count) => sum + count, 0);
  if (!total) return amounts.map(() => 0);
  const before = Math.ceil(index * total / days);
  const after = Math.ceil((index + 1) * total / days);
  const first = Math.round(after * amounts[0] / total) - Math.round(before * amounts[0] / total);
  return amounts.length === 1 ? [first] : [first, after - before - first];
}

function Goals({ data, owner, today, revision }: { data: SdrSummary; owner: SdrKey; today: string; revision: number }) {
  const [excluded, exclude] = useState<string[]>([]);
  const [extras, setExtras] = useState<Record<string, number>>({});
  const lastDate = asDate(today);
  lastDate.setUTCMonth(lastDate.getUTCMonth() + 1, 0);
  const last = iso(lastDate);
  const tracked = SDR_COMPARISON_KEYS.includes(owner);
  const tracker = useMeetingSheet(SDR_OWNERS[owner].ownerId, today.slice(0, 7) + "-01", last, revision, tracked && !data.meta.isDemo);
  const fullMonth = !data.meta.isDemo && tracker.data?.status === "ready" ? tracker.data.performance : undefined;
  const goals = owner === "marita" ? [{ label: "Inbound", target: 20, actual: fullMonth?.inbound }, { label: "Outbound", target: 20, actual: fullMonth?.outbound }]
    : owner === "daniel" ? [{ label: "Outbound", target: 50, actual: fullMonth?.outbound }] : [];
  const total = data.kpis.calls;
  const todayTotal = data.dailyActivities.find(day => day.date === today)?.calls;
  const left = gap(MONTH_TARGET, total);
  const days = remainingDays(today, last);
  const working = days.filter(date => !excluded.includes(date));
  const limits = [{ label: "Calls", limit: left }, ...goals.map(goal => ({
    label: goal.label, limit: goal.actual == null ? 0 : gap(goal.target, goal.actual),
  }))];
  const [planned, ...bookings] = limits.map(({ label, limit }) => Math.min(limit, extras[label] || 0));
  const remaining = goals.map((goal, index) => goal.actual == null ? 0 : gap(goal.target, goal.actual + bookings[index]));
  const meetingsLeft = remaining.reduce((sum, value) => sum + value, 0);
  const pace = working.length ? Math.ceil((left - planned) / working.length) : 0;
  // Spread remainders through the month without adding any calls or meetings.
  const distribute = (amount: number, index: number) => Math.ceil(amount * (index + 1) / working.length) - Math.ceil(amount * index / working.length);
  const plan = working.map((date, index) => [date, distribute(left - planned, index),
    ...planMeetings(remaining, index, working.length).map(value => fullMonth ? value : "")]);
  const exportPlan = () => {
    const rows = [["Date", "Additional calls", ...goals.map(goal => goal.label + " meetings")], [today, planned, ...bookings.map(value => fullMonth ? value : "")], ...plan];
    const url = URL.createObjectURL(new Blob([rows.map(row => row.join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = owner + "-plan-" + today + ".csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <>
    <div className={s.cards}>
      <Metric icon={Phone} label="Today’s calls" value={number(todayTotal)}
        target={todayTotal == null ? undefined : { actual: todayTotal, total: CALL_TARGET }}
        caption={todayTotal == null ? "Daily totals unavailable" : todayTotal >= CALL_TARGET ? "Daily target reached" : number(CALL_TARGET - todayTotal) + " left today"}/>
      <Metric icon={Target} label="Monthly calls" value={number(total)} target={{ actual: total, total: MONTH_TARGET }} caption={CALL_TARGET + " calls × " + WORK_DAYS + " working days"}/>
      <Metric icon={CheckCheck} label="Calls remaining" value={number(left)} caption={left ? percent(total, MONTH_TARGET) + " of your monthly target reached" : "Monthly call target reached"}/>
    </div>
    {tracked && <div className={s.people}>
      {goals.map(goal => <Metric key={goal.label} icon={CalendarCheck} label={goal.label + " meetings"} value={number(goal.actual)}
        target={goal.actual == null ? undefined : { actual: goal.actual, total: goal.target }}
        caption={goal.actual == null ? "Target " + goal.target + " · " + (tracker.error || tracker.data || data.meta.isDemo ? "Tracker unavailable" : "Loading tracker…")
          : number(gap(goal.target, goal.actual)) + " left · Full month, excluding cancellations and reschedules"}/>)}
      {goals.length === 1 && <section className={s.card}><h2>Meeting tracker</h2>
        <dl className={s.list}>
          <div><dt>Held this month</dt><dd>{number(fullMonth?.held)}</dd></div>
          <div><dt>Upcoming this month</dt><dd>{number(fullMonth?.upcoming)}</dd></div>
        </dl>
      </section>}
    </div>}
    {tracked && tracker.error && tracker.data && <p role="status">Tracker refresh failed. Meeting totals show the last successful sync.</p>}
    <section className={s.card}>
      <div className={s.row}>
        <div><h2>Plan the rest of the month</h2><p>Toggle any Sunday–Thursday date to redistribute the work. This preview keeps your tasks and targets unchanged.</p></div>
        <div className={s.actions}>
          <button className={s.button} onClick={() => { exclude([]); setExtras({}); }}><RotateCcw size={15}/>Reset</button>
          <button className={s.primary} onClick={exportPlan} disabled={!working.length && !planned && !bookings.some(Boolean)}><Download size={15}/>Export CSV</button>
        </div>
      </div>
      <div className={s.people}>
        <section className={s.highlight}>
          <div><h2>Extra activity today</h2><p>What if you log more calls or book more meetings today?</p></div>
          <div className={s.actions}>
            {limits.map(({ label, limit }) => <label key={label}>{label}
              <input type="number" min={0} max={limit} disabled={!limit} placeholder="0"
                value={Math.min(limit, extras[label] || 0) || ""}
                onChange={event => setExtras({ ...extras, [label]: Math.min(limit, Math.max(0, Math.trunc(event.target.valueAsNumber || 0))) })}/>
            </label>)}
          </div>
        </section>
        <section className={s.highlight} aria-live="polite">
          <h2>Remaining target</h2><span className={s.pill}>{working.length} days selected</span>
          <div className={s.forecast}>
            <b>{number(left - planned)} calls{fullMonth && " · " + number(meetingsLeft) + " meetings"}</b>
            <p>{working.length ? number(pace) + " calls per day at most" + (fullMonth ? " · Up to " + Math.ceil(meetingsLeft / working.length) + " meetings per day" : "")
              : "No days selected for the remaining work"}</p>
          </div>
        </section>
      </div>
      {days.length > 0 ? <div className={s.calendar}>
        {days.map((date, index) => {
          const row = plan.find(values => values[0] === date);
          return <button key={date} className={s.day} aria-pressed={!!row}
            style={{ gridColumnStart: !index ? asDate(date).getUTCDay() + 1 : undefined }}
            onClick={() => exclude(row ? [...excluded, date] : excluded.filter(value => value !== date))}>
            <span>{dateLabel(date, { weekday: "short", day: "numeric", month: "short" })}</span>
            <b>{row ? row[1] + " calls" : "Day off"}</b>
            {row && <span className={s.mix}>{goals.map((goal, i) => <span key={goal.label}>
              {goal.label} · {row[i + 2] === "" ? "—" : row[i + 2]}</span>)}</span>}
          </button>;
        })}
      </div> : <p>No more Sunday–Thursday dates remain after today.</p>}
    </section>
    <div className={s.takeaway}><b>Next step</b><span>{!left ? "Your monthly call goal is complete. Review connected calls for follow-up."
      : !working.length ? "No future dates selected. Review any work still unallocated."
      : "With " + number(planned) + " more calls today, plan for " + plan[0][1] + " on " + dateLabel(working[0]) + " to stay on track."}</span></div>
  </>;
}

export function WorkspaceReports({ tab, owner, today, from, to, revision, readOnly }: Props) {
  const [custom, apply] = useState<Range>({ from, to });
  const range = tab === "goals" ? { from: today.slice(0, 7) + "-01", to: today } : custom;
  const rep = SDR_OWNERS[owner];
  const endpoint = tab === "team" ? "/api/dashboard/team?" : "/api/dashboard?profile=summary&ownerId=" + rep.ownerId + "&";
  const url = endpoint + new URLSearchParams(range);
  const { data, error, refreshing, retry } = useReport(url, revision);
  const reports = !data ? [] : "results" in data ? data.results.flatMap(row => row.data ? [row.data] : []) : [data];
  return <div className={s.reports}>
    <div className={s.row}>
      <div>
        <span className={s.eyebrow}>{tab === "team" ? "SDR team" : rep.shortName + " · " + rep.brand} · Riyadh</span>
        <h1>{tab === "goals" ? dateLabel(today, { month: "long" }) + " goals" : tab === "performance" ? "Call performance" : "Team review"}</h1>
      </div>
      {tab === "goals" ? <a href={details(owner, range)} className={s.button}>Month to date <ArrowUpRight size={16}/></a>
        : <DateFilter range={range} today={today} onApply={apply}/>}
    </div>
    {error ? <div className={s.highlight} role="alert">{error}<button className={s.button} onClick={retry}>Retry</button></div>
      : !data ? <div className={s.card} role="status">Loading report for {period(range)}…</div> : <>
        {reports.some(row => row.meta.isDemo) && <div className={s.highlight}>Demo data · These are sample results.</div>}
        {reports.some(row => row.meta.warnings?.length) && <p role="status">Some sources reported a warning. Check the full report before using these totals.</p>}
        {(refreshing || ("results" in data && data.results.some(row => row.refreshing))) &&
          <div className={s.highlight}>Showing saved results while HubSpot updates.<button className={s.button} onClick={retry}>Check again</button></div>}
        {"results" in data ? <Team rows={data.results} range={range} retry={retry}/> : tab === "goals"
          ? <Goals key={owner + today} owner={owner} today={today} data={data} revision={revision}/>
          : <Performance readOnly={readOnly} key={url} owner={owner} data={data} range={range}/>}
      </>}
  </div>;
}
