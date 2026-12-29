import { buildScene } from "../src/Chart";
import { toTable } from "../src/table";
import type { Region, RegionMap } from "../src/regions";
import type { ChartProps } from "../src/types";
import { describe, expect, it } from "vitest";
import { CHART_FAMILY, FAMILY_INFO } from "../src/families";
import { GROUP_INFO, LIBRARY, VARIANTS, VARIANT_BY_ID } from "../src/library";
import { POLAND } from "../src/maps/poland";
import { regionKey, regionSeries, regionValues } from "../src/regions";
import { CHART_SAMPLES } from "../src/samples";

describe("chart library tables", () => {
  it("every chart type has a family with a name, and every variant draws a known type", () => {
    expect(Object.keys(CHART_FAMILY).sort()).toEqual(Object.keys(CHART_SAMPLES).sort());
    for (const family of Object.values(CHART_FAMILY)) expect(FAMILY_INFO[family].pl && FAMILY_INFO[family].en).toBeTruthy();
    for (const v of VARIANTS) expect(CHART_FAMILY[v.chart]).toBeTruthy();
  });

  it("variant ids are unique and belong to their type", () => {
    expect(Object.keys(VARIANT_BY_ID)).toHaveLength(VARIANTS.length);
    for (const t of LIBRARY) {
      expect(GROUP_INFO[t.group]).toBeTruthy();
      for (const v of t.variants) expect(v.id.startsWith(`${t.id}.`)).toBe(true);
    }
  });
});

describe("maps", () => {
  it("the map of Poland has 16 regions on separate cells, each with an outline and a centre inside the box", () => {
    const { regions, box } = POLAND;
    expect(new Set(regions.map((t) => t.key)).size).toBe(16);
    expect(new Set(regions.map((t) => `${t.col},${t.row}`)).size).toBe(16);
    for (const { path, center } of regions) {
      expect(path).toMatch(/^M[\d MLZ.-]+$/);
      expect(center[0] > 0 && center[0] < box.width && center[1] > 0 && center[1] < box.height).toBe(true);
    }
  });

  it("reads values by the region part of a key and fills gaps with null", () => {
    expect(regionKey("PL-14|gus|total")).toBe("PL-14");
    const series = regionSeries(POLAND, { "PL-14": 3.6 }, "rate");
    expect(series.points).toHaveLength(16);
    expect(regionValues(series).get("PL-14")).toBe(3.6);
    expect(regionValues(series).get("PL-02")).toBeNull();
  });

  it("draws any other map, with its own grid and its own word for a region", () => {
    const square = (key: string, col: number, row: number): Region => ({
      key,
      abbr: key,
      name_pl: `Pole ${key}`,
      name_en: `Field ${key}`,
      col,
      row,
      center: [col * 10 + 5, row * 10 + 5],
      path: `M${col * 10} ${row * 10}h10v10h-10Z`,
    });
    const map: RegionMap = {
      name: { pl: "Pole", pl_of: "pola", en: "Field" },
      box: { width: 60, height: 20 },
      regions: ["A", "B", "C", "D", "E", "F", "G"].map((k, i) => square(k, i % 6, Math.floor(i / 6))),
    };
    for (const type of ["tile-map", "choropleth", "symbol-map"] as const) {
      const p: ChartProps = {
        type,
        map,
        lang: "en",
        ariaLabel: "Fields",
        unit: { symbol: "%", isRate: true, decimals: 1 },
        series: [regionSeries(map, { A: 1, B: 2, C: 3, G: 4 }, "Share")],
      };
      const scene = buildScene(p, 640);
      expect(scene.stops.length, type).toBeGreaterThanOrEqual(4);
      for (const s of scene.stops) expect(s.x >= 0 && s.x <= 640 && s.y >= 0 && s.y <= scene.height, `${type} ${s.title}`).toBe(true);
      const table = toTable(p);
      expect(table.columns[0]).toBe("Field");
      expect(table.rows).toHaveLength(7);
    }
  });

  it("stops with a clear message when a map chart has no map", () => {
    const { map: _none, ...rest } = CHART_SAMPLES.choropleth;
    expect(() => buildScene(rest, 640)).toThrow('Chart "choropleth" needs the field "map"');
    expect(() => toTable(rest)).toThrow('needs the field "map"');
  });
});
