// Table view of every chart. The table carries every number the chart shows: the tooltip is never the only way to a value.

import { fmtNum } from "./format";
import { forecastStart, valueAt, words, xKeys } from "./scene";
import { compareTable } from "./table/compare";
import { mapsTable } from "./table/maps";
import { partsTable } from "./table/parts";
import { tableWords } from "./table/words";
import type { ChartProps, ChartTable } from "./types";
import { oneUnit } from "./units";

const isTimeType = (t: string) =>
  ["line-band", "line-highlight", "columns", "small-multiples", "area-share", "area", "stacked-area", "combo", "bump"].includes(t);

/** One row per period or category, one column per series: charts over time and grouped bars. */
function seriesTable(p: ChartProps): ChartTable {
  const { pl, n, rowLabel, caption } = tableWords(p);
  // time charts and grouped bars: one row per period/category, one column per series
  const xs = xKeys(p);
  // Two units in one chart: the chart draws one of them, the table has all, each in its own.
  const mixed = oneUnit(p).left.length > 0;
  const share = !mixed && (p.type === "area-share" || (!!p.opts?.percent && (p.type === "stacked-columns" || p.type === "stacked-area")));
  const series = share && p.type !== "area-share" ? p.series.slice(0, 6) : p.series;
  const totals = new Map(xs.map((x) => [x, series.reduce((a, s) => a + Math.max(0, valueAt(s, x) ?? 0), 0) || 1]));
  // forecast flag (opts.forecastFrom) on time charts
  const fi = ["line-band", "line-highlight", "columns"].includes(p.type) ? forecastStart(xs, p.opts?.forecastFrom) : xs.length;
  const flag = fi < xs.length;
  const w = words(p.lang);
  return {
    caption,
    columns: [
      isTimeType(p.type) || p.type === "stacked-columns" ? (pl ? "Okres" : "Period") : pl ? "Kategoria" : "Category",
      ...series.map((s) => {
        const symbol = mixed ? (s.unit ?? p.unit).symbol : "";
        return share ? `${s.label}, %` : symbol ? `${s.label}, ${symbol}` : s.label;
      }),
      ...(flag ? [w.type] : []),
    ],
    rows: xs.map((x, i) => [
      rowLabel(x),
      ...series.map((s) => {
        const v = valueAt(s, x);
        return share && v !== null
          ? fmtNum((Math.max(0, v) / totals.get(x)!) * 100, p.lang, 1)
          : n(v, mixed ? (s.unit ?? p.unit).decimals : undefined);
      }),
      ...(flag ? [i >= fi ? w.forecast : w.actual] : []),
    ]),
    numeric: [false, ...series.map(() => true), ...(flag ? [false] : [])],
  };
}

export function toTable(p: ChartProps): ChartTable {
  if (oneUnit(p).left.length) return seriesTable(p);
  return compareTable(p) ?? partsTable(p) ?? mapsTable(p) ?? seriesTable(p);
}
