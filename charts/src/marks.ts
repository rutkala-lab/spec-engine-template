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

/**
 * Which points of a line carry its mark: the last one, and before it about one every 80 pixels. `turn` (the place of
 * the line among its neighbours, 0 to 1) moves them along, so that marks of lines close together do not cover each other.
 */
export function markedPoints(pts: ({ x: number } | null)[], turn: number, gap = 80): number[] {
  const on = pts.map((p, i) => (p ? { x: p.x, i } : null)).filter((p): p is { x: number; i: number } => !!p);
  const last = on.pop();
  if (!last) return [];
  const out = [last.i];
  let next = last.x - gap * (0.4 + 0.6 * turn);
  for (const p of on.reverse())
    if (p.x <= next + 0.5) {
      out.push(p.i);
      next = p.x - gap;
    }
  return out;
}
