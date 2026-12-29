// Legend of every chart: what is drawn, including band and reference.

import { areaRange } from "./draw/area";
import { groupColors } from "./draw/bars";
import { kpiModel, tableRows } from "./draw/cards";
import { breaksFor, classLabels, mapClasses, valueRamp } from "./draw/classes";
import { bandText, bulletTarget } from "./draw/compare";
import { contributions } from "./draw/contributions";
import { heatGrid } from "./draw/heatmap";
import { heroIndex } from "./draw/line";
import { otherLabel, pieParts, waffleParts } from "./draw/part";
import { linFit, scatterPoints } from "./draw/scatter";
import { pyramidParts } from "./draw/shares";
import { fanModel } from "./draw/spread";
import { symbolSeries } from "./draw/symbol-map";
import { groupLabel, treemapGroups } from "./draw/treemap";
import { fmtNum } from "./format";
import { mapOf, regionValues } from "./regions";
import { COL, catLabel, drawnSeries, forecastStart, intervalOf, rampColors, seriesColor, valueAt, words, xKeys } from "./scene";
import { ctxOf } from "./table/words";
import type { ChartProps, LegendItem } from "./types";

export function legendItems(p: ChartProps): LegendItem[] {
  const pl = p.lang === "pl";
  const c = ctxOf(p);
  const extras: LegendItem[] = [];
  const withBand = () => {
    if (p.band)
      extras.push({ label: p.bandLabel ?? `${pl ? "pasmo celu" : "target range"} ${bandText(c, p.band)}`, color: COL.band, shape: "band" });
  };
  const withRef = (shape: LegendItem["shape"] = "line") => {
    if (p.reference) extras.push({ label: p.reference.label, color: COL.reference, shape });
  };
  const growth = (vals: (number | null)[]): LegendItem[] =>
    vals.some((v) => v !== null && v < 0)
      ? [
          { label: pl ? "wzrost" : "increase", color: COL.positive, shape: "square" },
          { label: pl ? "spadek" : "decrease", color: COL.negative, shape: "square" },
        ]
      : [{ label: p.series[0]?.label ?? "", color: COL.positive, shape: "square" }];
  const variance = (): LegendItem[] =>
    p.polarity
      ? [
          { label: pl ? "odchylenie korzystne" : "favourable variance", color: COL.good, shape: "square" },
          { label: pl ? "odchylenie niekorzystne" : "unfavourable variance", color: COL.bad, shape: "square" },
        ]
      : [
          { label: pl ? "wzrost wobec PY" : "up on PY", color: COL.positive, shape: "square" },
          { label: pl ? "spadek wobec PY" : "down on PY", color: COL.negative, shape: "square" },
        ];
  const scen = (id: string) => p.series.some((s) => s.id.toUpperCase() === id);
  // line options: the confidence interval band and the dashed forecast
  const lineExtras = () => {
    if (intervalOf(p)) extras.push({ label: p.opts?.intervalLabel ?? words(p.lang).interval, color: COL.band, shape: "band" });
    const xs = xKeys(p);
    if (forecastStart(xs, p.opts?.forecastFrom) < xs.length)
      extras.push({ label: words(p.lang).forecastLine, color: COL.reference, shape: "line" });
  };
  const benchmark = (shape: LegendItem["shape"]): LegendItem[] => {
    const b = p.opts?.benchmark;
    if (!b || b === p.highlight || !p.series[0]?.points.some((q) => q.x === b)) return [];
    return [{ label: catLabel(p, b), color: COL.context, shape }];
  };
  switch (p.type) {
    case "ibcs-columns":
    case "ibcs-bars":
      return [
        { label: pl ? "AC — wykonanie" : "AC — actual", color: COL.ac, shape: "square" },
        { label: pl ? "PY — rok poprzedni" : "PY — previous year", color: COL.py, shape: "square" },
        ...(scen("FC")
          ? [{ label: pl ? "FC — prognoza (kreskowane)" : "FC — forecast (hatched)", color: COL.ac, shape: "band" as const }]
          : []),
        ...(scen("PL") ? [{ label: pl ? "PL — plan (obrys)" : "PL — plan (outline)", color: COL.ink, shape: "tick" as const }] : []),
        ...variance(),
      ];
    case "variance-columns":
    case "variance-bars":
      return [
        { label: pl ? "AC — wykonanie" : "AC — actual", color: COL.ac, shape: "square" },
        { label: pl ? "PY — poziom roku poprzedniego" : "PY — previous-year level", color: COL.py, shape: "tick" },
        ...variance(),
      ];
    case "bridge":
      return [
        { label: p.reference?.label ?? "PY", color: COL.py, shape: "square" },
        ...variance().map((v) => ({ ...v, label: v.label.replace(pl ? "wobec PY" : "on PY", "").trim() })),
        { label: p.totalLabel ?? "AC", color: COL.ac, shape: "square" },
      ];
    case "area": {
      const rg = areaRange(p);
      const lines = (rg ? p.series.filter((s) => s !== rg.lo && s !== rg.hi) : p.series).slice(0, 3);
      if (p.opts?.surplus)
        return [
          ...lines.map((s, i) => ({ label: s.label, color: i === 0 ? COL.ink : seriesColor(s.role, i), shape: "line" as const })),
          { label: pl ? "nadwyżka" : "surplus", color: COL.positive, shape: "square" },
          { label: pl ? "deficyt" : "deficit", color: COL.negative, shape: "square" },
          ...(p.reference ? [{ label: p.reference.label, color: COL.reference, shape: "line" as const }] : []),
        ];
      return [
        ...lines.map((s, i) => ({ label: s.label, color: seriesColor(s.role, i), shape: "line" as const })),
        ...(rg ? [{ label: `${pl ? "zakres" : "range"}: ${rg.lo.label} – ${rg.hi.label}`, color: COL.band, shape: "band" as const }] : []),
      ];
    }
    case "stacked-area":
    case "stacked-columns":
      return p.series.slice(0, 6).map((s, i) => ({ label: s.label, color: seriesColor(s.role, i), shape: "square" }));
    case "combo":
      withRef();
      return [
        { label: p.series[0]?.label ?? "", color: p.opts?.contextBars ? COL.context : COL.series(1), shape: "square" },
        { label: p.series[1]?.label ?? "", color: p.opts?.lineColour === "series" ? COL.series(2) : COL.ink, shape: "line" },
        ...extras,
      ];
    case "bump":
    case "ranking-table":
      return [];
    case "lollipop": {
      withRef();
      const hl = p.categories?.find((k) => k.key === p.highlight)?.label ?? p.highlight;
      return [...(hl ? [{ label: hl, color: COL.series(1), shape: "dot" as const }] : []), ...benchmark("dot"), ...extras];
    }
    case "dot-plot": {
      const drawn = drawnSeries(p).slice(0, 3);
      const cols = groupColors(drawn);
      return [
        ...drawn.map((s, i) => ({ label: s.label, color: cols[i]!, shape: "dot" as const })),
        ...(intervalOf(p) ? [{ label: words(p.lang).interval, color: COL.reference, shape: "line" as const }] : []),
      ];
    }
    case "boxplot": {
      const hl = p.highlight ? (p.categories?.find((k) => k.key === p.highlight)?.label ?? p.highlight) : null;
      return [
        { label: pl ? "połowa jednostek (kwartyle)" : "middle half (quartiles)", color: COL.band, shape: "band" },
        { label: pl ? "mediana" : "median", color: COL.ink, shape: "line" },
        ...(hl ? [{ label: hl, color: COL.series(1), shape: "dot" as const }] : []),
      ];
    }
    case "treemap": {
      const groups = treemapGroups(p);
      if (groups)
        return groups.map((g, i) => ({ label: groupLabel(p, g.group), color: i < 5 ? COL.series(i + 1) : COL.context, shape: "square" }));
      const s = p.series[0];
      const nums = (s?.points ?? []).map((q) => q.y).filter((v): v is number => v !== null && v > 0);
      const breaks = breaksFor(p, nums, 4);
      const ramp = rampColors(4);
      return classLabels(breaks, p.unit, p.lang).map((label, i) => ({ label, color: ramp[i]!, shape: "square" }));
    }
    case "line-band":
      withBand();
      withRef();
      lineExtras();
      return [
        ...drawnSeries(p)
          .slice(0, 5)
          .map((s, i) => ({ label: s.label, color: seriesColor(s.role, i), shape: "line" as const })),
        ...extras,
      ];
    case "line-highlight": {
      const series = drawnSeries(p);
      const h = heroIndex(c, series);
      // Categorical series (role "series") are drawn in their own palette colour: one legend entry each.
      if (series.some((s, i) => i !== h && s.role === "series")) {
        withBand();
        withRef();
        lineExtras();
        return [
          ...series.map((s, i) => ({
            label: s.label,
            color: i === h ? COL.series(1) : s.role === "series" ? seriesColor(undefined, i) : COL.context,
            shape: "line" as const,
          })),
          ...extras,
        ];
      }
      const hero = series[h];
      const rest = series.filter((_, i) => i !== h);
      withBand();
      withRef();
      lineExtras();
      return [
        ...(hero ? [{ label: hero.label, color: COL.series(1), shape: "line" as const }] : []),
        ...(rest.length ? [{ label: rest.map((s) => s.label).join(", "), color: COL.context, shape: "line" as const }] : []),
        ...extras,
      ];
    }
    case "columns": {
      const s = p.series[0];
      withRef();
      const xs = xKeys(p, s ? [s] : []);
      if (forecastStart(xs, p.opts?.forecastFrom) < xs.length)
        extras.push({ label: words(p.lang).forecastHatch, color: COL.positive, shape: "band" });
      return [...growth(xs.map((x) => valueAt(s, x))), ...extras];
    }
    case "diverging-bars": {
      const s = p.series[0];
      return growth(xKeys(p, s ? [s] : []).map((x) => valueAt(s, x)));
    }
    case "small-multiples":
    case "segmented-bar":
    case "sparkline-table":
      return [];
    case "pyramid": {
      const { L, R, over } = pyramidParts(p);
      return [
        ...[L, R].flatMap((s, i) => (s ? [{ label: s.label, color: seriesColor(s.role, i), shape: "square" as const }] : [])),
        ...(over.length ? [{ label: over.map((s) => s.label).join(", "), color: COL.ink, shape: "line" as const }] : []),
      ];
    }
    case "area-share":
    case "stacked-bars":
      return p.series.slice(0, 5).map((s, i) => ({ label: s.label, color: seriesColor(s.role, i), shape: "square" }));
    case "ranked-bars": {
      withRef();
      const hl = p.categories?.find((k) => k.key === p.highlight)?.label ?? p.highlight;
      return [...(hl ? [{ label: hl, color: COL.series(1), shape: "square" as const }] : []), ...benchmark("square"), ...extras];
    }
    case "grouped-bars": {
      const cols = groupColors(p.series.slice(0, 3));
      return p.series.slice(0, 3).map((s, i) => ({ label: s.label, color: cols[i]!, shape: "square" }));
    }
    case "dumbbell":
      return p.series.slice(0, 2).map((s, i) => ({ label: s.label, color: i === 0 ? COL.context : COL.series(1), shape: "dot" }));
    case "slope": {
      const hl = p.highlight ? catLabel(p, p.highlight) : null;
      return hl
        ? [
            { label: hl, color: COL.series(1), shape: "line" },
            { label: pl ? "pozostałe" : "others", color: COL.context, shape: "line" },
          ]
        : [];
    }
    case "bullet": {
      withBand();
      const target = bulletTarget(p);
      return [
        ...extras,
        { label: p.series[0]?.label ?? (pl ? "wartość" : "value"), color: COL.series(1), shape: "square" },
        ...(target ? [{ label: target.label, color: COL.ink, shape: "tick" as const }] : []),
      ];
    }
    case "contributions": {
      const { parts, total } = contributions(p);
      return [
        ...parts.map((pt) => ({ label: pt.label, color: pt.color, shape: "square" as const })),
        { label: total.label, color: COL.ink, shape: "dot" },
      ];
    }
    case "waterfall":
      return [
        { label: pl ? "wkład dodatni" : "positive contribution", color: COL.positive, shape: "square" },
        { label: pl ? "wkład ujemny" : "negative contribution", color: COL.negative, shape: "square" },
        { label: p.totalLabel ?? (pl ? "suma" : "total"), color: COL.reference, shape: "square" },
      ];
    case "histogram":
      return [
        ...(p.opts?.cumulative
          ? [
              { label: pl ? "udział jednostek" : "share of units", color: COL.series(1), shape: "square" as const },
              { label: pl ? "narastająco" : "cumulative", color: COL.ink, shape: "line" as const },
            ]
          : []),
        ...(p.reference ? [{ label: p.reference.label, color: COL.ink, shape: "line" as const }] : []),
      ];
    case "scorecard":
      return [
        { label: pl ? "spełnia próg" : "meets the yardstick", color: COL.good, shape: "dot" },
        { label: pl ? "nie spełnia" : "misses", color: COL.bad, shape: "dot" },
      ];
    case "pareto":
      return [
        { label: `${p.series[0]?.label ?? ""} (${pl ? "udział" : "share"})`, color: COL.series(1), shape: "square" },
        { label: pl ? "narastająco" : "cumulative", color: COL.ink, shape: "line" },
        { label: "80%", color: COL.reference, shape: "line" },
      ];
    case "scatter": {
      const o = p.opts ?? {};
      const { ss, pts } = scatterPoints(p);
      const fit = linFit(pts);
      const dec = (v: number) => fmtNum(v, p.lang, Math.abs(v) >= 10 ? 1 : Math.abs(v) >= 1 ? 2 : 3);
      const trend: LegendItem[] =
        fit && o.trend
          ? [
              {
                label: `${pl ? "linia trendu" : "trend line"}: y = ${dec(fit.slope)}x ${fit.icpt < 0 ? "−" : "+"} ${dec(Math.abs(fit.icpt))}, r² = ${fmtNum(fit.r2, p.lang, 2)}`,
                color: COL.reference,
                shape: "line",
              },
            ]
          : fit && o.trend !== false && !o.connect
            ? [{ label: pl ? "linia trendu" : "trend line", color: COL.referenceLight, shape: "line" }]
            : [];
      return [
        ss
          ? { label: pl ? `wielkość kropki = ${ss.label}` : `dot size = ${ss.label}`, color: COL.series(1), shape: "dot" }
          : { label: pl ? "jedna kropka = jedna jednostka" : "one dot = one unit", color: COL.series(1), shape: "dot" },
        ...(o.connect
          ? [
              {
                label: pl ? "kolejne okresy (ostatni większy)" : "periods in order (latest larger)",
                color: COL.series(1),
                shape: "line" as const,
              },
            ]
          : []),
        ...trend,
        ...(o.quadrants
          ? [{ label: pl ? "średnie x i y (ćwiartki)" : "means of x and y (quadrants)", color: COL.reference, shape: "line" as const }]
          : []),
      ];
    }
    case "choropleth":
    case "tile-map": {
      if (p.type === "tile-map" && p.opts?.mini && p.series.length > 1)
        return [
          { label: p.series[0]?.label ?? (pl ? "wartość" : "value"), color: COL.ink, shape: "square" },
          {
            label: pl ? `historia ${mapOf(p).name.pl_of} (wspólna skala)` : "history of the region (shared scale)",
            color: COL.series(1),
            shape: "line",
          },
        ];
      const mc = mapClasses(p, regionValues(p.series[0]));
      return mc.labels.map((label, i) => ({ label, color: mc.colors[i]!, shape: "square" }));
    }
    case "heatmap": {
      const g = heatGrid(p);
      const nums = g.rows.flatMap((_, r) => g.cols.map((__, k) => g.value(r, k))).filter((v): v is number => v !== null);
      const vr = valueRamp(p, nums, 5);
      return vr.labels.map((label, i) => ({ label, color: vr.colors[i]!, shape: "square" }));
    }
    case "pie":
      return pieParts(p).parts.map((pt) => ({ label: pt.label, color: pt.color, shape: "square" }));
    case "waffle": {
      const { parts, rest } = waffleParts(p);
      return [
        ...parts.map((pt) => ({ label: pt.label, color: pt.color, shape: "square" as const })),
        ...(rest > 0 ? [{ label: otherLabel(p.lang), color: COL.muted, shape: "square" as const }] : []),
      ];
    }
    case "strip": {
      const hl = p.highlight ? catLabel(p, p.highlight) : null;
      return [
        ...(hl ? [{ label: hl, color: COL.series(1), shape: "dot" as const }] : []),
        { label: pl ? "jedna kropka = jedna jednostka" : "one dot = one unit", color: COL.context, shape: "dot" },
        { label: pl ? "mediana" : "median", color: COL.ink, shape: "tick" },
      ];
    }
    case "fan": {
      const m = fanModel(p);
      withBand();
      withRef();
      if (m.bands.length)
        return [
          ...(m.line ? [{ label: m.line.label, color: COL.ink, shape: "line" as const }] : []),
          ...m.bands.map((b) => ({ label: b.label, color: b.fill, shape: "square" as const })),
          ...extras,
        ];
      return [
        ...(m.sharedHistory ? [{ label: pl ? "dane" : "actual", color: COL.ink, shape: "line" as const }] : []),
        ...m.scenarios.map((s, i) => ({ label: s.label, color: seriesColor(s.role, i), shape: "line" as const })),
        ...extras,
      ];
    }
    case "symbol-map": {
      const { size, rate } = symbolSeries(p);
      const ramp = !!p.opts?.ramp && !!rate;
      const items: LegendItem[] = [
        {
          label: pl ? `pole koła = ${size?.label ?? "wartość"}` : `circle area = ${size?.label ?? "value"}`,
          color: ramp ? COL.reference : COL.series(1),
          shape: "dot",
        },
      ];
      if (ramp && rate) {
        const nums = [...regionValues(rate).values()].filter((v): v is number => v !== null);
        const breaks = breaksFor(p, nums, 4);
        const colors = rampColors(4);
        classLabels(breaks, rate.unit ?? p.unit, p.lang).forEach((label, i) =>
          items.push({ label: `${rate.label}: ${label}`, color: colors[i]!, shape: "square" }),
        );
      }
      return items;
    }
    case "sankey": {
      const hl = p.highlight ? catLabel(p, p.highlight) : null;
      return [
        { label: p.series[0]?.label ?? "", color: COL.context, shape: "square" },
        ...(hl ? [{ label: hl, color: COL.series(1), shape: "square" as const }] : []),
      ];
    }
    case "kpi-card": {
      const t = kpiModel(p).target;
      return t ? [{ label: t.label, color: COL.ink, shape: "tick" }] : [];
    }
    case "sparkline":
      return [];
    case "table": {
      if (p.opts?.cells !== "heat") return [];
      const nums = tableRows(p)
        .filter((rw) => rw.kind === "row")
        .flatMap((rw) => rw.values.filter((v): v is number => v !== null));
      const breaks = breaksFor(p, nums, 4);
      const ramp = rampColors(4);
      return classLabels(breaks, p.unit, p.lang).map((label, i) => ({ label, color: ramp[i]!, shape: "square" }));
    }
    default:
      return p.series.map((s, i) => ({ label: s.label, color: seriesColor(s.role, i), shape: "line" }));
  }
}

/** Legend entries for the page's own legend box, for example `<div className="zc-legend">` (keys are decorative). */
export function Legend({ items }: { items: LegendItem[] }) {
  return (
    <>
      {items.map((it, i) => (
        <span key={i}>
          <i
            aria-hidden="true"
            className={it.shape === "square" ? undefined : it.shape === "line" ? "line" : `zc-key--${it.shape}`}
            style={it.shape === "band" ? undefined : { background: it.color }}
          />
          {it.label}
        </span>
      ))}
    </>
  );
}
