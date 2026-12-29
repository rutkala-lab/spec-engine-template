// Treemap, flat or in groups.

import { fitText, fmtNum, fmtVal } from "../format";
import { identityColors } from "../identity";
import { classOf } from "../scale";
import { COL, type Ctx, type Scene, type Stop, catLabel, rampColors, valueAt, xKeys, catFit } from "../scene";
import { breaksFor } from "./classes";

// ---------- treemap (squarified)

type Rect = { x: number; y: number; w: number; h: number };

/** Squarified treemap layout (Bruls, Huizing, van Wijk): values sorted high to low, rows of near-square tiles. */
export function squarify(values: number[], box: Rect): Rect[] {
  const total = values.reduce((a, b) => a + b, 0) || 1;
  const scale = (box.w * box.h) / total;
  const areas = values.map((v) => v * scale);
  const out: Rect[] = new Array(values.length);
  let { x, y, w, h } = box;
  let i = 0;
  const worst = (row: number[], side: number) => {
    const s = row.reduce((a, b) => a + b, 0);
    const mx = Math.max(...row);
    const mn = Math.min(...row);
    return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn));
  };
  while (i < areas.length) {
    const side = Math.min(w, h);
    const row = [areas[i]!];
    let j = i + 1;
    while (j < areas.length && worst([...row, areas[j]!], side) <= worst(row, side)) row.push(areas[j++]!);
    const s = row.reduce((a, b) => a + b, 0);
    if (w >= h) {
      const cw = s / h;
      let yy = y;
      row.forEach((a, k) => {
        out[i + k] = { x, y: yy, w: cw, h: a / cw };
        yy += a / cw;
      });
      x += cw;
      w -= cw;
    } else {
      const ch = s / w;
      let xx = x;
      row.forEach((a, k) => {
        out[i + k] = { x: xx, y, w: a / ch, h: ch };
        xx += a / ch;
      });
      y += ch;
      h -= ch;
    }
    i = j;
  }
  return out;
}

/** treemap `opts.hierarchy`: parts nested in their Category.group, groups and parts sorted high to low. */
export function treemapGroups(p: Ctx["p"]): { group: string; total: number; keys: string[] }[] | null {
  if (!p.opts?.hierarchy) return null;
  const s = p.series[0];
  const keys = xKeys(p, s ? [s] : []).filter((k) => (valueAt(s, k) ?? 0) > 0);
  const groupOf = (k: string) => p.categories?.find((q) => q.key === k)?.group;
  if (!keys.some((k) => groupOf(k))) return null;
  const by = new Map<string, string[]>();
  for (const k of keys) {
    const g = groupOf(k) ?? (p.lang === "pl" ? "Pozostałe" : "Other");
    by.set(g, [...(by.get(g) ?? []), k]);
  }
  return [...by.entries()]
    .map(([group, ks]) => ({
      group,
      keys: ks.sort((a, b) => (valueAt(s, b) ?? 0) - (valueAt(s, a) ?? 0)),
      total: ks.reduce((a, k) => a + (valueAt(s, k) ?? 0), 0),
    }))
    .sort((a, b) => b.total - a.total);
}

export function treemapGroupColors(p: Ctx["p"], groups: { group: string }[]): string[] {
  return identityColors(
    p,
    groups.map((g) => ({ id: g.group })),
  );
}

/** Label of a treemap group: its own category (key = group) or the group key. */
export function groupLabel(p: Ctx["p"], g: string): string {
  return p.categories?.find((q) => q.key === g)?.label ?? g;
}

function drawTreemapHierarchy(c: Ctx, groups: { group: string; total: number; keys: string[] }[]): Scene {
  const s = c.p.series[0];
  const height = c.p.height ?? (c.phone ? 320 : 360);
  const total = groups.reduce((a, g) => a + g.total, 0) || 1;
  const outer = squarify(
    groups.map((g) => g.total),
    { x: 0, y: 0, w: c.W, h: height },
  );
  const stops: Stop[] = [];
  const pl = c.lang === "pl";
  const colors = treemapGroupColors(c.p, groups);
  groups.forEach((g, gi) => {
    const o = outer[gi]!;
    const color = colors[gi]!;
    const head = o.h >= 60 && o.w >= 60 ? 18 : 0;
    const gShare = `${fmtNum((g.total / total) * 100, c.lang, 1)}%`;
    c.d.rect(o.x + 1, o.y + 1, o.w - 2, o.h - 2, COL.sunken, { rx: 3, stroke: COL.lineStrong, sw: 1 });
    if (head)
      c.d.text(o.x + 6, o.y + 14, fitText(`${groupLabel(c.p, g.group)} · ${gShare}`, 11, o.w - 12, 600), { tone: "ink", weight: 600 });
    const inner = squarify(
      g.keys.map((k) => valueAt(s, k)!),
      { x: o.x + 3, y: o.y + 3 + head, w: o.w - 6, h: o.h - 6 - head },
    );
    g.keys.forEach((k, i) => {
      const rc = inner[i]!;
      const v = valueAt(s, k)!;
      c.d.rect(rc.x + 1, rc.y + 1, rc.w - 2, rc.h - 2, color, { rx: 2 });
      const share = `${fmtNum((v / total) * 100, c.lang, 1)}%`;
      if (rc.w >= 64 && rc.h >= 38) {
        c.d.text(rc.x + 7, rc.y + 17, catFit(c.p, k, rc.w - 12, 11, 600), { tone: "ink", weight: 600 });
        c.d.text(rc.x + 7, rc.y + 31, fitText(`${fmtNum(v, c.lang, c.unit.decimals)} · ${share}`, 11, rc.w - 12), { tone: "ink" });
      } else if (rc.w >= 40 && rc.h >= 20) c.d.text(rc.x + 5, rc.y + 15, catFit(c.p, k, rc.w - 8), { tone: "ink" });
      stops.push({
        x: rc.x + rc.w / 2,
        y: rc.y + rc.h / 2,
        title: catLabel(c.p, k),
        at: { x: k },
        rows: [
          { label: s?.label ?? "", value: fmtVal(v, c.unit, c.lang), color },
          { label: pl ? "Udział" : "Share", value: share },
          { label: groupLabel(c.p, g.group), value: `${fmtVal(g.total, c.unit, c.lang)} · ${gShare}` },
        ],
        outline: [rc.x, rc.y, rc.w, rc.h],
      });
    });
  });
  return { height, els: c.d.els, stops, pick: "xy", nav: { kind: "spatial" } };
}

export function drawTreemap(c: Ctx): Scene {
  const groups = treemapGroups(c.p);
  if (groups) return drawTreemapHierarchy(c, groups);
  const s = c.p.series[0];
  const keys = xKeys(c.p, s ? [s] : [])
    .filter((k) => (valueAt(s, k) ?? 0) > 0)
    .sort((a, b) => (valueAt(s, b) ?? 0) - (valueAt(s, a) ?? 0));
  const vals = keys.map((k) => valueAt(s, k)!);
  const total = vals.reduce((a, b) => a + b, 0) || 1;
  const height = c.p.height ?? (c.phone ? 300 : 340);
  const rects = squarify(vals, { x: 0, y: 0, w: c.W, h: height });
  const breaks = breaksFor(c.p, vals, 4);
  const ramp = rampColors(4);
  const stops: Stop[] = [];
  keys.forEach((k, i) => {
    const rc = rects[i]!;
    const cls = classOf(vals[i]!, breaks);
    c.d.rect(rc.x + 1, rc.y + 1, rc.w - 2, rc.h - 2, ramp[cls]!, { rx: 2 });
    const tone = cls >= 2 ? "inverse" : "ink";
    const share = `${fmtNum((vals[i]! / total) * 100, c.lang, 1)}%`;
    if (rc.w >= 64 && rc.h >= 38) {
      c.d.text(rc.x + 8, rc.y + 18, catFit(c.p, k, rc.w - 14, 12, 600), { tone, weight: 600, size: 12 });
      c.d.text(rc.x + 8, rc.y + 33, fitText(`${fmtNum(vals[i], c.lang, c.unit.decimals)} · ${share}`, 11, rc.w - 14), { tone });
    } else if (rc.w >= 40 && rc.h >= 20) c.d.text(rc.x + 5, rc.y + 15, catFit(c.p, k, rc.w - 8), { tone });
    stops.push({
      x: rc.x + rc.w / 2,
      y: rc.y + rc.h / 2,
      title: catLabel(c.p, k),
      at: { x: k },
      rows: [
        { label: s?.label ?? "", value: fmtVal(vals[i], c.unit, c.lang), color: ramp[cls] },
        { label: c.lang === "pl" ? "Udział" : "Share", value: share },
      ],
      outline: [rc.x, rc.y, rc.w, rc.h],
    });
  });
  return { height, els: c.d.els, stops, pick: "xy", nav: { kind: "spatial" } };
}
