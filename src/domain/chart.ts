// Turns values into positions for the line chart. Pure; tested in chart.test.ts.

/** Round numbers inside [min, max] for the y axis: about 3 of them. */
export function niceTicks(min: number, max: number): number[] {
  const range = Math.max(max - min, 1);
  const power = 10 ** Math.floor(Math.log10(range / 3));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => range / s <= 4) ?? power * 10;
  const ticks: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step / 1000; v += step) {
    ticks.push(Math.round(v * 1000) / 1000);
  }
  return ticks;
}

export type ChartPoint = { date: Date; value: number };

export type ChartLine = {
  x: number;
  y: number;
  length: number;
  /** Radians. */
  angle: number;
  /** A long break with no sessions; drawn dashed. */
  gapDays: number | null;
};

const GAP_DAYS = 60;

export function layoutChart(
  points: ChartPoint[],
  size: { width: number; height: number },
  includeValues: number[] = [],
) {
  const values = [...points.map((p) => p.value), ...includeValues];
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const pad = Math.max((high - low) * 0.12, high * 0.03, 0.5);
  const [min, max] = [Math.max(0, low - pad), high + pad];
  const t0 = points[0].date.getTime();
  const span = Math.max(points[points.length - 1].date.getTime() - t0, 1);

  const x = (d: Date) =>
    points.length === 1 ? size.width / 2 : ((d.getTime() - t0) / span) * size.width;
  const y = (v: number) => size.height - ((v - min) / (max - min)) * size.height;

  const dots = points.map((p) => ({ x: x(p.date), y: y(p.value) }));
  const lines = dots.slice(1).map((b, i): ChartLine => {
    const a = dots[i];
    const days = (points[i + 1].date.getTime() - points[i].date.getTime()) / 86_400_000;
    return {
      x: a.x,
      y: a.y,
      length: Math.hypot(b.x - a.x, b.y - a.y),
      angle: Math.atan2(b.y - a.y, b.x - a.x),
      gapDays: days >= GAP_DAYS ? Math.round(days) : null,
    };
  });
  return { dots, lines, y, ticks: niceTicks(min, max) };
}
