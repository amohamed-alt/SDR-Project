"use client";

import { lazy, Suspense, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import type { ChartDatum } from "@/lib/types";
import { EmptyChart, formatNumber } from "./DashboardPrimitives";
import styles from "./DashboardCharts.module.css";

const ExecutionPlot = lazy(() => import("./DashboardChartPlots").then(module => ({ default: module.DailyExecutionPlot })));
const VolumePlot = lazy(() => import("./DashboardChartPlots").then(module => ({ default: module.DailyVolumePlot })));
const DonutPlot = lazy(() => import("./DashboardChartPlots").then(module => ({ default: module.DonutPlot })));
const BarPlot = lazy(() => import("./DashboardChartPlots").then(module => ({ default: module.HorizontalBarsPlot })));
const colors = ["var(--green)", "#f1bd28", "var(--blue)", "var(--purple)", "#e85d4a", "var(--teal)", "#d98d25", "#6a7d75"];

function ChartFrame({ children, height, shape }: { children: ReactNode; height: number; shape: "line" | "bars" | "donut" }) {
  const frame = useRef<HTMLDivElement>(null);
  const [nearViewport, setNearViewport] = useState(false);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    if (typeof IntersectionObserver === "undefined") {
      const timer = window.setTimeout(() => setNearViewport(true), 0);
      return () => window.clearTimeout(timer);
    }
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      setNearViewport(true);
    }, { rootMargin: "180px 0px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const silhouette = <div className={`${styles.placeholder} ${styles[shape]}`} aria-hidden="true"/>;
  return <div ref={frame} className={styles.frame} style={{ minHeight: height }}>
    {nearViewport ? <Suspense fallback={silhouette}>{children}</Suspense> : silhouette}
  </div>;
}

export function DailyExecutionChart(props: Omit<ComponentProps<typeof ExecutionPlot>, "height">) {
  const height = 330;
  return <ChartFrame height={height} shape="line"><ExecutionPlot {...props} height={height}/></ChartFrame>;
}

export function DailyVolumeChart(props: Omit<ComponentProps<typeof VolumePlot>, "height">) {
  const height = 340;
  return <ChartFrame height={height} shape="bars"><VolumePlot {...props} height={height}/></ChartFrame>;
}

export function DonutChart({ data, centerLabel, onSelect, label = name => name }: {
  data: ChartDatum[]; centerLabel: string; onSelect?: (item: ChartDatum) => void; label?: (name: string) => string;
}) {
  if (!data.length) return <EmptyChart/>;
  const height = 250;
  const visibleData = data.slice(0, 8).map((item, index) => ({ ...item, displayName: label(item.name), color: colors[index] }));
  return <div className={"donut-wrap" + (onSelect ? " is-clickable" : "")}>
    <ChartFrame height={height} shape="donut"><DonutPlot data={visibleData} height={height} onSelect={onSelect}/></ChartFrame>
    <div className="donut-center"><strong>{formatNumber(data.reduce((sum, item) => sum + item.value, 0))}</strong><span>{centerLabel}</span></div>
    <div className="legend-list">{visibleData.map(item => <button type="button" disabled={!onSelect} onClick={() => onSelect?.(item)} key={item.name}>
      <i style={{ background: item.color }}/><span>{item.displayName}</span><b>{item.value}</b>
    </button>)}</div>
  </div>;
}

export function HorizontalBars({ data, color = "var(--green)", amount = false, onSelect }: {
  data: ChartDatum[]; color?: string; amount?: boolean; onSelect?: (item: ChartDatum) => void;
}) {
  if (!data.length) return <EmptyChart/>;
  const visibleData = data.slice(0, 10);
  const height = Math.max(250, Math.min(440, visibleData.length * 40 + 50));
  return <ChartFrame height={height} shape="bars">
    <BarPlot data={visibleData} height={height} color={color} amount={amount} onSelect={onSelect}/>
  </ChartFrame>;
}
