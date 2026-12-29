// Colours of text: by its job, or by the colour that it stands on.

export type Tone = "ink" | "ink-2" | "ink-3" | "muted" | "inverse";

export const TONE: Record<Tone, string> = {
  ink: "var(--ink)",
  "ink-2": "var(--ink-2)",
  "ink-3": "var(--ink-3)",
  muted: "var(--ink-muted)",
  inverse: "var(--on-inverse)",
};

const HEX = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i;

/** Relative luminance of "#rrggbb" (WCAG 2). */
function luminance(m: RegExpExecArray): number {
  const [red, green, blue] = [m[1]!, m[2]!, m[3]!].map((h) => {
    const v = parseInt(h, 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/**
 * Text that reads on a colour. A series colour has a text colour of its own (`--on-series-2`), and `tone` stands in
 * where the product does not give one. On a colour written as "#rrggbb" it is white or near-black, whichever has more
 * contrast.
 */
export function textOn(color: string, tone: Tone = "ink"): string {
  const token = /^var\(--(series-[\w-]+)\)$/.exec(color);
  if (token) return `var(--on-${token[1]}, ${TONE[tone]})`;
  const hex = HEX.exec(color);
  return hex ? (luminance(hex) < 0.1791 ? "#ffffff" : "#111111") : TONE[tone];
}
