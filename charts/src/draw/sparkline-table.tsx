// Several indicators as rows: name, small line, value, change.

import { fmtChangeArrow, fmtVal, periodLabel, textWidth, fitLabel } from "../format";
import { extent } from "../scale";
import { COL, type Ctx, type Scene, type Stop, linePath } from "../scene";
import type { Series, Unit } from "../types";

// ---------- sparkline table

export function sparkRow(s: Series, unit: Unit, lang: "pl" | "en") {
  const pts = s.points.filter((p) => p.y !== null);
  const last = pts[pts.length - 1];
  const prev = pts[pts.length - 2];
  const u = s.unit ?? unit;
  return {
    last,
    prev,
    value: fmtVal(last?.y, u, lang),
    change: last && prev ? fmtChangeArrow(last.y! - prev.y!, u, lang) : "–",
    unit: u,
  };
}

/** Least room for the names of the rows. */
const MIN_NAME = 80;

export function drawSparklineTable(c: Ctx): Scene {
  const { d } = c;
  const series = c.p.series;
  const pl = c.lang === "pl";
  const rows = series.map((s) => sparkRow(s, c.unit, c.lang));
  const valW = Math.max(textWidth(pl ? "Wartość" : "Value", 11, 500), ...rows.map((r) => textWidth(r.value, 12, 600)));
  const changeW = Math.max(textWidth(pl ? "Zmiana" : "Change", 11, 500), ...rows.map((r) => textWidth(r.change, 11)));
  const sparkW = c.phone ? 56 : Math.min(140, c.W * 0.22);
  // Too narrow for the names: the change goes first (the value before is at the pointer and in the table).
  const chgW = c.W - changeW - valW - sparkW - 46 < MIN_NAME ? 0 : changeW;
  const xChg = c.W - 2;
  const xVal = chgW ? xChg - chgW - 16 : xChg;
  const xSpark1 = xVal - valW - 16;
  const xSpark0 = xSpark1 - sparkW;
  const nameW = xSpark0 - 12;
  const pitch = 36;
  const top = 26;
  d.text(0, 16, pl ? "Wskaźnik" : "Indicator", { weight: 500 });
  d.text(xSpark0, 16, c.phone ? "Trend" : pl ? "Trend (skala wiersza)" : "Trend (own scale)", { weight: 500 });
  d.text(xVal, 16, pl ? "Wartość" : "Value", { anchor: "end", weight: 500 });
  if (chgW) d.text(xChg, 16, pl ? "Zmiana" : "Change", { anchor: "end", weight: 500 });
  const stops: Stop[] = [];
  series.forEach((s, i) => {
    const y = top + i * pitch;
    const row = rows[i]!;
    d.line(0, y, c.W, y, COL.line, 1);
    d.text(0, y + 22, fitLabel(s, 12, nameW), { tone: "ink", size: 12 });
    const ys = s.points.map((p) => p.y);
    const [lo, hi] = extent(ys);
    const n = Math.max(1, s.points.length - 1);
    const pts = s.points.map((p, k) =>
      p.y === null ? null : { x: xSpark0 + (k / n) * sparkW, y: y + 28 - ((p.y - lo) / (hi - lo || 1)) * 20 },
    );
    d.path(linePath(pts), COL.series(1), 1.5);
    const lastPt = [...pts].reverse().find(Boolean);
    if (lastPt) d.circle(lastPt.x, lastPt.y, 2.5, COL.series(1), false);
    d.text(xVal, y + 22, row.value, { anchor: "end", tone: "ink", weight: 600, size: 12 });
    if (chgW) d.text(xChg, y + 22, row.change, { anchor: "end", tone: "ink-2" });
    stops.push({
      x: xSpark1,
      y: y + 8,
      title: s.label,
      at: { series: s.id },
      rows: [
        ...(row.last ? [{ label: periodLabel(row.last.x, c.lang, "long"), value: row.value, color: COL.series(1) }] : []),
        ...(row.prev ? [{ label: periodLabel(row.prev.x, c.lang, "long"), value: fmtVal(row.prev.y, row.unit, c.lang) }] : []),
      ],
      band: [0, y, c.W, pitch],
    });
  });
  const end = top + series.length * pitch;
  d.line(0, end, c.W, end, COL.line, 1);
  return { height: end + 2, els: d.els, stops, pick: "y" };
}
