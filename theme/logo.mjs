// Draws the logo set of a product in the common style: the name in small Newsreader letters with a short line under the first
// one, and an icon with that letter. Letters become outlines, so the files need no font.
//   node logo.mjs <name> <folder> [--ground #2c6e76] [--ink #24292e] [--line #2c6e76]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import * as fontkit from "fontkit";

const COLOUR = /^#[0-9a-f]{6}$/i;
const open = (part) =>
  fontkit.create(readFileSync(fileURLToPath(import.meta.resolve(`@fontsource/newsreader/files/newsreader-${part}-700-normal.woff2`))));
const fonts = [open("latin"), open("latin-ext")];

/** Outlines of a word, one em = `size`, on the line y = 0, with the box of the first letter. */
function letters(word, size) {
  let x = 0;
  const paths = [];
  let first;
  for (const letter of word) {
    const code = letter.codePointAt(0);
    const font = fonts.find((f) => f.hasGlyphForCodePoint(code));
    if (!font) throw new Error(`Newsreader has no letter "${letter}".`);
    const k = size / font.unitsPerEm;
    const glyph = font.glyphForCodePoint(code);
    const box = glyph.bbox;
    first ??= { left: box.minX * k, right: box.maxX * k, top: box.maxY * k, bottom: box.minY * k };
    const d = glyph.path
      .scale(k, -k)
      .translate(x, 0)
      .toSVG()
      .replace(/-?\d+\.\d+/g, (n) => String(+(+n).toFixed(2)));
    if (d) paths.push(d);
    x += glyph.advanceWidth * k - size * 0.02;
  }
  return { d: paths.join(""), width: x, first };
}

const text = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const svg = (name, w, h, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${+w.toFixed(2)} ${h}" role="img" aria-label="${text(name)}">${body}</svg>\n`;

/** The four files of a logo: file name -> SVG. */
export function logos(name, { ground = "#2c6e76", ink = "#24292e", line = ground } = {}) {
  for (const c of [ground, ink, line]) if (!COLOUR.test(c)) throw new Error(`"${c}" is not a colour like #2c6e76.`);
  const word = name.trim().toLowerCase();
  if (!word) throw new Error("A logo needs a name.");
  const mark = letters(word, 44);
  const lockup = (inkColour, lineColour) =>
    svg(
      name,
      mark.width + 2,
      56,
      `<path transform="translate(1 38)" fill="${inkColour}" d="${mark.d}"/>` +
        `<rect x="${(1 + mark.first.left).toFixed(2)}" y="51" width="${Math.max(12, mark.first.right - mark.first.left).toFixed(2)}" height="3" fill="${lineColour}"/>`,
    );
  // The letter fills the same height whatever it is: an a as well as a t.
  const one = letters([...word][0], 100);
  const high = one.first.top - one.first.bottom;
  const wide = one.first.right - one.first.left;
  const size = 100 * Math.min(36 / high, 38 / wide);
  const icon = letters([...word][0], size);
  const { left, right, top, bottom } = icon.first;
  const tile = (radius) =>
    svg(
      name,
      64,
      64,
      `<rect width="64" height="64" rx="${radius}" fill="${ground}"/>` +
        `<path transform="translate(${(32 - (left + right) / 2).toFixed(2)} ${(32 + (top + bottom) / 2).toFixed(2)})" fill="#ffffff" d="${icon.d}"/>`,
    );
  return {
    "logo.svg": lockup(ink, line),
    "logo-on-dark.svg": lockup("#ffffff", "#7fc6cd"),
    "icon.svg": tile(10),
    "icon-square.svg": tile(0),
  };
}

if (process.argv[1] && basename(process.argv[1]) === "logo.mjs") {
  const [name, folder, ...rest] = process.argv.slice(2);
  const options = {};
  for (let i = 0; i < rest.length; i += 2) {
    const key = rest[i]?.replace(/^--/, "");
    if (!["ground", "ink", "line"].includes(key) || !rest[i + 1]) throw new Error(`Unknown option "${rest[i]}".`);
    options[key] = rest[i + 1];
  }
  if (!name || !folder) throw new Error("node logo.mjs <name> <folder> [--ground #rrggbb] [--ink #rrggbb] [--line #rrggbb]");
  mkdirSync(folder, { recursive: true });
  for (const [file, body] of Object.entries(logos(name, options))) writeFileSync(`${folder}/${file}`, body);
  console.log(`4 files in ${folder}`);
}
