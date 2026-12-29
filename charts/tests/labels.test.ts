import { type ReactElement, isValidElement } from "react";
import { describe, expect, it } from "vitest";
import { fitLabel, textWidth } from "../src/format";
import { type ChartData, buildScene, toTable } from "../src/index";
import { CHART_SAMPLES, EXTRA_VARIANT_SAMPLES, VARIANT_SAMPLES } from "../src/samples";
import { CHART_TYPES } from "../src/types";

type Box = { t: string; size: number; x0: number; x1: number; y0: number; y1: number };

/** Every text of a drawing with the space it takes. Widths are those of Inter, rounded up (see textWidth). */
function texts(els: ReactElement[]): Box[] {
  return els.flatMap((el) => {
    const p = el.props as Record<string, any>;
    if (el.type !== "text")
      return [p.children].flat(9).filter(isValidElement).length ? texts([p.children].flat(9).filter(isValidElement)) : [];
    const t = [p.children].flat().join("");
    const size = parseFloat(p.style.fontSize);
    const w = textWidth(t, size, p.style.fontWeight);
    const x0 = p.textAnchor === "end" ? p.x - w : p.textAnchor === "middle" ? p.x - w / 2 : p.x;
    return t.trim() ? [{ t, size, x0, x1: x0 + w, y0: p.y - size * 0.73, y1: p.y }] : [];
  });
}

function faults(els: ReactElement[], width: number, height: number): string[] {
  const all = texts(els);
  const out = all.flatMap((a) => [
    ...(a.size < 11 ? [`small: ${a.t}`] : []),
    ...(a.x0 < -1 || a.x1 > width + 1 || a.y0 < -1 || a.y1 > height + 1 ? [`cut: ${a.t}`] : []),
  ]);
  all.forEach((a, i) =>
    all.slice(i + 1).forEach((b) => {
      const x = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      const y = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      if (x > 1 && y > 0.5) out.push(`overlap: ${a.t} | ${b.t}`);
    }),
  );
  return out;
}

const samples = { ...CHART_SAMPLES, ...VARIANT_SAMPLES, ...EXTRA_VARIANT_SAMPLES };

describe("labels in the drawings", () => {
  for (const width of [360, 768, 1440])
    it(`none is cut, covers another or is smaller than 11 px at ${width} px`, () => {
      expect(new Set(Object.values(samples).map((s) => s.type)).size).toBe(CHART_TYPES.length);
      const found: string[] = [];
      for (const [name, s] of Object.entries(samples))
        for (const lang of ["pl", "en"] as const) {
          const scene = buildScene({ ...s, lang }, width);
          found.push(...faults(scene.els, width, scene.height).map((f) => `${name} ${lang} ${f}`));
        }
      expect(found).toEqual([]);
    });

  it("the check itself finds a cut, a small and a covered label", () => {
    const scene = buildScene({ ...CHART_SAMPLES["ranked-bars"] }, 360);
    const text = scene.els.find((e) => e.type === "text")!;
    expect(faults([text, text], 360, scene.height).some((f) => f.startsWith("overlap"))).toBe(true);
    expect(faults(scene.els, 100, scene.height).some((f) => f.startsWith("cut"))).toBe(true);
  });

  it("a long name becomes its short name in the drawing and stays whole in the table", () => {
    const s = CHART_SAMPLES.lollipop;
    const drawn = texts(buildScene({ ...s, lang: "pl" }, 300).els).map((b) => b.t);
    expect(drawn).toContain("Warm.-maz.");
    expect(
      toTable({ ...s, lang: "pl" })
        .rows.flat()
        .join(),
    ).toContain("Warmińsko-mazurskie");
  });

  it("one rule: whole, short, cut, nothing", () => {
    const n = { label: "Warmińsko-mazurskie", short: "Warm.-maz." };
    expect(fitLabel(n, 11, 200)).toBe("Warmińsko-mazurskie");
    expect(fitLabel(n, 11, 70)).toBe("Warm.-maz.");
    expect(fitLabel(n, 11, 45)).toMatch(/^Warm.*…$/);
    expect(fitLabel(n, 11, 20)).toBe("");
    expect(fitLabel({ label: "Śląskie" }, 11, 30)).toMatch(/…$/);
  });
});

describe("labels where a page asks for more than fits", () => {
  const one = (type: ChartData["type"], more: Partial<ChartData>): ChartData => ({
    type,
    series: [],
    unit: { symbol: "%", isRate: true, decimals: 1 },
    lang: "en",
    ariaLabel: "Test",
    ...more,
  });
  const none = (p: ChartData, width: number) => {
    const scene = buildScene(p, width);
    expect(faults(scene.els, width, scene.height)).toEqual([]);
    return texts(scene.els).map((b) => b.t);
  };

  it("a reference line at the top has its label under it", () => {
    const points = ["2024", "2025"].map((x, i) => ({ x, y: 60 + i }));
    const p = one("line-band", { series: [{ id: "a", label: "a", points }], reference: { value: 100, label: "above 100 = loss" } });
    for (const width of [294, 640]) expect(none(p, width)).toContain("above 100 = loss");
  });

  it("an annotation at the end of a line does not cover its last value", () => {
    const points = ["2023", "2024", "2025"].map((x, i) => ({ x, y: i * 5 }));
    none(one("line-band", { series: [{ id: "a", label: "a", points }], annotate: { x: "2025", label: "2025: 10.0" } }), 294);
  });

  it("many columns, short names of parts and narrow tables", () => {
    const month = (i: number) => `2026-${String(i + 1).padStart(2, "0")}`;
    const run = (id: string, y: number) => ({ id, label: id, points: Array.from({ length: 8 }, (_, i) => ({ x: month(i), y: y + i })) });
    none(one("variance-columns", { series: [run("AC", 100), run("PY", 103)] }), 300);
    const parts = ["other household loans", "loans to enterprises"].map((l, i) => run(l, 50 + i));
    expect(none(one("area-share", { series: parts }), 294).filter((t) => / \d+%$/.test(t)).length).toBe(2);
    const long = { ...run("Average gross monthly wage", 9000), unit: { symbol: "zł per month", isRate: false, decimals: 2 } };
    expect(none(one("sparkline-table", { series: [long] }), 294)).not.toContain("Change");
    expect(none(one("sparkline-table", { series: [long] }), 640)).toContain("Change");
  });
});
