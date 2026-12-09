"use client";

import {
  Bar, BarChart, CartesianGrid, Cell, Pie,
  PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import type { ChartDatum } from "@/lib/types";
import { formatNumber } from "./DashboardPrimitives";

const GRID = "#dce7e2";
const TICK = "#667a71";
const dailyTick = { fill: TICK, fontSize: 11 };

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
