// Map with the regions coloured by class.

import { fmtNum, fmtVal } from "../format";
import { byKey, mapOf, regionValues } from "../regions";
import { COL, type Ctx, type Scene, type Stop } from "../scene";
import { mapClasses } from "./classes";

// ---------- choropleth (outlines of the regions)

export function drawChoropleth(c: Ctx): Scene {
  const map = mapOf(c.p);
  const s = c.p.series[0];
  const values = regionValues(s);
  const mc = mapClasses(c.p, values);
  const maxH = c.p.height ?? (c.phone ? 340 : 420);
  const k = Math.min(c.W / map.box.width, maxH / map.box.height);
  const w = map.box.width * k;
  const h = map.box.height * k;
  const ox = (c.W - w) / 2;
  const hl = c.p.highlight;
  const regions = byKey(map);
  c.d.add((key) => (
    <g key={key} transform={`translate(${ox.toFixed(1)} 2) scale(${k.toFixed(4)})`}>
      {regions.map(({ key: g, path: d }) => {
        const ci = mc.of(g, values.get(g) ?? null);
        return (
          <path
            key={g}
            d={d}
            fill={ci < 0 ? COL.muted : mc.colors[ci]}
            stroke={g === hl ? COL.ink : COL.surface}
            strokeWidth={g === hl ? 2.5 : 1.5}
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
          />
        );
      })}
    </g>
  ));
  const stops: Stop[] = [];
  for (const t of regions) {
    const g = t.key;
    const [cx0, cy0] = t.center;
    const x = ox + cx0 * k;
    const y = 2 + cy0 * k;
    const v = values.get(g) ?? null;
    const ci = mc.of(g, v);
    const tone = ci >= 0 && mc.dark(ci) ? "inverse" : "ink";
    const big = w >= 340;
    c.d.text(x, y + (big ? -1 : 4), t.abbr, { anchor: "middle", tone, on: mc.categorical ? mc.colors[ci] : undefined, weight: 600 });
    if (big && !mc.categorical) c.d.text(x, y + 13, fmtNum(v, c.lang, c.unit.decimals), { anchor: "middle", tone });
    stops.push({
      x,
      y,
      title: c.p.categories?.find((q) => q.key === g)?.label ?? (c.lang === "pl" ? t.name_pl : t.name_en),
      at: { x: g },
      rows: [
        {
          label: s?.label ?? "",
          value: `${fmtVal(v, c.unit, c.lang)}${ci >= 0 ? ` (${mc.labels[ci]})` : ""}`,
          color: ci >= 0 ? mc.colors[ci] : undefined,
        },
      ],
      outline: [x - 18, y - 14, 36, 32],
    });
  }
  return { height: h + 6, els: c.d.els, stops, pick: "xy", nav: { kind: "spatial" } };
}
