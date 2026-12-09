"use client";

import { useId, useState, type CSSProperties } from "react";
import type { RecordSelection } from "@/lib/dashboard-records";
import { dashboardToday } from "@/lib/dashboard-values";
import type { DailyActivityDatum, DashboardData } from "@/lib/types";
import { EXECUTION_PLOT, executionAxis, executionLabels, executionPaths, executionX, executionY } from "./daily-execution-geometry";
import { DrilldownHint } from "./DashboardPrimitives";
import styles from "./DailyExecutionChart.module.css";

const PAGE_SIZE = 10;
const formatDate = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
const formatCount = new Intl.NumberFormat("en-US");

type Series = {
  key: Exclude<keyof DailyActivityDatum, "date">;
  label: string;
  color: string;
  url: keyof DashboardData["meta"]["hubspotUrls"];
  selection: Omit<RecordSelection, "kind" | "day">;
};

const series = [
  { key: "calls", label: "Calls", color: "#087752", url: "calls", selection: { where: [{ field: "type", value: "Call" }] } },
  { key: "tasksCompleted", label: "Completed tasks", color: "#aa600b", url: "tasks", selection: { where: [{ field: "type", value: "Task" }, { field: "isOpen", value: false }] } },
  { key: "connected", label: "Connected calls", color: "#3658c6", url: "calls", selection: { where: [{ field: "type", value: "Call" }, { field: "status", value: "Connected" }] } },
  { key: "meetingsBookedInHubSpot", label: "Meetings booked", color: "#7546b9", url: "meetings", selection: { dailyActivity: "meetingsBookedInHubSpot" } },
  { key: "meetingsHeld", label: "Meetings held", color: "#a33372", url: "meetings", selection: { dailyActivity: "meetingsHeld" } },
  { key: "outgoingEmailsLogged", label: "Outgoing email", color: "#b33e36", url: "emails", selection: { dailyActivity: "outgoingEmailsLogged" } },
  { key: "whatsAppMessages", label: "WhatsApp logged", color: "#227900", url: "communications", selection: { dailyActivity: "whatsAppMessages" } },
  { key: "linkedinMessages", label: "LinkedIn logged", color: "#076b91", url: "communications", selection: { dailyActivity: "linkedinMessages" } },
] as const satisfies readonly Series[];

type SeriesKey = (typeof series)[number]["key"];
type Props = {
  data: DashboardData;
  onOpen: (title: string, description: string, selection: Omit<RecordSelection, "kind">, hubspotUrl: string) => void;
};

function recordedCount(value?: number) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function displayDate(date: string) {
  return formatDate.format(new Date(`${date}T00:00:00Z`));
}

export function DailyExecutionChart({ data, onOpen }: Props) {
  const heading = useId();
  const [focus, setFocus] = useState<SeriesKey | null>(null);
  const rangeKey = `${data.meta.ownerId}:${data.meta.from}:${data.meta.to}`;
  const [page, setPage] = useState({ rangeKey, index: 0 });
  const today = dashboardToday();
  const dates = data.dailyActivities
    .filter(day => day.date >= data.meta.from && day.date <= data.meta.to && day.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  const lastPage = Math.max(0, Math.ceil(dates.length / PAGE_SIZE) - 1);
  const pageIndex = page.rangeKey === rangeKey ? Math.min(page.index, lastPage) : 0;
  const end = dates.length - pageIndex * PAGE_SIZE;
  const days = dates.slice(Math.max(0, end - PAGE_SIZE), end);
  const plot = series.filter(channel => !focus || channel.key === focus)
    .map(channel => ({ channel, values: days.map(day => recordedCount(day[channel.key])) }));
  const axis = executionAxis(Math.max(0, ...plot.flatMap(({ values }) => values.map(value => value ?? 0))));
  const markers = days.map((day, index) => {
    const points = plot.flatMap(({ channel, values }) => {
      const count = values[index];
      if (count === undefined || (!focus && count === 0)) return [];
      const pointY = executionY(count, axis.max);
      return [{ channel, count, pointY, y: pointY - 12 }];
    });
    return { day, x: executionX(index, days.length), points: executionLabels(points) };
  });
  const unavailable = focus && days.length > 0 && plot.every(({ values }) => values.every(value => value === undefined));
  const { width, height, left, right, top, bottom } = EXECUTION_PLOT;

  function inspect(channel: Series, day: string) {
    onOpen(`${channel.label} on ${displayDate(day)}`, "HubSpot records behind this chart value.", { ...channel.selection, day }, data.meta.hubspotUrls[channel.url]);
  }

  return <section className={`panel ${styles.panel}`} aria-labelledby={heading}>
    <header className={styles.header}>
      <div>
        <h2 id={heading}>Daily SDR execution</h2>
        <p>Click a value to inspect its records. Select a series to focus it.</p>
      </div>
      <div className={styles.controls}>
        {lastPage > 0 && <div className={styles.pager} role="group" aria-label="Chart dates">
          <button type="button" disabled={pageIndex === lastPage} onClick={() => setPage({ rangeKey, index: pageIndex + 1 })}>Older</button>
          <button type="button" disabled={pageIndex === 0} onClick={() => setPage({ rangeKey, index: pageIndex - 1 })}>Newer</button>
        </div>}
        <DrilldownHint/>
      </div>
    </header>

    {days.length ? <div className={styles.viewport} tabIndex={0} aria-label="Daily activity chart. Scroll horizontally for earlier dates on small screens.">
      <div className={styles.canvas} style={{ "--plot-min-width": `${Math.max(315, days.length * 65 + 55)}px` } as CSSProperties}>
        <svg className={styles.plot} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id={`${heading}-calls`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#087752" stopOpacity="0.20"/><stop offset="1" stopColor="#087752" stopOpacity="0.015"/>
          </linearGradient></defs>
          {axis.ticks.map(value => {
            const y = executionY(value, axis.max);
            return <line key={value} className={styles.grid} x1={left} x2={right} y1={y} y2={y}/>;
          })}
          {markers.map(({ day, x }) => <line key={day.date} className={styles.grid} x1={x} x2={x} y1={top} y2={bottom}/>)}
          {plot.map(({ channel, values }) => {
            const paths = executionPaths(values, axis.max);
            return <g key={channel.key}>
              {channel.key === "calls" && <path d={paths.area} fill={`url(#${heading}-calls)`}/>}
              <path className={styles.line} d={paths.line} stroke={channel.color} strokeDasharray={channel.key === "meetingsHeld" ? "5 3" : undefined}/>
            </g>;
          })}
          {markers.flatMap(({ day, x, points }) => points.map(({ channel, count, pointY, labelY }) => <g key={`${channel.key}-${day.date}`}>
            {Math.abs(labelY - pointY) > 16 && <line className={styles.leader} x1={x} x2={x} y1={pointY} y2={labelY} stroke={channel.color}/>}
            <circle className={styles.dot} cx={x} cy={pointY} r="3.4" stroke={channel.color}/>
            {count > 0 && <circle className={styles.hitArea} cx={x} cy={pointY} r="8" onClick={() => inspect(channel, day.date)}/>}
          </g>))}
        </svg>
        {axis.ticks.map(value => <span className={styles.axisTick} key={value} aria-hidden="true"
          style={{ left: `${left / width * 100}%`, top: `${executionY(value, axis.max) / height * 100}%` }}>{formatCount.format(value)}</span>)}
        {markers.map(({ day, x, points }) => <div key={day.date}>
          {points.map(({ channel, count, labelY }) => {
            const position = { left: `${x / width * 100}%`, top: `${labelY / height * 100}%`, color: channel.color };
            const name = `${channel.label} on ${displayDate(day.date)}`;
            const countId = `${heading}-${channel.key}-${day.date}`;
            return count > 0
              ? <span key={channel.key}>
                <button type="button" className={styles.value} style={position} aria-label={name} aria-describedby={countId} title={`${name}: ${formatCount.format(count)}`} onClick={() => inspect(channel, day.date)}>{formatCount.format(count)}</button>
                <span id={countId} hidden>{formatCount.format(count)} records</span>
              </span>
              : <span key={channel.key} className={styles.value} style={position} aria-label={`${name}: 0`}>0</span>;
          })}
          <time className={styles.dateTick} style={{ left: `${x / width * 100}%` }} dateTime={day.date} title={displayDate(day.date)}>{day.date.slice(5)}</time>
        </div>)}
        {unavailable && <p className={styles.unavailable} role="status">No source data for this series in these dates.</p>}
      </div>
    </div> : <p className={styles.empty}>No activity dates in the selected period.</p>}

    <div className={styles.legend} role="group" aria-label="Activity series">
      {series.map(channel => {
        const values = days.flatMap(day => {
          const count = recordedCount(day[channel.key]);
          return count === undefined ? [] : [count];
        });
        const pressed = !focus || focus === channel.key;
        return <button key={channel.key} type="button" aria-pressed={pressed} onClick={() => setFocus(current => current === channel.key ? null : channel.key)}>
          <span className={styles.legendKey} style={{ color: channel.color }} aria-hidden="true"/>
          <span>{channel.label}</span>
          {!!days.length && <strong className={styles.legendCount} title={values.length ? "Total for shown dates" : "Source data unavailable"}>{values.length ? formatCount.format(values.reduce((sum, value) => sum + value, 0)) : "—"}</strong>}
        </button>;
      })}
    </div>
  </section>;
}
