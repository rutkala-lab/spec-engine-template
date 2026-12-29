// Map with one equal tile for each region.

import { fitText, fmtNum, fmtVal, periodLabel } from "../format";
import { mapOf, regionValues } from "../regions";
import { extent } from "../scale";
import { COL, type Ctx, type Scene, type Stop, linePath, valueAt, xKeys } from "../scene";
import type { Series } from "../types";
import { mapClasses, miniSeries } from "./classes";

export function drawTileMap(c: Ctx): Scene {
  const { d } = c;
  const { regions } = mapOf(c.p);
  const cols = Math.max(...regions.map((t) => t.col)) + 1;
  const lines = Math.max(...regions.map((t) => t.row)) + 1;
  const s = c.p.series[0];
  const values = regionValues(s);
  const mc = mapClasses(c.p, values);
  const mini = !!c.p.opts?.mini && c.p.series.length > 1;
  const gap = 4;
  const tw = Math.max(44, Math.min(mini ? 96 : 76, (c.W - (cols - 1) * gap) / cols));
  const th = Math.max(mini ? 50 : 38, Math.round(tw * (mini ? 0.78 : 0.72)));
  const ox = (c.W - (cols * tw + (cols - 1) * gap)) / 2;
  const hl = c.p.highlight;
  const stops: Stop[] = [];
  // mini charts share one scale (the history of every region)
  const hist = mini ? regions.map((t) => miniSeries(c.p, t.key)).filter((h): h is Series => !!h) : [];
  const hxs = xKeys(c.p, hist);
  const [hlo, hhi] = extent(hist.flatMap((h) => h.points.map((q) => q.y)));
  for (const t of regions) {
    const x = ox + t.col * (tw + gap);
    const y = 2 + t.row * (th + gap);
    const v = values.get(t.key) ?? null;
    const k = mc.of(t.key, v);
    const h = miniSeries(c.p, t.key);
    const name = c.lang === "pl" ? t.name_pl : t.name_en;
    const rows: Stop["rows"] = [
      {
        label: s?.label ?? "",
        value: `${fmtVal(v, c.unit, c.lang)}${k >= 0 && !mini ? ` (${mc.labels[k]})` : ""}`,
        color: mini ? COL.series(1) : k >= 0 ? mc.colors[k] : undefined,
      },
    ];
    if (mini) {
      d.rect(x, y, tw, th, COL.sunken, { rx: 4, stroke: COL.line, sw: 1 });
      if (hl && t.key === hl) d.rect(x + 1, y + 1, tw - 2, th - 2, "none", { rx: 3, stroke: COL.ink, sw: 2 });
      d.text(x + 5, y + 14, t.abbr, { tone: "ink", weight: 600 });
      d.text(x + tw - 5, y + 14, fmtNum(v, c.lang, c.unit.decimals), { anchor: "end", tone: "ink-2" });
      if (h) {
        const sx0 = x + 6;
        const sx1 = x + tw - 6;
        const sy0 = y + 21;
        const sy1 = y + th - 6;
        const px = (i: number) => sx0 + (i / Math.max(1, hxs.length - 1)) * (sx1 - sx0);
        const py = (val: number) => sy1 - ((val - hlo) / (hhi - hlo || 1)) * (sy1 - sy0);
        const pts = hxs.map((hx, i) => {
          const val = valueAt(h, hx);
          return val === null ? null : { x: px(i), y: py(val) };
        });
        d.path(linePath(pts), COL.series(1), 1.5);
        const last = [...pts].reverse().find(Boolean);
        if (last) d.circle(last.x, last.y, 2, COL.series(1), false);
        const first = h.points.find((q) => q.y !== null);
        if (first) rows.push({ label: periodLabel(first.x, c.lang, "long"), value: fmtVal(first.y, c.unit, c.lang) });
      }
    } else {
      if (k < 0) d.rect(x, y, tw, th, COL.muted, { rx: 4, stroke: COL.lineStrong, sw: 1, dash: "3 2" });
      else d.rect(x, y, tw, th, mc.colors[k]!, { rx: 4 });
      if (hl && t.key === hl) d.rect(x + 1, y + 1, tw - 2, th - 2, "none", { rx: 3, stroke: COL.ink, sw: 2 });
      const on = mc.categorical ? mc.colors[k] : undefined;
      const tone = k >= 0 && mc.dark(k) ? "inverse" : "ink";
      d.text(x + tw / 2, y + th / 2 - 2, t.abbr, { anchor: "middle", tone, on, weight: 600 });
      const second = mc.categorical && k >= 0 ? fitText(mc.labels[k]!, 11, tw - 6) : fmtNum(v, c.lang, c.unit.decimals);
      d.text(x + tw / 2, y + th / 2 + 12, second, { anchor: "middle", tone, on });
    }
    stops.push({
      x: x + tw,
      y: y + th / 2,
      title: c.p.categories?.find((k2) => k2.key === t.key)?.label ?? name,
      at: { x: t.key },
      rows,
      outline: [x - 1, y - 1, tw + 2, th + 2],
    });
  }
  return { height: 2 + lines * (th + gap), els: d.els, stops, pick: "xy", nav: { kind: "spatial" } };
}
