import { describe, expect, it } from "vitest";
import { drawBoxplot, boxStats } from "../src/draw/boxplot";
import { drawArea, drawCombo, drawStackedArea, surplusBase } from "../src/draw/area";
import { drawBump, drawDotPlot, drawLollipop, drawRankingTable, rankAt } from "../src/draw/rank";
import { drawChoropleth } from "../src/draw/choropleth";
import { drawStackedColumns } from "../src/draw/stack";
import { drawTreemap, squarify } from "../src/draw/treemap";
import { bandText, bulletTarget, drawBullet, drawDiverging, drawDumbbell, drawSlope, drawWaterfall } from "../src/draw/compare";
import { drawGroupedBars, drawRankedBars, groupColors } from "../src/draw/bars";
import { drawPie, drawWaffle } from "../src/draw/part";
import { drawStrip, drawFan } from "../src/draw/spread";
import { drawSymbolMap } from "../src/draw/symbol-map";
import { drawSankey } from "../src/draw/sankey";
import { drawKpiCard, drawSparkline, drawTable } from "../src/draw/cards";
import { drawScorecard, scoreRows, verdictWord } from "../src/draw/scorecard";
import { contributions, drawContributions, fmtPp } from "../src/draw/contributions";
import { drawAreaShare, drawSmallMultiples } from "../src/draw/panels";
import { drawColumns } from "../src/draw/columns";
import { drawLineBand, drawLineHighlight, heroIndex } from "../src/draw/line";
import { drawBridge, drawIbcsBars, drawIbcsColumns, drawVarianceBars, drawVarianceColumns } from "../src/draw/variance";
import { COL, Draw, type Ctx, type Scene } from "../src/scene";
import { CHART_SAMPLES } from "../src/samples";
import { type ChartType, type ChartProps } from "../src/types";

const ctx = (p: ChartProps, W = 640): Ctx => ({ p, W, H: 240, phone: W < 480, lang: p.lang, unit: p.unit, d: new Draw() });

const DRAWS: Partial<Record<ChartType, (c: Ctx) => Scene>> = {
  "ranked-bars": drawRankedBars,
  "grouped-bars": drawGroupedBars,
  dumbbell: drawDumbbell,
  slope: drawSlope,
  "diverging-bars": drawDiverging,
  bullet: drawBullet,
  waterfall: drawWaterfall,
  area: drawArea,
  "stacked-area": drawStackedArea,
  "stacked-columns": drawStackedColumns,
  combo: drawCombo,
  bump: drawBump,
  lollipop: drawLollipop,
  "dot-plot": drawDotPlot,
  "ranking-table": drawRankingTable,
  treemap: drawTreemap,
  boxplot: drawBoxplot,
  choropleth: drawChoropleth,
  "line-band": drawLineBand,
  "line-highlight": drawLineHighlight,
  columns: drawColumns,
  contributions: drawContributions,
  "small-multiples": drawSmallMultiples,
  "area-share": drawAreaShare,
  "ibcs-columns": drawIbcsColumns,
  "ibcs-bars": drawIbcsBars,
  "variance-columns": drawVarianceColumns,
  "variance-bars": drawVarianceBars,
  bridge: drawBridge,
  pie: drawPie,
  waffle: drawWaffle,
  strip: drawStrip,
  fan: drawFan,
  "symbol-map": drawSymbolMap,
  sankey: drawSankey,
  "kpi-card": drawKpiCard,
  sparkline: drawSparkline,
  table: drawTable,
  scorecard: drawScorecard,
};

describe("draw modules lay out their sample chart", () => {
  for (const [type, draw] of Object.entries(DRAWS)) {
    it(type, () => {
      const c = ctx(CHART_SAMPLES[type as ChartType]);
      const scene = draw(c);
      expect(scene.els.length).toBeGreaterThan(0);
      expect(scene.stops.length).toBeGreaterThan(0);
      expect(scene.height).toBeGreaterThan(0);
      for (const s of scene.stops) expect([s.x, s.y].every(Number.isFinite)).toBe(true);
    });
  }
});

describe("draw helpers", () => {
  const base = CHART_SAMPLES["ranked-bars"];

  it("bars: target, band text and group colours", () => {
    expect(bulletTarget({ ...base, lang: "pl", reference: undefined, opts: { target: 5 } })).toEqual({ value: 5, label: "cel" });
    expect(bulletTarget({ ...base, reference: undefined, opts: {} })).toBeUndefined();
    expect(bandText(ctx({ ...base, lang: "en", unit: { symbol: "%", isRate: true, decimals: 1 } }), [3, 1])).toMatch(/^1\.0–3\.0\s?%$/);
    const colors = groupColors(base, [
      { id: "a", label: "a", points: [] },
      { id: "b", label: "b", points: [] },
    ]);
    expect(colors).toEqual([COL.context, COL.series(1)]);
  });

  it("rank order, box statistics, treemap areas and the surplus level", () => {
    const s = (id: string, y: number) => ({ id, label: id, points: [{ x: "2025", y }] });
    expect([...rankAt([s("a", 1), s("b", 3)], "2025")]).toEqual([
      ["b", 1],
      ["a", 2],
    ]);
    expect(boxStats([1, 2])).toBeNull();
    expect(boxStats([1, 2, 3, 4, 100])!.med).toBe(3);
    expect(boxStats([1, 2, 3, 4, 100])!.out).toEqual([100]);
    const rects = squarify([3, 1], { x: 0, y: 0, w: 100, h: 40 });
    expect(rects.map((r) => Math.round(r.w * r.h))).toEqual([3000, 1000]);
    expect(surplusBase({ ...base, reference: undefined })).toBe(0);
  });

  it("scorecard: verdict words and one row per series", () => {
    expect(verdictWord("meets", "pl")).toBe("spełnia");
    expect(verdictWord("misses", "en")).toBe("misses");
    const p = CHART_SAMPLES.scorecard;
    expect(scoreRows(p)).toHaveLength(p.series.length);
  });

  it("time: percentage points, the hero series and folding of small components", () => {
    expect(fmtPp(null, { lang: "en", unit: base.unit })).toBe("–");
    expect(fmtPp(1.5, { lang: "en", unit: { symbol: "%", isRate: true, decimals: 1 } })).toBe("+1.5 pp");
    const series = [1, 2, 3, 4, 5, 6].map((n) => ({ id: `s${n}`, label: `s${n}`, points: [{ x: "2025", y: n }] }));
    expect(heroIndex(ctx({ ...base, highlight: "s2" }), series)).toBe(1);
    const parts = contributions({ ...base, series, total: undefined }).parts;
    expect(parts).toHaveLength(5);
    expect(parts[4]!.at("2025")).toBe(11);
  });
});
