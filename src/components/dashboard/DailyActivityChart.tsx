"use client";

import { useId, useState, type CSSProperties } from "react";
import type { DashboardDailyActivity, RecordSelection } from "@/lib/dashboard-records";
import { dashboardToday } from "@/lib/dashboard-values";
import type { DashboardData } from "@/lib/types";
import styles from "./DailyActivityChart.module.css";

const PAGE_SIZE = 7;
const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
const countFormat = new Intl.NumberFormat("en-US");

const channels = [
  { key: "meetingsBookedInHubSpot", label: "Meetings booked", description: "Meetings counted by their HubSpot booking date.", url: "meetings", tone: styles.booked },
  { key: "meetingsHeld", label: "Meetings held", description: "Completed HubSpot meetings counted by their start date.", url: "meetings", tone: styles.held },
  { key: "outgoingEmailsLogged", label: "Outgoing email", description: "Outgoing email activity logged in HubSpot on this date.", url: "emails", tone: styles.email },
  { key: "whatsAppMessages", label: "WhatsApp logged", description: "WhatsApp activity logged in HubSpot on this date. Message direction is unavailable.", url: "communications", tone: styles.whatsApp },
] as const satisfies ReadonlyArray<{
  key: DashboardDailyActivity;
  label: string;
  description: string;
  url: keyof DashboardData["meta"]["hubspotUrls"];
  tone: string;
}>;

type Props = {
  data: DashboardData;
  onOpen: (title: string, description: string, selection: Omit<RecordSelection, "kind">, hubspotUrl: string) => void;
};

function calendarDate(date: string) {
  return new Date(`${date}T00:00:00Z`);
}

function observedCount(value: number | undefined) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

export function DailyActivityChart({ data, onOpen }: Props) {
  const headingId = useId();
  const rangeKey = `${data.meta.ownerId}:${data.meta.from}:${data.meta.to}`;
  const [pagination, setPagination] = useState({ rangeKey, page: 0 });
  const today = dashboardToday();
  const dates = data.dailyActivities
    .filter(day => day.date >= data.meta.from && day.date <= data.meta.to && day.date <= today)
    .sort((left, right) => right.date.localeCompare(left.date));
  const lastPage = Math.max(0, Math.ceil(dates.length / PAGE_SIZE) - 1);
  const page = pagination.rangeKey === rangeKey ? Math.min(lastPage, pagination.page) : 0;
  const days = dates.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).reverse();
  const period = days.length > 0
    ? dateFormat.formatRange(calendarDate(days[0].date), calendarDate(days[days.length - 1].date))
    : "";

  return <section className={styles.panel} aria-labelledby={headingId}>
    <header className={styles.header}>
      <div>
        <h2 id={headingId}>Daily activity</h2>
        <p><span aria-live="polite">{period && `${period} · `}</span>HubSpot · Riyadh dates</p>
      </div>
      {lastPage > 0 && <div className={styles.navigation} role="group" aria-label="Activity chart date pages">
        <button type="button" disabled={page === lastPage} onClick={() => setPagination({ rangeKey, page: page + 1 })}>Older</button>
        <button type="button" disabled={page === 0} onClick={() => setPagination({ rangeKey, page: page - 1 })}>Newer</button>
      </div>}
    </header>

    {days.length === 0 ? <p className={styles.empty}>No activity dates in the selected period.</p> : <>
      <div className={styles.seriesGrid}>
        {channels.map(channel => {
          const maximum = Math.max(1, ...days.map(day => observedCount(day[channel.key]) ?? 0));
          return <div key={channel.key} className={`${styles.series} ${channel.tone}`} role="group" aria-label={channel.label}>
            <h3>{channel.label}</h3>
            <ol className={styles.bars} style={{ "--chart-days": days.length } as CSSProperties}>
              {days.map(day => {
                const count = observedCount(day[channel.key]);
                const label = dateFormat.format(calendarDate(day.date));
                const title = `${channel.label} on ${label}`;
                const countId = `${headingId}-${channel.key}-${day.date}`;
                return <li key={day.date} className={styles.day}>
                  <div className={styles.plotColumn}>
                    {count === undefined ? <span className={styles.emptyMark} aria-label="Unavailable">—</span>
                      : count === 0 ? <span className={styles.emptyMark}>0</span>
                        : <>
                          <button
                            type="button"
                            className={styles.mark}
                            aria-label={title}
                            aria-describedby={countId}
                            onClick={() => onOpen(title, channel.description, { dailyActivity: channel.key, day: day.date }, data.meta.hubspotUrls[channel.url])}
                          >
                            <span className={styles.count}>{countFormat.format(count)}</span>
                            <span aria-hidden="true" className={styles.bar} style={{ "--bar-share": count / maximum } as CSSProperties}/>
                          </button>
                          <span id={countId} hidden>Matching records {countFormat.format(count)}</span>
                        </>}
                  </div>
                  <time className={styles.tick} dateTime={day.date} title={label}>{Number(day.date.slice(-2))}</time>
                </li>;
              })}
            </ol>
          </div>;
        })}
      </div>
      <p className={styles.note}>WhatsApp logs show activity without message direction.</p>
    </>}
  </section>;
}
