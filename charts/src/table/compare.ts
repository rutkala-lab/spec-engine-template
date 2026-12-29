// Tables of charts that compare: ranks, variances, contributions, targets.

import { bandText, bulletTarget } from "../draw/compare";
import { contributions } from "../draw/contributions";
import { paretoRows } from "../draw/pareto";
import { rankAt } from "../draw/rank";
import { homeName, scoreRows } from "../draw/scorecard";
import { fmtDiff, fmtNum, fmtSigned, periodLabel } from "../format";
import { valueAt, xKeys } from "../scene";
import type { ChartProps, ChartTable } from "../types";
import { ctxOf, tableWords } from "./words";

/** AC/FC, PY, optional PL, ΔPY and ΔPY% per x (variance charts). */
function varianceTable(p: ChartProps, keys: string[], first: string): ChartTable {
  const pl = p.lang === "pl";
  const by = (id: string) => p.series.find((s) => s.id.toUpperCase() === id);
  const ac = by("AC");
  const py = by("PY");
  const plan = by("PL");
  const fc = by("FC");
  const n = (v: number | null) => fmtNum(v, p.lang, p.unit.decimals);
  const columns = [first, "AC", ...(fc ? ["FC"] : []), "PY", ...(plan ? ["PL"] : []), "ΔPY", "ΔPY%"];
  const rows = keys.map((k) => {
    const a = valueAt(ac, k);
    const f = valueAt(fc, k);
    const b = valueAt(py, k);
    const v = a ?? f;
    const d = v !== null && b !== null ? v - b : null;
    const pc = d !== null && b ? (d / Math.abs(b)) * 100 : null;
    return [
      p.categories?.find((c) => c.key === k)?.label ?? p.formatPeriod?.(k) ?? periodLabel(k, p.lang),
      n(a),
      ...(fc ? [n(f)] : []),
      n(b),
      ...(plan ? [n(valueAt(plan, k))] : []),
      d === null ? "–" : fmtSigned(d, p.lang, p.unit.decimals),
      pc === null ? "–" : `${fmtSigned(pc, p.lang, 1)}%`,
    ];
  });
  return { caption: p.ariaLabel, columns: pl ? columns : columns, rows, numeric: columns.map((_, i) => i > 0) };
}

export function compareTable(p: ChartProps): ChartTable | null {
  const { pl, n, rowLabel, caption } = tableWords(p);
  switch (p.type) {
    case "ibcs-columns":
    case "variance-columns":
      return varianceTable(p, xKeys(p), pl ? "Okres" : "Period");
    case "ibcs-bars":
    case "variance-bars": {
      const ac = p.series.find((s) => s.id.toUpperCase() === "AC");
      const keys = xKeys(p).sort((a, b) => (valueAt(ac, b) ?? -Infinity) - (valueAt(ac, a) ?? -Infinity));
      return varianceTable(p, keys, pl ? "Kategoria" : "Category");
    }
    case "bridge": {
      const s = p.series[0];
      const keys = xKeys(p, s ? [s] : []);
      let acc = p.reference?.value ?? 0;
      const rows = [[p.reference?.label ?? "PY", "–", n(acc)]];
      for (const k of keys) {
        const v = valueAt(s, k) ?? 0;
        acc += v;
        rows.push([rowLabel(k), fmtSigned(v, p.lang, p.unit.decimals), n(acc)]);
      }
      rows.push([p.totalLabel ?? "AC", "–", n(acc)]);
      return {
        caption,
        columns: [pl ? "Pozycja" : "Item", pl ? "Wkład do zmiany" : "Contribution", pl ? "Poziom" : "Level"],
        rows,
        numeric: [false, true, true],
      };
    }
    case "ranking-table": {
      const [cur, prev] = p.series;
      const keys = xKeys(p, cur ? [cur] : []).sort((a, b) => (valueAt(cur, b) ?? -Infinity) - (valueAt(cur, a) ?? -Infinity));
      const prevRank = prev
        ? rankAt(
            keys.map((k) => ({ id: k, label: k, points: [{ x: "p", y: valueAt(prev, k) }] })),
            "p",
          )
        : null;
      return {
        caption,
        columns: [
          pl ? "Miejsce" : "Rank",
          pl ? "Nazwa" : "Name",
          cur?.label ?? "",
          ...(prev ? [prev.label, pl ? "Zmiana" : "Change", pl ? "Poprzednie miejsce" : "Previous rank"] : []),
        ],
        rows: keys.map((k, i) => {
          const a = valueAt(prev, k);
          const b = valueAt(cur, k);
          return [
            String(i + 1),
            rowLabel(k),
            n(b),
            ...(prev ? [n(a), a === null || b === null ? "–" : fmtDiff(b - a, p.unit, p.lang), String(prevRank?.get(k) ?? "–")] : []),
          ];
        }),
        numeric: [true, false, true, ...(prev ? [true, true, true] : [])],
      };
    }
    case "bump": {
      const xs = xKeys(p);
      return {
        caption,
        columns: [pl ? "Okres" : "Period", ...p.series.map((s) => `${s.label} (${pl ? "miejsce" : "rank"})`)],
        rows: xs.map((x) => {
          const r = rankAt(p.series, x);
          return [rowLabel(x), ...p.series.map((s) => (r.get(s.id) ? `${r.get(s.id)}. · ${n(valueAt(s, x))}` : "–"))];
        }),
        numeric: [false, ...p.series.map(() => true)],
      };
    }
    case "lollipop":
    case "ranked-bars":
    case "diverging-bars": {
      const s = p.series[0];
      const keys = xKeys(p, s ? [s] : []).sort((a, b) => (valueAt(s, b) ?? -Infinity) - (valueAt(s, a) ?? -Infinity));
      const rows = keys.map((k) => [
        rowLabel(k),
        p.type === "diverging-bars" ? fmtSigned(valueAt(s, k) ?? 0, p.lang, p.unit.decimals) : n(valueAt(s, k)),
      ]);
      if (p.reference) rows.push([p.reference.label, n(p.reference.value)]);
      return { caption, columns: [pl ? "Kategoria" : "Category", s?.label ?? ""], rows, numeric: [false, true] };
    }
    case "bullet": {
      const s = p.series[0];
      const keys = xKeys(p, s ? [s] : []);
      const target = bulletTarget(p);
      const columns = [pl ? "Miara" : "Measure", s?.label ?? (pl ? "Wartość" : "Value")];
      if (target) columns.push(target.label);
      if (p.band) columns.push(p.bandLabel ?? (pl ? "Pasmo celu" : "Target range"));
      const c = ctxOf(p);
      return {
        caption,
        columns,
        rows: keys.map((k) => [
          rowLabel(k),
          n(valueAt(s, k)),
          ...(target ? [n(target.value)] : []),
          ...(p.band ? [bandText(c, p.band)] : []),
        ]),
        numeric: columns.map((_, i) => i > 0),
      };
    }
    case "dumbbell":
    case "slope": {
      const [a, b] = p.series;
      const keys = xKeys(p, p.series.slice(0, 2));
      if (p.type === "slope") keys.sort((x, y) => (valueAt(b, y) ?? 0) - (valueAt(b, x) ?? 0));
      return {
        caption,
        columns: [pl ? "Kategoria" : "Category", a?.label ?? "", b?.label ?? "", pl ? "Zmiana" : "Change"],
        rows: keys.map((k) => {
          const va = valueAt(a, k);
          const vb = valueAt(b, k);
          return [rowLabel(k), n(va), n(vb), va === null || vb === null ? "–" : fmtDiff(vb - va, p.unit, p.lang)];
        }),
        numeric: [false, true, true, true],
      };
    }
    case "contributions": {
      // every component (also those folded into "Pozostałe" in the chart) and the total, signed, in pp
      const { xs, total } = contributions(p);
      const sign = (v: number | null) => (v === null ? "–" : fmtSigned(v, p.lang, p.unit.decimals || 1));
      return {
        caption,
        columns: [pl ? "Okres" : "Period", ...p.series.map((s) => `${s.label}, pp`), `${total.label}, pp`],
        rows: xs.map((x) => [rowLabel(x), ...p.series.map((s) => sign(valueAt(s, x))), sign(total.at(x))]),
        numeric: [false, ...p.series.map(() => true), true],
      };
    }
    case "waterfall": {
      const s = p.series[0];
      const keys = xKeys(p, s ? [s] : []);
      let acc = 0;
      const rows = keys.map((k) => {
        const v = valueAt(s, k) ?? 0;
        acc += v;
        return [rowLabel(k), fmtSigned(v, p.lang, p.unit.decimals), n(acc)];
      });
      rows.push([p.totalLabel ?? (pl ? "Suma" : "Total"), n(acc), n(acc)]);
      return {
        caption,
        columns: [pl ? "Składnik" : "Component", pl ? "Wkład" : "Contribution", pl ? "Narastająco" : "Running total"],
        rows,
        numeric: [false, true, true],
      };
    }
    case "scorecard": {
      return {
        caption,
        columns: [
          pl ? "Wskaźnik" : "Indicator",
          pl ? "Miara" : "Measure",
          pl ? "Okres" : "Period",
          homeName(p),
          pl ? "Próg" : "Yardstick",
          p.peerLabel ?? "UE-27",
          pl ? "Ocena" : "Verdict",
        ],
        rows: scoreRows(p).map((r) => [
          r.s.label,
          r.measure || "–",
          r.period || "–",
          r.value,
          r.yardstick,
          r.eu,
          r.note ? `${r.word} (${r.note})` : r.word,
        ]),
        numeric: [false, false, false, true, false, true, false],
      };
    }
    case "pareto": {
      const rows = paretoRows(p);
      return {
        caption,
        columns: [
          pl ? "Kategoria" : "Category",
          p.series[0]?.label ?? "",
          pl ? "Udział, %" : "Share, %",
          pl ? "Narastająco, %" : "Cumulative, %",
        ],
        rows: rows.map((rw) => [rw.label, n(rw.value), fmtNum(rw.share, p.lang, 1), fmtNum(rw.cumulative, p.lang, 1)]),
        numeric: [false, true, true, true],
      };
    }
    default:
      return null;
  }
}
