// One scale, one unit: series of another unit are named under the chart instead of being drawn on a scale that is not theirs.

import type { ChartProps, ChartType, Series } from "./types";

/** Charts that give each series, or each axis, a scale of its own. */
const OWN_SCALES: ReadonlySet<ChartType> = new Set<ChartType>([
  "scatter",
  "sparkline-table",
  "scorecard",
  "table",
  "symbol-map",
  "kpi-card",
  "sparkline",
]);

/**
 * What a chart with one scale draws: the series in the unit of the chart (or, where no series has it, in the unit
 * of the first series), and those left out. Without a second unit the chart comes back as it was given.
 */
export function oneUnit<P extends ChartProps>(p: P): { p: P; left: Series[] } {
  const same = { p, left: [] };
  if (OWN_SCALES.has(p.type) || (p.type === "small-multiples" && p.opts?.sharedY === false)) return same;
  const unitOf = (s: Series) => s.unit ?? p.unit;
  const symbols = new Set(p.series.map((s) => unitOf(s).symbol));
  if (symbols.size < 2) return same;
  const unit = symbols.has(p.unit.symbol) ? p.unit : unitOf(p.series[0]!);
  const fits = (s: Series) => unitOf(s).symbol === unit.symbol;
  return { p: { ...p, unit, series: p.series.filter(fits) }, left: p.series.filter((s) => !fits(s)) };
}

/** "Not on this scale: average wage (zł)"; empty when every series is drawn. */
export function leftOutText(p: ChartProps, left: Series[]): string {
  if (!left.length) return "";
  const names = left.map((s) => (s.unit?.symbol ? `${s.label} (${s.unit.symbol})` : s.label)).join(", ");
  return `${p.lang === "pl" ? "Nie na tej skali" : "Not on this scale"}: ${names}`;
}
