// What the tables and the legend share.

import { fmtNum, periodLabel } from "../format";
import { type Ctx } from "../scene";
import type { ChartProps } from "../types";

export function ctxOf(p: ChartProps): Ctx {
  return { p, W: 640, H: 240, phone: false, lang: p.lang, unit: p.unit, d: undefined as never };
}

/** Formatting shared by the rows of every table. */
export function tableWords(p: ChartProps) {
  const pl = p.lang === "pl";
  const n = (v: number | null | undefined, dec = p.unit.decimals) => fmtNum(v, p.lang, dec);
  const rowLabel = (x: string) => {
    const c = p.categories?.find((k) => k.key === x);
    if (c) return c.label;
    if (p.formatPeriod) return p.formatPeriod(x);
    return periodLabel(x, p.lang);
  };
  return { pl, n, rowLabel, caption: p.ariaLabel };
}
