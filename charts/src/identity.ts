// Which colour and which point shape a series or part has: by its place, or by its id where the page says so.

import { MARKS, type Mark } from "./marks";
import { COL, PALETTE, seriesColor } from "./scene";
import type { ChartProps } from "./types";

type Named = { id: string; role?: string };

export type Identity = { color: string; mark?: Mark };

/**
 * Colour and shape of each item. `colours` of the chart wins over the place: the same id has the same colour and
 * shape on every chart of a page that gets the same `colours`. An item that `colours` does not name takes the next
 * colour and shape that no named one has. Context items stay grey; a grey item has no shape.
 */
export function identities(p: Pick<ChartProps, "colours">, items: Named[]): Identity[] {
  const named = Object.keys(p.colours ?? {});
  const taken = new Set<number>();
  const pageColours = new Set(Object.values(p.colours ?? {}));
  for (const s of items) {
    const at = named.indexOf(s.id);
    if (at >= 0) taken.add(at % MARKS.length);
  }
  return items.map((s, i) => {
    if (s.role === "context") return { color: COL.context };
    const at = named.indexOf(s.id);
    if (at >= 0) return { color: p.colours![s.id]!, mark: MARKS[at % MARKS.length] };
    if (!named.length) {
      const color = seriesColor(s.role, i);
      return { color, mark: color === COL.context ? undefined : MARKS[i % MARKS.length] };
    }
    for (let k = 0; k < PALETTE.length; k++) {
      const slot = (i + k) % PALETTE.length;
      if (taken.has(slot) || pageColours.has(PALETTE[slot]!)) continue;
      taken.add(slot);
      return { color: PALETTE[slot]!, mark: MARKS[slot] };
    }
    return { color: COL.context };
  });
}

/** Colours alone: areas, columns and parts, which touch the axis or each other and need no point shapes. */
export function identityColors(p: Pick<ChartProps, "colours">, items: Named[]): string[] {
  return identities(p, items).map((i) => i.color);
}

/** Shapes for lines on one chart: only where two or more of them have a colour of their own. */
export function lineMarks(ids: Identity[]): (Mark | undefined)[] {
  const coloured = ids.filter((i) => i.color !== COL.context).length;
  return ids.map((i) => (coloured > 1 && i.color !== COL.context ? i.mark : undefined));
}
