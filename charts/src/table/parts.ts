// Tables of charts that show parts of a whole, spread and relations.

import { boxStats } from "../draw/boxplot";
import { otherLabel, pieParts, waffleParts } from "../draw/part";
import { quadrantOf, scatterPoints } from "../draw/scatter";
import { histogramShares, pyramidParts } from "../draw/shares";
import { fanModel, median } from "../draw/spread";
import { groupLabel, treemapGroups } from "../draw/treemap";
import { fmtNum } from "../format";
import { valueAt, xKeys } from "../scene";
import type { ChartProps, ChartTable } from "../types";
import { tableWords } from "./words";

export function partsTable(p: ChartProps): ChartTable | null {
  const { pl, n, rowLabel, caption } = tableWords(p);
  switch (p.type) {
    case "boxplot": {
      const hl = p.highlight;
      const hlLabel = hl ? (p.categories?.find((c) => c.key === hl)?.label ?? hl) : null;
      return {
        caption,
        columns: [
          pl ? "Grupa" : "Group",
          "Min",
          pl ? "Kwartyl dolny" : "Lower quartile",
          pl ? "Mediana" : "Median",
          pl ? "Kwartyl górny" : "Upper quartile",
          "Max",
          ...(hlLabel ? [hlLabel] : []),
        ],
        rows: p.series.map((g) => {
          const st = boxStats(g.points.map((q) => q.y));
          return [
            p.formatPeriod?.(g.label) ?? g.label,
            n(st?.min),
            n(st?.q1),
            n(st?.med),
            n(st?.q3),
            n(st?.max),
            ...(hl ? [n(valueAt(g, hl))] : []),
          ];
        }),
        numeric: [false, true, true, true, true, true, ...(hl ? [true] : [])],
      };
    }
    case "treemap": {
      const s = p.series[0];
      const keys = xKeys(p, s ? [s] : []).sort((a, b) => (valueAt(s, b) ?? 0) - (valueAt(s, a) ?? 0));
      const tot = keys.reduce((a, k) => a + Math.max(0, valueAt(s, k) ?? 0), 0) || 1;
      const groups = treemapGroups(p);
      if (groups)
        return {
          caption,
          columns: [pl ? "Grupa" : "Group", pl ? "Część" : "Part", s?.label ?? "", pl ? "Udział, %" : "Share, %"],
          rows: groups.flatMap((g) =>
            g.keys.map((k) => [
              groupLabel(p, g.group),
              rowLabel(k),
              n(valueAt(s, k)),
              fmtNum(((valueAt(s, k) ?? 0) / tot) * 100, p.lang, 1),
            ]),
          ),
          numeric: [false, false, true, true],
        };
      return {
        caption,
        columns: [pl ? "Część" : "Part", s?.label ?? "", pl ? "Udział, %" : "Share, %"],
        rows: keys.map((k) => [rowLabel(k), n(valueAt(s, k)), fmtNum(((valueAt(s, k) ?? 0) / tot) * 100, p.lang, 1)]),
        numeric: [false, true, true],
      };
    }
    case "stacked-bars":
    case "segmented-bar": {
      if (p.type === "segmented-bar") {
        const s = p.series[0];
        const keys = xKeys(p, s ? [s] : []);
        const tot = keys.reduce((a, k) => a + Math.max(0, valueAt(s, k) ?? 0), 0) || 1;
        return {
          caption,
          columns: [pl ? "Część" : "Part", s?.label ?? "", pl ? "Udział, %" : "Share, %"],
          rows: keys.map((k) => [rowLabel(k), n(valueAt(s, k)), fmtNum(((valueAt(s, k) ?? 0) / tot) * 100, p.lang, 1)]),
          numeric: [false, true, true],
        };
      }
      const keys = xKeys(p);
      return {
        caption,
        columns: [pl ? "Kategoria" : "Category", ...p.series.map((s) => `${s.label}, %`)],
        rows: keys.map((k) => {
          const tot = p.series.reduce((a, s) => a + Math.max(0, valueAt(s, k) ?? 0), 0) || 1;
          return [rowLabel(k), ...p.series.map((s) => fmtNum(((valueAt(s, k) ?? 0) / tot) * 100, p.lang, 1))];
        }),
        numeric: [false, ...p.series.map(() => true)],
      };
    }
    case "pyramid": {
      const { L, R, over, keys, val, pct } = pyramidParts(p);
      const cols = [L, R, ...over].filter((s): s is NonNullable<typeof s> => !!s);
      return {
        caption,
        columns: [pl ? "Wiek" : "Age", ...cols.map((s) => (pct ? `${s.label}, %` : s.label))],
        rows: keys
          .slice()
          .reverse()
          .map((k) => [rowLabel(k), ...cols.map((s) => n(val(s, k), pct ? 2 : p.unit.decimals))]),
        numeric: [false, ...cols.map(() => true)],
      };
    }
    case "histogram": {
      const s = p.series[0];
      const keys = xKeys(p, s ? [s] : []);
      if (p.opts?.cumulative) {
        const sh = histogramShares(p);
        const rows = keys.map((k, i) => [
          rowLabel(k),
          n(valueAt(s, k)),
          fmtNum(sh.share[i]!, p.lang, 1),
          fmtNum(sh.cumulative[i]!, p.lang, 1),
        ]);
        return {
          caption,
          columns: [pl ? "Przedział" : "Bin", s?.label ?? "", pl ? "Udział, %" : "Share, %", pl ? "Narastająco, %" : "Cumulative, %"],
          rows,
          numeric: [false, true, true, true],
        };
      }
      const rows = keys.map((k) => [rowLabel(k), n(valueAt(s, k))]);
      if (p.reference) rows.push([p.reference.label, "–"]);
      return { caption, columns: [pl ? "Przedział" : "Bin", s?.label ?? ""], rows, numeric: [false, true] };
    }
    case "scatter": {
      const { xs, ys, ss, pts } = scatterPoints(p);
      const quad = !!p.opts?.quadrants && pts.length > 0;
      const mx = pts.reduce((a, q) => a + q.x, 0) / (pts.length || 1);
      const my = pts.reduce((a, q) => a + q.y, 0) / (pts.length || 1);
      return {
        caption,
        columns: [
          pl ? "Jednostka" : "Unit",
          xs?.label ?? "x",
          ys?.label ?? "y",
          ...(ss ? [ss.label] : []),
          ...(quad ? [pl ? "Ćwiartka (wobec średnich)" : "Quadrant (vs means)"] : []),
        ],
        rows: pts.map((pt) => [
          rowLabel(pt.key),
          n(pt.x, xs?.unit?.decimals ?? p.unit.decimals),
          n(pt.y, ys?.unit?.decimals ?? p.unit.decimals),
          ...(ss ? [n(pt.s ?? null, ss.unit?.decimals ?? p.unit.decimals)] : []),
          ...(quad ? [quadrantOf(pt, mx, my, p.lang)] : []),
        ]),
        numeric: [false, true, true, ...(ss ? [true] : []), ...(quad ? [false] : [])],
      };
    }
    case "pie": {
      // every part, also those folded into "Pozostałe" in the chart
      const s = p.series[0];
      const { all, total } = pieParts(p);
      return {
        caption,
        columns: [pl ? "Część" : "Part", s?.label ?? "", pl ? "Udział, %" : "Share, %"],
        rows: all.map((a) => [a.label, n(a.value), fmtNum(total ? (a.value / total) * 100 : 0, p.lang, 1)]),
        numeric: [false, true, true],
      };
    }
    case "waffle": {
      const s = p.series[0];
      const { parts, rest, of100 } = waffleParts(p);
      const rows = parts.map((pt) => [pt.label, n(pt.value), String(pt.cells)]);
      if (rest > 0) rows.push([otherLabel(p.lang), of100 ? n(100 - parts.reduce((a, b) => a + b.value, 0)) : "–", String(rest)]);
      return {
        caption,
        columns: [pl ? "Część" : "Part", s?.label ?? "", pl ? "Kwadraty (na 100)" : "Squares (of 100)"],
        rows,
        numeric: [false, true, true],
      };
    }
    case "strip": {
      const units = xKeys(p);
      const rows = units.map((u) => [rowLabel(u), ...p.series.map((g) => n(valueAt(g, u)))]);
      rows.push([pl ? "Mediana" : "Median", ...p.series.map((g) => n(median(g.points.map((q) => q.y))))]);
      return {
        caption,
        columns: [pl ? "Jednostka" : "Unit", ...p.series.map((g) => g.label)],
        rows,
        numeric: [false, ...p.series.map(() => true)],
      };
    }
    case "fan": {
      const m = fanModel(p);
      const cols = m.bands.length ? [m.line, ...m.bands.flatMap((b) => [b.lower, b.upper])].filter((x) => !!x) : m.scenarios;
      return {
        caption,
        columns: [pl ? "Okres" : "Period", ...cols.map((s) => s!.label)],
        rows: m.xs.map((x) => [rowLabel(x), ...cols.map((s) => n(valueAt(s, x)))]),
        numeric: [false, ...cols.map(() => true)],
      };
    }
    default:
      return null;
  }
}
