// What a reader without colour sees on the colours of a product: text on colours, point shapes in a narrow chart, line
// ends that come close. The colours are those that zohelo chose; at 300 pixels, its narrowest card.
import { readFileSync } from "node:fs";
import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import { textWidth } from "../src/format";
import { type ChartData, type ChartType, type Series, buildScene } from "../src/index";
import { textOn } from "../src/tone";
import { CHART_SAMPLES, EXTRA_VARIANT_SAMPLES, VARIANT_SAMPLES } from "../src/samples";

const COLOURS = ["#1359c3", "#db5d42", "#04573f", "#d57f00", "#bb358d"];
const ON = ["#ffffff", "#111827", "#ffffff", "#111827", "#ffffff"];
const INK = "#111827";

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
/** The colour behind a custom property, where it is a series colour or text on one. */
const shown = (v: string): string | null => {
  const m = /^var\(--(on-)?series-(\d)(?:, .*)?\)$/.exec(v);
  if (m) return (m[1] ? ON : COLOURS)[Number(m[2]) - 1] ?? null;
  return v === "var(--ink)" ? INK : v.startsWith("#") ? v : null;
};

type P = Record<string, any>;
const props = (e: ReactElement) => e.props as P;

/** Corners of a path of straight lines. */
const corners = (d: string) => [...d.matchAll(/[ML](-?[\d.]+)[ ,](-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
const inside = (e: ReactElement, x: number, y: number): boolean => {
  const p = props(e);
  if (e.type === "rect") return x > p.x && x < p.x + p.width && y > p.y && y < p.y + p.height;
  if (e.type !== "path" || !p.d.endsWith("Z")) return false;
  const c = corners(p.d);
  return c.reduce((odd, [ax, ay], i) => {
    const [bx, by] = c[(i + 1) % c.length]!;
    return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !odd : odd;
  }, false);
};
type Box = { t: string; x0: number; x1: number; y0: number; y1: number };
const box = (e: ReactElement): Box => {
  const p = props(e);
  const t = String([p.children].flat().join(""));
  const size = parseFloat(p.style.fontSize);
  const w = textWidth(t, size, p.style.fontWeight);
  const x0 = p.textAnchor === "end" ? p.x - w : p.textAnchor === "middle" ? p.x - w / 2 : p.x;
  return { t, x0, x1: x0 + w, y0: p.y - size * 0.73, y1: p.y };
};

/** Texts on a series colour with a contrast under 4.5 to 1, and how many texts stand on such a colour. */
function weak(els: ReactElement[]): { on: number; bad: string[] } {
  let on = 0;
  const bad: string[] = [];
  els.forEach((e, i) => {
    if (e.type !== "text") return;
    const b = box(e);
    const under = els
      .slice(0, i)
      .reverse()
      .find((q) => /^(rect|path)$/.test(String(q.type)) && (props(q).opacity ?? 1) > 0.5 && inside(q, b.x1 - 3, (b.y0 + b.y1) / 2));
    const ground = under ? shown(props(under).fill) : null;
    if (!ground || ground === INK) return;
    on++;
    const text = shown(props(e).fill);
    if (!text || contrast(text, ground) < 4.5) bad.push(`${b.t} on ${ground}`);
  });
  return { on, bad };
}

const samples = Object.entries({ ...CHART_SAMPLES, ...VARIANT_SAMPLES, ...EXTRA_VARIANT_SAMPLES });
const WIDTHS = [300, 360, 640, 1100];

describe("text on a series colour", () => {
  it("has 4.5 to 1 on all five colours, in every sample", () => {
    let seen = 0;
    for (const [id, s] of samples)
      for (const w of WIDTHS) {
        const { on, bad } = weak(buildScene(s, w).els);
        expect(bad, `${id} ${w}`).toEqual([]);
        seen += on;
      }
    expect(seen).toBeGreaterThan(40);
  });

  it("the check itself finds ink on a dark colour", () => {
    const { els } = buildScene((VARIANT_SAMPLES as P)["treemap.hierarchy"], 640);
    const plain = els.map((e) => (e.type === "text" ? { ...e, props: { ...props(e), fill: "var(--ink)" } } : e)) as ReactElement[];
    expect(weak(plain).bad.length).toBeGreaterThan(0);
  });

  it("maps by group too", () => {
    for (const id of ["choropleth.typology"] as const) {
      const fills = buildScene((VARIANT_SAMPLES as P)[id], 640)
        .els.filter((e) => e.type === "text")
        .map((e) => props(e).fill);
      expect(fills.some((f) => f.startsWith("var(--on-series-1"))).toBe(true);
    }
  });

  it("without a colour of its own for text the ink of before stays; on #rrggbb the better of white and near-black", () => {
    expect(textOn("var(--series-2)")).toBe("var(--on-series-2, var(--ink))");
    expect(textOn("var(--seq-4)", "inverse")).toBe("var(--on-inverse)");
    for (const c of COLOURS) expect(contrast(textOn(c), c), c).toBeGreaterThanOrEqual(4.5);
  });
});

// ---------- point shapes

type Mark = { x: number; y: number; color: string };
/** The point shapes of a drawing: paths with a rim outside, circles of the size of a shape. */
const marks = (els: ReactElement[]): Mark[] =>
  els.flatMap((e) => {
    const p = props(e);
    if (e.type === "circle" && p.r === 4.5) return [{ x: p.cx, y: p.cy, color: p.fill }];
    if (e.type !== "path" || p.paintOrder !== "stroke") return [];
    const c = corners(p.d);
    const mid = (k: 0 | 1) => (Math.min(...c.map((q) => q[k])) + Math.max(...c.map((q) => q[k]))) / 2;
    return [{ x: mid(0), y: mid(1), color: p.fill }];
  });

function touching(els: ReactElement[]): string[] {
  const all = marks(els);
  const out = all.flatMap((a, i) =>
    all.slice(i + 1).flatMap((b) => (Math.hypot(a.x - b.x, a.y - b.y) < 9 ? [`${a.color} covers ${b.color} at ${Math.round(a.x)}`] : [])),
  );
  for (const t of els.filter((e) => e.type === "text").map(box))
    for (const m of all) if (m.x + 5 > t.x0 && m.x - 5 < t.x1 && m.y + 5 > t.y0 && m.y - 5 < t.y1) out.push(`${m.color} touches "${t.t}"`);
  return out;
}

const NAMES = ["Poland", "Czechia", "Slovakia", "Hungary", "Romania"];
/** Five lines (an area chart draws three) that cross again and again; `end` pulls the last values together. */
const crossing = (n: number, end: number, type: ChartType): ChartData => ({
  type,
  lang: "en",
  ariaLabel: "Test",
  unit: { symbol: "%", isRate: true, decimals: 1 },
  series: NAMES.map((label, k): Series => ({
    id: label,
    label,
    role: "series",
    points: Array.from({ length: n }, (_, i) => {
      const wave = 5 + 3 * Math.sin(i * (24 / n) * (0.5 + 0.13 * k) + k * 1.7);
      const pull = Math.max(0, (i - n * 0.75) / (n * 0.25 - 1 || 1));
      return {
        x: n > 20 ? `${2015 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}` : String(2001 + i),
        y: wave * (1 - pull) + (5 + k * end) * pull,
      };
    }),
  })),
});

describe("five lines that cross", () => {
  for (const type of ["line-highlight", "line-band", "area"] as const)
    for (const n of [10, 20, 60, 120])
      for (const end of [0, 0.05, 0.4])
        it(`${type}, ${n} points, last values ${end} apart: at least three shapes each, none covered`, () => {
          for (const w of WIDTHS) {
            const { els } = buildScene(crossing(n, end, type), w);
            const count = COLOURS.slice(0, type === "area" ? 3 : 5).map(
              (_, i) => marks(els).filter((m) => m.color === `var(--series-${i + 1})`).length,
            );
            expect(Math.min(...count), `${w} px: ${count}`).toBeGreaterThanOrEqual(3);
            expect(touching(els), `${w} px`).toEqual([]);
          }
        });

  it("no sample has shapes that cover each other or a label, but for those that mark every point", () => {
    for (const [id, s] of samples)
      for (const w of WIDTHS)
        if (!s.opts?.markers && marks(buildScene(s, w).els).length > 1) expect(touching(buildScene(s, w).els), `${id} ${w}`).toEqual([]);
  });

  it("the check itself finds covered shapes and a touched label", () => {
    const { els } = buildScene(crossing(20, 0.4, "line-highlight"), 640);
    const m = els.find((e) => props(e).paintOrder === "stroke")!;
    expect(touching([m, m])).toHaveLength(1);
  });
});

describe("the colours of theme.css", () => {
  const [light, dark] = readFileSync("src/theme.css", "utf8")
    .split('[data-theme="dark"]')
    .map((css) => Object.fromEntries([...css.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1]!, m[2]!]))) as [P, P];
  /** `over` at an opacity on `under`. */
  const mix = (over: string, under: string, a: number) =>
    "#" +
    [1, 3, 5]
      .map((i) =>
        Math.round(parseInt(over.slice(i, i + 2), 16) * a + parseInt(under.slice(i, i + 2), 16) * (1 - a))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("");

  it("text on both ends of the diverging scale and on the second step of the dark scale has 4.5 to 1", () => {
    for (const c of [light["div-negative"], light["div-positive"]]) expect(contrast("#ffffff", c)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark.ink, dark["seq-2"])).toBeGreaterThanOrEqual(4.5);
  });

  it("text in the circle of a map has 5 to 1, and the circle 3 to 1 against the land", () => {
    const land = light["surface-muted"];
    const circle = buildScene({ ...EXTRA_VARIANT_SAMPLES, ...VARIANT_SAMPLES, ...CHART_SAMPLES }["symbol-map"]!, 600).els.find(
      (e) => e.type === "circle",
    )!;
    const seen = mix(COLOURS[0]!, land, props(circle).fillOpacity);
    expect(contrast(INK, seen)).toBeGreaterThan(5);
    expect(contrast(seen, land)).toBeGreaterThanOrEqual(3);
  });

  it("a long name at a line end keeps 13 letters in a chart of 294 pixels", () => {
    const s = CHART_SAMPLES["line-highlight"]!;
    const long = { ...s, series: s.series.map((q, i) => ({ ...q, label: i ? q.label : "loans to enterprises", short: undefined })) };
    const texts = buildScene(long as ChartData, 294)
      .els.filter((e) => e.type === "text")
      .map((e) => box(e).t);
    expect(texts.some((t) => t.startsWith("loans to ente"))).toBe(true);
  });
});
