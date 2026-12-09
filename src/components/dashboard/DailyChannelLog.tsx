"use client";

import { useId, useState } from "react";
import type { DashboardDailyActivity, RecordSelection } from "@/lib/dashboard-records";
import { dashboardToday } from "@/lib/dashboard-values";
import type { DashboardData } from "@/lib/types";
import styles from "./DailyChannelLog.module.css";

const PAGE_SIZE = 7;
const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
const countFormat = new Intl.NumberFormat("en-US");

const channels = [
  { key: "meetingsBookedInHubSpot", label: "Meetings booked in HubSpot", description: "Meetings counted by their HubSpot booking date.", url: "meetings" },
  { key: "meetingsHeld", label: "Meetings held in HubSpot", description: "Completed HubSpot meetings counted by their start date.", url: "meetings" },
  { key: "outgoingEmailsLogged", label: "Outgoing email logged", description: "Outgoing email activity logged in HubSpot on this date.", url: "emails" },
  { key: "whatsAppMessages", label: "WhatsApp logged", description: "WhatsApp activity logged in HubSpot on this date. Message direction is unavailable.", url: "communications" },
] as const satisfies ReadonlyArray<{
  key: DashboardDailyActivity;
  label: string;
  description: string;
  url: keyof DashboardData["meta"]["hubspotUrls"];
}>;

type Props = {
  data: DashboardData;
  onOpen: (title: string, description: string, selection: Omit<RecordSelection, "kind">, hubspotUrl: string) => void;
};

export function DailyChannelLog({ data, onOpen }: Props) {
  const headingId = useId();
  const rangeKey = `${data.meta.ownerId}:${data.meta.from}:${data.meta.to}`;
  const [pagination, setPagination] = useState({ rangeKey, page: 0 });
  const today = dashboardToday();
  const dates = data.dailyActivities
    .filter(day => day.date >= data.meta.from && day.date <= data.meta.to && day.date <= today)
    .sort((left, right) => right.date.localeCompare(left.date));
  const lastPage = Math.max(0, Math.ceil(dates.length / PAGE_SIZE) - 1);
  const page = pagination.rangeKey === rangeKey ? Math.min(lastPage, pagination.page) : 0;
  const rows = dates.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  return <section className={styles.panel} aria-labelledby={headingId}>
    <header className={styles.header}>
      <div>
        <h2 id={headingId}>Daily activity log</h2>
        <p>Riyadh reporting dates. HubSpot’s WhatsApp logs lack message direction.</p>
      </div>
      {lastPage > 0 && <div className={styles.navigation} role="group" aria-label="Activity log date pages">
        <button type="button" disabled={page === lastPage} onClick={() => setPagination({ rangeKey, page: page + 1 })}>Older</button>
        <button type="button" disabled={page === 0} onClick={() => setPagination({ rangeKey, page: page - 1 })}>Newer</button>
      </div>}
    </header>
    {rows.length ? <div className={styles.tableWrap} role="region" aria-label="Scrollable daily channel counts" tabIndex={0}>
      <table className={styles.table} aria-labelledby={headingId}>
        <thead><tr><th scope="col">Date</th>{channels.map(channel => <th key={channel.key} scope="col">{channel.label}</th>)}</tr></thead>
        <tbody>{rows.map(day => {
          const label = dateFormat.format(new Date(`${day.date}T00:00:00Z`));
          return <tr key={day.date}>
            <th scope="row"><time dateTime={day.date}>{label}</time></th>
            {channels.map(channel => {
              const count = day[channel.key];
              if (typeof count !== "number" || !Number.isFinite(count)) {
                return <td key={channel.key}><span className={styles.unavailable} aria-label="Unavailable">—</span></td>;
              }
              if (count <= 0) return <td key={channel.key}>{count}</td>;
              const title = `${channel.label} on ${label}`;
              const countId = `${headingId}-${day.date}-${channel.key}`;
              const formattedCount = countFormat.format(count);
              return <td key={channel.key}>
                <button
                  className={styles.countButton}
                  type="button"
                  aria-label={title}
                  aria-describedby={countId}
                  onClick={() => onOpen(title, channel.description, { dailyActivity: channel.key, day: day.date }, data.meta.hubspotUrls[channel.url])}
                >{formattedCount}</button>
                <span id={countId} hidden>Matching records {formattedCount}</span>
              </td>;
            })}
          </tr>;
        })}</tbody>
      </table>
    </div> : <p className={styles.empty}>No activity dates in the selected period.</p>}
  </section>;
}
