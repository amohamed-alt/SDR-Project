"use client";

import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, Pie,
  PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import type { RecordCondition } from "@/lib/dashboard-records";
import type { ActivityRow, ChartDatum, DailyActivityDatum } from "@/lib/types";
import { formatNumber } from "./DashboardPrimitives";

const GRID = "#dce7e2";
const TICK = "#667a71";
const dailyTick = { fill: TICK, fontSize: 11 };
const dateLabel = (date: string) => date.slice(5);

type DailyPlotProps = {
  data: DailyActivityDatum[];
  height: number;
  onSelect: (type: ActivityRow["type"], entry: unknown, label: string, where?: RecordCondition[]) => void;
};

type DonutEntry = ChartDatum & { displayName: string; color: string };
type BarPlotProps = {
  data: ChartDatum[];
  height: number;
  color: string;
  amount: boolean;
  onSelect?: (item: ChartDatum) => void;
};

function ChartTooltip({ active, payload, label }: { active?: boolean; payload?: ReadonlyArray<{ name?: string; value?: number; color?: string }>; label?: string }) {
  if (!active || !payload?.length) return null;
  return <div className="chart-tooltip">
    {label && <strong>{label}</strong>}
    {payload.map((item, index) => <div key={(item.name ?? "value") + "-" + index}>
      <span style={{ background: item.color }}/>{item.name}: <b>{formatNumber(item.value ?? 0)}</b>
    </div>)}
  </div>;
}

function selectedDatum(entry: unknown) {
  const candidate = entry as ChartDatum & { payload?: ChartDatum };
  return candidate.payload ?? candidate;
}

export function DailyExecutionPlot({ data, height, onSelect, gradientId }: DailyPlotProps & { gradientId: string }) {
  return <ResponsiveContainer width="100%" height={height}>
    <AreaChart data={data} margin={{ left: -12, right: 10, top: 12 }}>
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="5%" stopColor="var(--green)" stopOpacity={0.28}/>
          <stop offset="95%" stopColor="var(--green)" stopOpacity={0}/>
        </linearGradient>
      </defs>
      <CartesianGrid strokeDasharray="3 3" stroke={GRID}/>
      <XAxis dataKey="date" tickFormatter={dateLabel} tick={dailyTick} axisLine={false}/>
      <YAxis tick={dailyTick} axisLine={false}/>
      <Tooltip content={<ChartTooltip/>}/>
      <Legend/>
      <Area type="monotone" dataKey="calls" name="Calls" stroke="var(--green)" fill={`url(#${gradientId})`} strokeWidth={2.5} cursor="pointer" onClick={entry => onSelect("Call", entry, "Calls")}/>
      <Line type="monotone" dataKey="connected" name="Connected calls" stroke="var(--blue)" strokeWidth={2} cursor="pointer" onClick={entry => onSelect("Call", entry, "Connected calls", [{ field: "status", value: "Connected" }])}/>
      <Line type="monotone" dataKey="tasksCompleted" name="Completed tasks" stroke="#d98d25" strokeWidth={2} cursor="pointer" onClick={entry => onSelect("Task", entry, "Completed tasks", [{ field: "isOpen", value: false }])}/>
      <Line type="monotone" dataKey="meetingsBooked" name="Meetings" stroke="var(--purple)" strokeWidth={2} cursor="pointer" onClick={entry => onSelect("Meeting", entry, "Meetings")}/>
      <Line type="monotone" dataKey="whatsAppMessages" name="WhatsApp messages" stroke="var(--chart-whatsapp, #25D366)" strokeWidth={2.5} cursor="pointer" onClick={entry => onSelect("WhatsApp", entry, "WhatsApp messages")}/>
    </AreaChart>
  </ResponsiveContainer>;
}

export function DailyVolumePlot({ data, height, onSelect }: DailyPlotProps) {
  return <ResponsiveContainer width="100%" height={height}>
    <BarChart data={data}>
      <CartesianGrid strokeDasharray="3 3" stroke={GRID}/>
      <XAxis dataKey="date" tickFormatter={dateLabel} tick={dailyTick}/>
      <YAxis tick={dailyTick}/>
      <Tooltip content={<ChartTooltip/>}/>
      <Legend/>
      <Bar dataKey="calls" name="Calls" fill="var(--green)" radius={[5, 5, 0, 0]} cursor="pointer" onClick={entry => onSelect("Call", entry, "Calls")}/>
      <Bar dataKey="tasksCompleted" name="Completed tasks" fill="#f1bd28" radius={[5, 5, 0, 0]} cursor="pointer" onClick={entry => onSelect("Task", entry, "Completed tasks", [{ field: "isOpen", value: false }])}/>
      <Bar dataKey="emailsSent" name="Emails sent" fill="var(--blue)" radius={[5, 5, 0, 0]} cursor="pointer" onClick={entry => onSelect("Email", entry, "Emails sent")}/>
      <Bar dataKey="meetingsBooked" name="Meetings" fill="var(--purple)" radius={[5, 5, 0, 0]} cursor="pointer" onClick={entry => onSelect("Meeting", entry, "Meetings")}/>
      <Bar dataKey="whatsAppMessages" name="WhatsApp messages" fill="var(--chart-whatsapp, #25D366)" radius={[5, 5, 0, 0]} cursor="pointer" onClick={entry => onSelect("WhatsApp", entry, "WhatsApp messages")}/>
    </BarChart>
  </ResponsiveContainer>;
}

export function DonutPlot({ data, height, onSelect }: { data: DonutEntry[]; height: number; onSelect?: (item: ChartDatum) => void }) {
  return <ResponsiveContainer width="100%" height={height}>
    <PieChart>
      <Pie data={data} dataKey="value" nameKey="displayName" innerRadius={62} outerRadius={92} paddingAngle={2} stroke="#fff" strokeWidth={2} cursor={onSelect ? "pointer" : "default"} onClick={onSelect ? entry => onSelect(selectedDatum(entry)) : undefined}>
        {data.map(entry => <Cell key={entry.name} fill={entry.color}/>)}
      </Pie>
      <Tooltip content={<ChartTooltip/>}/>
    </PieChart>
  </ResponsiveContainer>;
}

export function HorizontalBarsPlot({ data, height, color, amount, onSelect }: BarPlotProps) {
  return <ResponsiveContainer width="100%" height={height}>
    <BarChart data={data} layout="vertical" margin={{ left: 10, right: 24 }}>
      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={GRID}/>
      <XAxis type="number" tick={dailyTick} axisLine={false} tickLine={false} tickFormatter={amount ? value => "$" + Math.round(value / 1000) + "k" : undefined}/>
      <YAxis type="category" dataKey="name" width={125} tick={{ fill: "#31483e", fontSize: 11 }} axisLine={false} tickLine={false}/>
      <Tooltip content={<ChartTooltip/>}/>
      <Bar dataKey={amount ? "amount" : "value"} name={amount ? "Amount" : "Records"} fill={color} radius={[0, 7, 7, 0]} cursor={onSelect ? "pointer" : "default"} onClick={onSelect ? entry => onSelect(selectedDatum(entry)) : undefined}/>
    </BarChart>
  </ResponsiveContainer>;
}
