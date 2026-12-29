// Flows between two stages.

import { fitText, fmtNum, fmtVal, textWidth } from "../format";
import { COL, type Ctx, type Scene, type Stop, catLabel, r } from "../scene";
import type { ChartProps } from "../types";

// ---------- Sankey (two stages)

export type SankeyNode = { key: string; side: "from" | "to"; label: string; total: number; y: number; h: number };

export type SankeyLink = { from: string; to: string; value: number; y0: number; y1: number; h: number };

/** Flows of series[0]: x = "from>to", y = flow (positive only). */
export function sankeyFlows(p: ChartProps): { from: string; to: string; value: number }[] {
  const out: { from: string; to: string; value: number }[] = [];
  for (const pt of p.series[0]?.points ?? []) {
    const [from, to] = pt.x.split(">");
    if (!from || !to || pt.y === null || !(pt.y > 0)) continue;
    out.push({ from: from.trim(), to: to.trim(), value: pt.y });
  }
  return out;
}

/**
 * Two-column layout: origin nodes on the left, destination nodes on the right, each sized by its total; nodes keep
 * the categories order (else largest first) and links stack at each node in the order of the other side's nodes.
 */
export function sankeyLayout(p: ChartProps, top: number, bottom: number): { nodes: SankeyNode[]; links: SankeyLink[] } {
  const flows = sankeyFlows(p);
  const order = new Map((p.categories ?? []).map((k, i) => [k.key, i]));
  const side = (s: "from" | "to") => {
    const tot = new Map<string, number>();
    for (const f of flows) tot.set(f[s], (tot.get(f[s]) ?? 0) + f.value);
    return [...tot.entries()]
      .sort((a, b) => (order.size ? (order.get(a[0]) ?? 1e9) - (order.get(b[0]) ?? 1e9) : 0) || b[1] - a[1])
      .map(([key, total]) => ({ key, total }));
  };
  const L = side("from");
  const R = side("to");
  const sum = flows.reduce((a, b) => a + b.value, 0) || 1;
  const gap = 8;
  const n = Math.max(L.length, R.length);
  const k = Math.max(0, bottom - top - gap * (n - 1)) / sum;
  const nodes: SankeyNode[] = [];
  const stack = (list: { key: string; total: number }[], s: "from" | "to") => {
    const used = list.reduce((a, b) => a + b.total * k, 0) + gap * (list.length - 1);
    let y = top + (bottom - top - used) / 2;
    for (const it of list) {
      nodes.push({ key: it.key, side: s, label: catLabel(p, it.key), total: it.total, y, h: it.total * k });
      y += it.total * k + gap;
    }
  };
  stack(L, "from");
  stack(R, "to");
  const node = (key: string, s: "from" | "to") => nodes.find((q) => q.key === key && q.side === s)!;
  const li = new Map(L.map((x, i) => [x.key, i]));
  const ri = new Map(R.map((x, i) => [x.key, i]));
  const outY = new Map(L.map((x) => [x.key, node(x.key, "from").y]));
  const inY = new Map(R.map((x) => [x.key, node(x.key, "to").y]));
  const links: SankeyLink[] = [];
  const byFrom = flows.slice().sort((a, b) => li.get(a.from)! - li.get(b.from)! || ri.get(a.to)! - ri.get(b.to)!);
  const y0s = new Map<(typeof flows)[number], number>();
  for (const f of byFrom) {
    y0s.set(f, outY.get(f.from)!);
    outY.set(f.from, outY.get(f.from)! + f.value * k);
  }
  const byTo = flows.slice().sort((a, b) => ri.get(a.to)! - ri.get(b.to)! || li.get(a.from)! - li.get(b.from)!);
  for (const f of byTo) {
    links.push({ from: f.from, to: f.to, value: f.value, y0: y0s.get(f)!, y1: inY.get(f.to)!, h: f.value * k });
    inY.set(f.to, inY.get(f.to)! + f.value * k);
  }
  links.sort((a, b) => li.get(a.from)! - li.get(b.from)! || ri.get(a.to)! - ri.get(b.to)!);
  return { nodes, links };
}

export function drawSankey(c: Ctx): Scene {
  const { d } = c;
  const pl = c.lang === "pl";
  const s = c.p.series[0];
  const flows = sankeyFlows(c.p);
  const nodeCount = Math.max(new Set(flows.map((f) => f.from)).size, new Set(flows.map((f) => f.to)).size);
  const height = Math.max(c.H, nodeCount * 34 + 16);
  const top = 8;
  const bottom = height - 8;
  const { nodes, links } = sankeyLayout(c.p, top, bottom);
  const label = (n: SankeyNode) => (c.phone ? catLabel(c.p, n.key, true) : n.label);
  const val = (v: number) => fmtNum(v, c.lang, c.unit.decimals);
  const sideW = (sd: "from" | "to") =>
    Math.min(
      c.W * (c.phone ? 0.3 : 0.26),
      Math.max(30, ...nodes.filter((n) => n.side === sd).map((n) => Math.max(textWidth(label(n), 11, 600), textWidth(val(n.total), 11)))),
    );
  const nw = 10;
  const xl = sideW("from") + 10;
  const xr = c.W - sideW("to") - 10 - nw;
  const hl = c.p.highlight;
  const total = flows.reduce((a, b) => a + b.value, 0) || 1;
  const fromTotal = new Map(nodes.filter((n) => n.side === "from").map((n) => [n.key, n.total]));
  // links first (under the nodes)
  const xa = xl + nw;
  const xm = (xa + xr) / 2;
  for (const l of links) {
    const on = !!hl && (l.from === hl || l.to === hl);
    const dPath =
      `M${r(xa)} ${r(l.y0)}C${r(xm)} ${r(l.y0)} ${r(xm)} ${r(l.y1)} ${r(xr)} ${r(l.y1)}` +
      `L${r(xr)} ${r(l.y1 + l.h)}C${r(xm)} ${r(l.y1 + l.h)} ${r(xm)} ${r(l.y0 + l.h)} ${r(xa)} ${r(l.y0 + l.h)}Z`;
    d.path(dPath, "none", 0, { fill: on ? COL.series(1) : COL.context, opacity: on ? 0.55 : hl ? 0.2 : 0.35 });
  }
  for (const n of nodes) {
    const x = n.side === "from" ? xl : xr;
    d.rect(x, n.y, nw, Math.max(1, n.h), n.key === hl ? COL.series(1) : COL.reference, { rx: 1 });
    const tx = n.side === "from" ? xl - 6 : xr + nw + 6;
    const anchor = n.side === "from" ? "end" : "start";
    const room = n.side === "from" ? xl - 8 : c.W - tx;
    const cy = n.y + n.h / 2;
    const two = n.h >= 26;
    d.text(tx, two ? cy - 1 : cy + 4, fitText(label(n), 11, room, 600), { anchor, tone: "ink", weight: 600 });
    if (two) d.text(tx, cy + 13, val(n.total), { anchor, tone: "ink-2" });
  }
  const stops: Stop[] = [];
  const nodeStop = (n: SankeyNode): Stop => {
    const x = n.side === "from" ? xl : xr;
    return {
      x: x + nw / 2,
      y: n.y + n.h / 2,
      title: n.label,
      at: { x: n.key },
      rows: [
        {
          label: n.side === "from" ? (pl ? "Razem (skąd)" : "Total out") : pl ? "Razem (dokąd)" : "Total in",
          value: fmtVal(n.total, c.unit, c.lang),
          color: COL.reference,
        },
        { label: pl ? "Udział w sumie" : "Share of all", value: `${fmtNum((n.total / total) * 100, c.lang, 1)}%` },
      ],
      outline: [x - 2, n.y - 2, nw + 4, Math.max(4, n.h + 4)],
    };
  };
  nodes.filter((n) => n.side === "from").forEach((n) => stops.push(nodeStop(n)));
  for (const l of links) {
    const ym = (l.y0 + l.y1 + l.h) / 2;
    stops.push({
      x: xm,
      y: ym,
      title: `${catLabel(c.p, l.from)} → ${catLabel(c.p, l.to)}`,
      at: { x: `${l.from}>${l.to}` },
      rows: [
        { label: s?.label ?? "", value: fmtVal(l.value, c.unit, c.lang), color: COL.context },
        {
          label: pl ? "Udział w odpływie" : "Share of origin",
          value: `${fmtNum((l.value / (fromTotal.get(l.from) || 1)) * 100, c.lang, 1)}%`,
        },
      ],
      dots: [{ x: xm, y: ym, color: COL.reference }],
    });
  }
  nodes.filter((n) => n.side === "to").forEach((n) => stops.push(nodeStop(n)));
  return { height, els: d.els, stops, pick: "xy", nav: { kind: "spatial" } };
}
