import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { logos } from "../logo.mjs";

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const names = (css) => Object.fromEntries([...css.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const [, first, second] = read("colours.css").split(/:where\([^{]+\{/);
const light = names(first);
const sets = { light, dark: { ...light, ...names(second) } };
const value = (set, name) => {
  const v = sets[set][name];
  assert.ok(v, `${name} is missing`);
  const other = v.match(/^var\((--[\w-]+)\)$/);
  return other ? value(set, other[1]) : v;
};

const linear = (hex) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
const light1 = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const contrast = (a, b) => {
  const [x, y] = [light1(linear(a)), light1(linear(b))].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
// Distance of two colours for a reader who sees them differently: Oklab, after the matrices of Machado, Oliveira, Fernandes (2009).
const EYES = {
  usual: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};
const oklab = ([r, g, b]) => {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};
const seen = (hex, m) => {
  const c = linear(hex);
  return oklab([0, 3, 6].map((i) => Math.min(1, Math.max(0, m[i] * c[0] + m[i + 1] * c[1] + m[i + 2] * c[2]))));
};
const distance = (a, b, m) => {
  const y = seen(b, m);
  return 100 * Math.hypot(...seen(a, m).map((v, i) => v - y[i]));
};

const GROUNDS = ["--surface", "--surface-soft", "--surface-tint", "--surface-deep"];
for (const set of ["light", "dark"]) {
  // The deep ground always takes the dark set.
  const grounds = GROUNDS.filter((g) => set === "dark" || g !== "--surface-deep");
  test(`${set}: text and links can be read on every ground`, () => {
    for (const g of grounds)
      for (const t of ["--ink", "--ink-2", "--ink-quiet", "--accent", "--accent-strong", "--good", "--warn", "--bad"]) {
        const c = contrast(value(set, t), value(set, g));
        assert.ok(c >= 4.5, `${t} on ${g}: ${c.toFixed(2)}`);
      }
    for (const a of ["--accent", "--accent-strong"]) assert.ok(contrast(value(set, "--on-accent"), value(set, a)) >= 4.5, a);
  });
  test(`${set}: the edge of a field, the focus ring and chart colours stand out from the ground`, () => {
    for (const g of grounds)
      for (const l of ["--line-control", "--focus"]) {
        const c = contrast(value(set, l), value(set, g));
        assert.ok(c >= 3, `${l} on ${g}: ${c.toFixed(2)}`);
      }
    for (let i = 1; i <= 5; i++) {
      for (const g of grounds) assert.ok(contrast(value(set, `--series-${i}`), value(set, g)) >= 3, `--series-${i} on ${g}`);
      assert.ok(contrast(value(set, `--on-series-${i}`), value(set, `--series-${i}`)) >= 4.5, `--on-series-${i}`);
    }
  });
  test(`${set}: any two chart colours can be told apart, whatever way a reader sees colours`, () => {
    for (const [eye, m] of Object.entries(EYES))
      for (let i = 1; i <= 5; i++)
        for (let j = i + 1; j <= 5; j++) {
          const d = distance(value(set, `--series-${i}`), value(set, `--series-${j}`), m);
          assert.ok(d >= 11, `${eye}, ${i} and ${j}: ${d.toFixed(1)}`);
        }
  });
  test(`${set}: the scale of a map goes one way`, () => {
    const l = [1, 2, 3, 4, 5].map((i) => light1(linear(value(set, `--seq-${i}`))));
    for (let i = 1; i < 5; i++) assert.ok(set === "light" ? l[i] < l[i - 1] : l[i] > l[i - 1], `--seq-${i + 1}`);
  });
}

test("every name the charts ask for is in the list", () => {
  const asked = names(readFileSync(new URL("../../charts/src/theme.css", import.meta.url), "utf8"));
  assert.deepEqual(
    Object.keys(asked).filter((n) => !(n in light)),
    [],
  );
});

test("page.css holds no colour and no letter of its own, and uses only names of the list", () => {
  const css = read("page.css");
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b(?=[^{]*;)|rgb\(|hsl\(|oklch\(/i);
  assert.doesNotMatch(css, /Newsreader|Jakarta|Inter\b/);
  const own = names(css);
  const unknown = [...css.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]).filter((n) => !(n in light) && !(n in own));
  assert.deepEqual(unknown, []);
});

test("nothing comes from another address, and every file of letters exists", () => {
  for (const file of ["theme.css", "fonts.css", "colours.css", "page.css"]) assert.doesNotMatch(read(file), /https?:|url\(["']?\/\//);
  const files = [...read("fonts.css").matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1]);
  assert.equal(files.length, 6);
  for (const f of files) assert.ok(existsSync(new URL(`../${f}`, import.meta.url)), f);
});

test("a logo has four files, reads out its name and keeps Polish letters", () => {
  const set = logos("Żółw");
  assert.deepEqual(Object.keys(set), ["logo.svg", "logo-on-dark.svg", "icon.svg", "icon-square.svg"]);
  for (const svg of Object.values(set)) {
    assert.match(svg, /aria-label="Żółw"/);
    assert.doesNotMatch(svg, /<text|NaN|undefined/);
  }
  assert.match(logos("a", { ground: "#1e4e8c" })["icon.svg"], /fill="#1e4e8c"/);
});

test("a logo refuses an empty name, an unknown letter and a word instead of a colour", () => {
  assert.throws(() => logos(" "), /needs a name/);
  assert.throws(() => logos("水"), /no letter/);
  assert.throws(() => logos("a", { ground: "teal" }), /not a colour/);
  assert.match(logos('a"<b')["logo.svg"], /aria-label="a&#34;&#60;b"/);
});
