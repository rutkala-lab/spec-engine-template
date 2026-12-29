// Maps are data: a product gives the regions it needs as `map`. The library draws them as tiles, outlines or circles
// and knows no country itself. Ready maps are in maps/.

import type { ChartProps, Series } from "./types";

export type Region = {
  /** Stable key, the x of the points ("PL-14"). */
  key: string;
  /** Two or three letters on the map. */
  abbr: string;
  name_pl: string;
  name_en: string;
  /** Place in the grid of tiles, from 0. */
  col: number;
  row: number;
  /** Outline as an SVG path inside `box`. */
  path: string;
  /** Where the label or circle stands, inside `box`. */
  center: [number, number];
};

export type RegionMap = {
  /** What one region is called: head of the first column of the table. `pl_of` is the Polish genitive ("województwa"). */
  name: { pl: string; pl_of: string; en: string };
  box: { width: number; height: number };
  regions: Region[];
};

/** The map of a chart. A map chart without one is a mistake of the program, so it stops loudly. */
export function mapOf(p: Pick<ChartProps, "map" | "type">): RegionMap {
  if (!p.map) throw new Error(`Chart "${p.type}" needs the field "map" (see charts/README.md, Maps)`);
  return p.map;
}

/** Regions in the order of their keys: the order in which outlines are drawn and read. */
export function byKey(map: RegionMap): Region[] {
  return [...map.regions].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** Region key of a point or series key: "PL-14" and "PL-14|gus|total" both give "PL-14". */
export function regionKey(x: string): string {
  return x.split("|")[0]!;
}

/** Values by region key as one series: `regionSeries(POLAND, { "PL-14": 3.6 }, "Unemployment")`. */
export function regionSeries(map: RegionMap, values: Record<string, number | null | undefined>, label: string, id = "value"): Series {
  return { id, label, points: map.regions.map((t) => ({ x: t.key, y: values[t.key] ?? null })) };
}

export function regionValues(series: Series | undefined): Map<string, number | null> {
  const m = new Map<string, number | null>();
  for (const p of series?.points ?? []) m.set(regionKey(p.x), p.y);
  return m;
}
