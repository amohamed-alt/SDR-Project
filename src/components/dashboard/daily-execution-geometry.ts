export const EXECUTION_PLOT = { width: 1000, height: 330, left: 44, right: 972, top: 28, bottom: 288 } as const;

const TICK_STEPS = [1, 2, 2.5, 5, 10];
const LABEL_GAP = 17;

export function executionAxis(maximum: number): { max: number; ticks: number[] } {
  const upper = Number.isFinite(maximum) ? Math.max(1, maximum) : 1;
  const desiredStep = Math.max(1, upper / 4);
  const magnitude = 10 ** Math.floor(Math.log10(desiredStep));
  const step = TICK_STEPS.map(scale => scale * magnitude)
    .find(candidate => Number.isInteger(candidate) && candidate >= desiredStep) ?? magnitude * 10;
  const intervals = Math.ceil(upper / step);
  const ticks = Array.from({ length: intervals + 1 }, (_, index) => index * step);
  return { max: intervals * step, ticks };
}

export function executionX(index: number, count: number): number {
  const { left, right } = EXECUTION_PLOT;
  return count <= 1 ? (left + right) / 2 : left + index * (right - left) / (count - 1);
}

export function executionY(value: number, maximum: number): number {
  const { top, bottom } = EXECUTION_PLOT;
  const share = maximum > 0 && Number.isFinite(value) ? Math.min(1, Math.max(0, value / maximum)) : 0;
  return bottom - share * (bottom - top);
}

type Point = { x: number; y: number };

function coordinate(x: number, y: number): string {
  return `${Number(x.toFixed(2))} ${Number(y.toFixed(2))}`;
}

function segmentPath(points: Point[]): string {
  const slopes = points.slice(1).map((point, index) => (point.y - points[index].y) / (point.x - points[index].x));
  const tangents = points.map((_, index) => {
    const before = slopes[index - 1];
    const after = slopes[index];
    if (before === undefined || after === undefined) return before ?? after ?? 0;
    // A flat section or change of direction needs a horizontal tangent to avoid overshoot.
    return before * after > 0 ? 2 * before * after / (before + after) : 0;
  });
  const first = points[0];
  let path = `M ${coordinate(first.x, first.y)}`;
  for (let index = 1; index < points.length; index++) {
    const start = points[index - 1];
    const end = points[index];
    const controlDistance = (end.x - start.x) / 3;
    const outgoing = coordinate(start.x + controlDistance, start.y + controlDistance * tangents[index - 1]);
    const incoming = coordinate(end.x - controlDistance, end.y - controlDistance * tangents[index]);
    path += ` C ${outgoing} ${incoming} ${coordinate(end.x, end.y)}`;
  }
  return path;
}

export function executionPaths(values: (number | undefined)[], maximum: number): { line: string; area: string } {
  const segments: Point[][] = [];
  let segment: Point[] = [];
  for (const [index, value] of values.entries()) {
    if (value === undefined || !Number.isFinite(value)) {
      if (segment.length) segments.push(segment);
      segment = [];
    } else {
      segment.push({ x: executionX(index, values.length), y: executionY(value, maximum) });
    }
  }
  if (segment.length) segments.push(segment);

  const lines = segments.map(segmentPath);
  const areas = segments.map((points, index) => {
    const bottom = EXECUTION_PLOT.bottom;
    return `${lines[index]} L ${coordinate(points[points.length - 1].x, bottom)} L ${coordinate(points[0].x, bottom)} Z`;
  });
  return { line: lines.join(' '), area: areas.join(' ') };
}

export function executionLabels<T extends { y: number }>(points: T[]): (T & { labelY: number })[] {
  const { top, bottom } = EXECUTION_PLOT;
  const labelTop = top - 12;
  const gap = Math.min(LABEL_GAP, (bottom - top) / Math.max(1, points.length - 1));
  const labels = points.slice().sort((a, b) => a.y - b.y).map(point => ({ ...point, labelY: 0 }));
  let minimum = labelTop;
  for (const label of labels) {
    label.labelY = Math.max(minimum, Math.min(bottom, label.y));
    minimum = label.labelY + gap;
  }
  let maximum = bottom;
  for (let index = labels.length - 1; index >= 0; index--) {
    const label = labels[index];
    label.labelY = Math.max(labelTop, Math.min(maximum, label.labelY));
    maximum = label.labelY - gap;
  }
  return labels;
}
