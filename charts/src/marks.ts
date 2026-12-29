// Point shapes: they tell lines apart where colour does not (colour-blind readers, print in grey).

export type Mark = "circle" | "square" | "triangle" | "diamond" | "cross";

/** In the order of the series colours. Neighbours differ most. */
export const MARKS: Mark[] = ["circle", "square", "triangle", "diamond", "cross"];

/** Outline of a mark around (x, y), as heavy to the eye as a circle of radius `rad`. */
export function markPath(mark: Mark, x: number, y: number, rad: number): string {
  const p = (dx: number, dy: number) => `${Math.round((x + dx * rad) * 10) / 10} ${Math.round((y + dy * rad) * 10) / 10}`;
  const shape = (...pts: [number, number][]) => `M${pts.map(([a, b]) => p(a, b)).join("L")}Z`;
  if (mark === "square") return shape([-0.92, -0.92], [0.92, -0.92], [0.92, 0.92], [-0.92, 0.92]);
  if (mark === "triangle") return shape([0, -1.3], [1.25, 0.9], [-1.25, 0.9]);
  if (mark === "diamond") return shape([0, -1.4], [1.4, 0], [0, 1.4], [-1.4, 0]);
  if (mark === "cross") {
    const a = 0.45;
    const b = 1.35;
    return shape([-a, -b], [a, -b], [a, -a], [b, -a], [b, a], [a, a], [a, b], [-a, b], [-a, a], [-b, a], [-b, -a], [-a, -a]);
  }
  return `M${p(-1, 0)}a${rad} ${rad} 0 1 0 ${2 * rad} 0a${rad} ${rad} 0 1 0 ${-2 * rad} 0Z`;
}

/** Space that a mark must leave free: a label, an annotated point. */
export type Box = { x0: number; x1: number; y0: number; y1: number };

type Pt = { x: number; y: number };

/** Two marks this far apart do not touch, whatever their shapes. */
const APART = 10.5;
/** Half the size of the largest mark with its ring. */
const HALF = 6;
/** A mark that a line cannot do without comes at least this far from its other marks. */
const OWN = 16;

/** Pixels between the marks of one line: about 80, closer in a narrow plot, so that each line shows several. */
export function markGap(plotWidth: number): number {
  return Math.max(36, Math.min(80, plotWidth / 5));
}

/**
 * Which points of each line carry its mark: the last one, and before it about one every `gap` pixels. The lines take
 * turns along the plot. No mark covers another one or a label: a point without room is passed over for the next one
 * before it, so of lines that end together only one has its mark at the very end.
 */
export function placeMarks(lines: (Pt | null)[][], gap = 80, taken: Box[] = []): number[][] {
  const placed: Pt[] = [];
  const clear = (p: Pt) =>
    placed.every((q) => Math.hypot(q.x - p.x, q.y - p.y) >= APART) &&
    taken.every((b) => p.x + HALF <= b.x0 || p.x - HALF >= b.x1 || p.y + HALF <= b.y0 || p.y - HALF >= b.y1);
  const out = lines.map((): number[] => []);
  /** The last free point of line `l` at or before `limit`. */
  const put = (l: number, limit: number): Pt | null => {
    for (let i = lines[l]!.length - 1; i >= 0; i--) {
      const p = lines[l]![i];
      if (!p || p.x > limit + 0.5 || !clear(p)) continue;
      placed.push(p);
      out[l]!.push(i);
      return p;
    }
    return null;
  };
  const ends = lines.map((_, l) => put(l, Infinity));
  lines.forEach((_, l) => {
    let last = ends[l];
    let step = gap * (0.4 + (0.6 * l) / lines.length);
    while (last) {
      last = put(l, last.x - step);
      step = gap;
    }
  });
  // Where lines run close together the rule above leaves some with one or two: use any free point.
  lines.forEach((pts, l) =>
    pts.forEach((p, i) => {
      if (out[l]!.length >= 3 || !p || !clear(p) || out[l]!.some((k) => Math.abs(pts[k]!.x - p.x) < OWN)) return;
      placed.push(p);
      out[l]!.push(i);
    }),
  );
  return out;
}
