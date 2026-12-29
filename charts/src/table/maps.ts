// Tables of maps, flows, cards and tables.

import { kpiModel, tableRows } from "../draw/cards";
import { mapClasses, miniSeries } from "../draw/classes";
import { heatGrid } from "../draw/heatmap";
import { sankeyFlows } from "../draw/sankey";
import { sparkRow } from "../draw/sparkline-table";
import { symbolSeries } from "../draw/symbol-map";
import { fmtDiff, fmtNum, periodLabel } from "../format";
import { mapOf, regionValues } from "../regions";
import { valueAt, xKeys } from "../scene";
import type { ChartProps, ChartTable } from "../types";
import { tableWords } from "./words";

export function mapsTable(p: ChartProps): ChartTable | null {
  const { pl, n, rowLabel, caption } = tableWords(p);
  switch (p.type) {
    case "choropleth":
    case "tile-map": {
      const s = p.series[0];
      const values = regionValues(s);
      const mc = mapClasses(p, values);
      // tile-map opts.mini: the history of every region after the latest value and class
      const hist = p.type === "tile-map" && p.opts?.mini ? xKeys(p, p.series.slice(1)) : [];
      const rows = mapOf(p)
        .regions.map((t) => {
          const v = values.get(t.key) ?? null;
          const k = mc.of(t.key, v);
          const h = miniSeries(p, t.key);
          const name = p.categories?.find((c) => c.key === t.key)?.label ?? (pl ? t.name_pl : t.name_en);
          return { name, v, row: [name, n(v), k < 0 ? "–" : mc.labels[k]!, ...hist.map((x) => n(valueAt(h, x)))] };
        })
        .sort((a, b) => a.name.localeCompare(b.name, p.lang));
      return {
        caption,
        columns: [mapOf(p).name[p.lang], s?.label ?? (pl ? "Wartość" : "Value"), pl ? "Klasa" : "Class", ...hist.map((x) => rowLabel(x))],
        rows: rows.map((r) => r.row),
        numeric: [false, true, false, ...hist.map(() => true)],
      };
    }
    case "heatmap": {
      const g = heatGrid(p);
      return {
        caption,
        columns: [g.cols[0] === "01" ? (pl ? "Rok" : "Year") : pl ? "Kategoria" : "Category", ...g.colLabel],
        rows: g.rows.map((_, r) => [g.rowLabel[r]!, ...g.cols.map((__, c) => n(g.value(r, c)))]),
        numeric: [false, ...g.cols.map(() => true)],
      };
    }
    case "sparkline-table": {
      return {
        caption,
        columns: [pl ? "Wskaźnik" : "Indicator", pl ? "Okres" : "Period", pl ? "Wartość" : "Value", pl ? "Zmiana" : "Change"],
        rows: p.series.map((s) => {
          const r = sparkRow(s, p.unit, p.lang);
          const d = r.last && r.prev ? r.last.y! - r.prev.y! : null;
          return [s.label, r.last ? periodLabel(r.last.x, p.lang) : "–", r.value, d === null ? "–" : fmtDiff(d, r.unit, p.lang)];
        }),
        numeric: [false, false, true, true],
      };
    }
    case "symbol-map": {
      const { size, rate } = symbolSeries(p);
      const vs = regionValues(size);
      const rs = regionValues(rate);
      const rows = mapOf(p)
        .regions.map((t) => {
          const name = p.categories?.find((c) => c.key === t.key)?.label ?? (pl ? t.name_pl : t.name_en);
          return {
            name,
            row: [name, n(vs.get(t.key) ?? null), ...(rate ? [n(rs.get(t.key) ?? null, rate.unit?.decimals ?? p.unit.decimals)] : [])],
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name, p.lang));
      return {
        caption,
        columns: [mapOf(p).name[p.lang], size?.label ?? (pl ? "Wartość" : "Value"), ...(rate ? [rate.label] : [])],
        rows: rows.map((r) => r.row),
        numeric: [false, true, ...(rate ? [true] : [])],
      };
    }
    case "sankey": {
      const s = p.series[0];
      const flows = sankeyFlows(p);
      const out = new Map<string, number>();
      for (const f of flows) out.set(f.from, (out.get(f.from) ?? 0) + f.value);
      return {
        caption,
        columns: [pl ? "Skąd" : "From", pl ? "Dokąd" : "To", s?.label ?? "", pl ? "Udział w odpływie, %" : "Share of origin, %"],
        rows: flows.map((f) => [rowLabel(f.from), rowLabel(f.to), n(f.value), fmtNum((f.value / (out.get(f.from) || 1)) * 100, p.lang, 1)]),
        numeric: [false, false, true, true],
      };
    }
    case "kpi-card":
    case "sparkline": {
      const s = p.series[0];
      const u = s?.unit ?? p.unit;
      const pts = (s?.points ?? []).filter((q) => q.y !== null);
      const rows = pts.map((q, i) => [
        rowLabel(q.x),
        fmtNum(q.y, p.lang, u.decimals),
        i > 0 ? fmtDiff(q.y! - pts[i - 1]!.y!, u, p.lang) : "–",
      ]);
      const target = p.type === "kpi-card" ? kpiModel(p).target : null;
      if (target) rows.push([target.label, fmtNum(target.value, p.lang, u.decimals), "–"]);
      return {
        caption,
        columns: [pl ? "Okres" : "Period", s?.label ?? "", pl ? "Zmiana" : "Change"],
        rows,
        numeric: [false, true, true],
      };
    }
    case "table": {
      const rows = tableRows(p);
      return {
        caption,
        columns: [pl ? "Kategoria" : "Category", ...p.series.map((s) => s.label)],
        rows: rows.map((rw) => [
          rw.kind === "group" ? `${rw.label} (${pl ? "razem" : "total"})` : rw.label,
          ...rw.values.map((v, j) => n(v, p.series[j]?.unit?.decimals ?? p.unit.decimals)),
        ]),
        numeric: [false, ...p.series.map(() => true)],
      };
    }
    default:
      return null;
  }
}
