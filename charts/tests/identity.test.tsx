import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { identities, lineMarks } from "../src/identity";
import { Chart, type ChartData, Legend, type Series, buildScene, legendItems, toTable } from "../src/index";
import { MARKS, markPath, placeMarks } from "../src/marks";

const YEARS = ["2021", "2022", "2023", "2024", "2025"];
const line = (id: string, at: number, more: Partial<Series> = {}): Series => ({
  id,
  label: id,
  role: "series",
  points: YEARS.map((x, i) => ({ x, y: at + i })),
  ...more,
});
const PCT = { symbol: "%", isRate: true, decimals: 1 };
const chart = (series: Series[], more: Partial<ChartData> = {}): ChartData => ({
  type: "line-highlight",
  series,
  unit: PCT,
  lang: "en",
  ariaLabel: "Test",
  ...more,
});
const svg = (p: ChartData, width = 640) => renderToStaticMarkup(h(Chart, { ...p, width }));
const legend = (p: ChartData) => legendItems(p).map((i) => [i.label, i.color, i.mark]);

describe("lines that do not need colour to be told apart", () => {
  const five = ["a", "b", "c", "d", "e"].map((id, i) => line(id, i * 10));

  it("five lines have five shapes, in the drawing, the legend and at the pointer", () => {
    const p = chart(five);
    const marks = legendItems(p).map((i) => i.mark);
    expect(marks).toEqual(MARKS);
    const last = buildScene(p, 640).stops.at(-1)!;
    expect(last.rows.map((r) => r.mark)).toEqual(MARKS);
    expect(last.dots!.map((d) => d.mark)).toEqual(MARKS);
    const drawn = svg(p);
    for (const [i, m] of MARKS.entries()) {
      const at = last.dots![i]!;
      if (m === "circle") expect(drawn).toContain(`cx="${Math.round(at.x * 10) / 10}"`);
      else expect(drawn).toContain(markPath(m, at.x, at.y, 3.75));
    }
    expect(renderToStaticMarkup(h(Legend, { items: legendItems(p) })).match(/zc-key"/g)).toHaveLength(5);
  });

  it.each(["line-band", "area", "fan", "bump"] as const)("%s: every coloured line has a shape of its own", (type) => {
    const p = chart(five.slice(0, 3), { type, opts: type === "fan" ? { forecastFrom: "2024" } : undefined });
    const rows = buildScene(p, 640)
      .stops.at(-1)!
      .rows.filter((r) => r.mark);
    expect(new Set(rows.map((r) => r.mark)).size).toBe(3);
  });

  it("one coloured line among grey ones needs no shape", () => {
    const p = chart([line("a", 1, { role: "hero" }), line("b", 2, { role: "context" }), line("c", 3, { role: "context" })]);
    expect(legendItems(p).some((i) => i.mark)).toBe(false);
    expect(buildScene(p, 640).stops.some((s) => s.rows.some((r) => r.mark))).toBe(false);
  });

  it("a dense line has a few marks, always one at the end, and neighbours take turns", () => {
    const pts = Array.from({ length: 200 }, (_, i) => ({ x: i * 3, y: 100 }));
    const [a, b] = placeMarks([pts, pts.map((p) => ({ ...p, y: p.y + 60 }))]) as [number[], number[]];
    expect(a[0]).toBe(199);
    expect(b[0]).toBe(199);
    expect(a.length).toBeLessThan(10);
    expect(a.slice(1).filter((i) => b.includes(i))).toEqual([]);
    expect(placeMarks([[null, { x: 5, y: 5 }, null]])).toEqual([[1]]);
    expect(placeMarks([[null]])).toEqual([[]]);
  });
});

describe("colours of the page", () => {
  const colours = { PL: "var(--series-1)", DE: "var(--series-2)", CZ: "var(--series-3)" };
  const [PL, DE, CZ, SK] = ["PL", "DE", "CZ", "SK"].map((id, i) => line(id, i * 5)) as [Series, Series, Series, Series];

  it("a country keeps colour and shape where another one is missing", () => {
    const all = legend(chart([PL, DE, CZ], { colours }));
    const two = legend(chart([PL, CZ], { colours }));
    expect(two).toEqual([all[0], all[2]]);
    expect(two[1]).toEqual(["CZ", "var(--series-3)", "triangle"]);
    expect(buildScene(chart([PL, CZ], { colours }), 640).stops[0]!.rows[1]!.color).toBe("var(--series-3)");
  });

  it("an id that is not named takes a colour that no named one has", () => {
    const got = identities({ colours }, [PL, CZ, SK, { id: "HU" }]);
    expect(got.map((g) => g.color)).toEqual(["var(--series-1)", "var(--series-3)", "var(--series-4)", "var(--series-5)"]);
    expect(new Set(got.map((g) => g.mark)).size).toBe(4);
    expect(lineMarks(got).every(Boolean)).toBe(true);
  });

  it("any CSS colour works, grey stays grey, and without the field nothing changes", () => {
    expect(identities({ colours: { x: "#123456" } }, [{ id: "x" }, { id: "y", role: "context" }])).toEqual([
      { color: "#123456", mark: "circle" },
      { color: "var(--series-context)" },
    ]);
    const p = chart([PL, DE, CZ]);
    expect(svg({ ...p, colours: undefined })).toBe(svg(p));
    expect(svg({ ...p, colours: {} })).toBe(svg(p));
  });

  it.each(["stacked-columns", "stacked-area", "area-share", "stacked-bars", "contributions", "grouped-bars", "dot-plot"] as const)(
    "%s: drawing and legend follow",
    (type) => {
      const p = chart([PL, CZ], { type, colours });
      expect(legendItems(p)[1]!.color).toBe("var(--series-3)");
      expect(svg(p)).toContain("var(--series-3)");
    },
  );

  it.each(["pie", "waffle", "segmented-bar"] as const)("%s: parts follow by their key", (type) => {
    const parts = { id: "s", label: "s", points: [{ x: "PL", y: 60 }, { x: "CZ", y: 40 }] }; // prettier-ignore
    expect(svg(chart([parts], { type, colours }))).toContain("var(--series-3)");
  });
});

describe("one scale, one unit", () => {
  const wage = line("wage", 7000, { label: "average wage", unit: { symbol: "zł", isRate: false, decimals: 0 } });
  const two = [line("a", 1, { unit: PCT }), line("b", 3, { unit: PCT })];

  it.each(["grouped-bars", "line-highlight", "columns", "ranked-bars"] as const)("%s names the series of another unit instead", (type) => {
    const p = chart([...two, wage], { type });
    const html = svg(p);
    expect(html).toContain("Not on this scale: average wage (zł)");
    expect(html.replace(/<p class="zc-note.*?<\/p>/, "")).toBe(svg(chart(two, { type })));
    expect(legendItems(p)).toEqual(legendItems(chart(two, { type })));
    expect(svg({ ...p, lang: "pl" })).toContain("Nie na tej skali: average wage (zł)");
  });

  it("the table has every series with its unit", () => {
    const t = toTable(chart([...two, wage], { type: "grouped-bars" }));
    expect(t.columns.slice(1)).toEqual(["a, %", "b, %", "average wage, zł"]);
    expect(t.rows[0]!.slice(1)).toEqual(["1.0", "3.0", "7,000"]);
  });

  it("a chart whose own unit no series has takes the unit of the first", () => {
    const p = chart([two[0]!, wage], { unit: { symbol: "", isRate: false, decimals: 0 } });
    expect(buildScene(p, 640).stops[0]!.rows.map((r) => r.value)).toEqual(["1.0%"]);
  });

  it.each(["scatter", "table", "sparkline-table"] as const)("%s has a scale for each series and stays as it is", (type) => {
    const p = chart(
      [
        { ...two[0]!, id: "x" },
        { ...wage, id: "y" },
      ],
      { type },
    );
    expect(svg(p)).not.toContain("zc-note");
    expect(svg(chart(two))).not.toContain("zc-note");
  });
});
