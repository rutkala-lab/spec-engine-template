// The rules that axe does not have: visible focus, focus not covered, small screen, edges of input fields. Each gives
// findings in the form of axe: { rule, impact, help, helpUrl, targets }.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const UNDERSTANDING = "https://www.w3.org/WAI/WCAG22/Understanding/";
const RULES = {
  "focus-visible": ["serious", "An element shows no sign that it has the keyboard focus", "focus-visible"],
  "focus-text-cursor": ["minor", "A text field shows the keyboard focus by nothing but its cursor", "focus-visible"],
  "focus-not-obscured": ["serious", "Something covers an element that has the keyboard focus", "focus-not-obscured-minimum"],
  reflow: ["serious", "At 320 pixels the page scrolls sideways", "reflow"],
  "reflow-cut": ["moderate", "At 320 pixels something sticks out of the page and is cut off", "reflow"],
  "control-boundary": ["moderate", "The edge of a field stands out from what is around it by less than 3:1", "non-text-contrast"],
};
export const SMALL = 320;

const findings = (hits) =>
  [...Map.groupBy(hits, (h) => h.rule)].map(([rule, group]) => {
    const [impact, help, link] = RULES[rule];
    const about = group.map((h) => h.about).filter(Boolean);
    return { rule, impact, help, helpUrl: `${UNDERSTANDING}${link}.html`, targets: group.map((h) => h.target), ...(about.length && { about }) };
  });

const AXE = createRequire(createRequire(import.meta.url).resolve("@axe-core/playwright")).resolve("axe-core/axe.min.js");
let axeText;

/** Puts the helpers of the rules into the page: axe for the names of elements, and what more than one rule needs. */
async function prepare(page) {
  if (!(await page.evaluate(() => typeof window.axe?.utils?.getSelector === "function"))) await page.evaluate((axeText ??= readFileSync(AXE, "utf8")));
  await page.evaluate(() => {
    if (window.__lab) return;
    const parentOf = (el) => el.assignedSlot ?? el.parentElement ?? el.getRootNode().host ?? null;
    window.__lab = {
      parentOf,
      seen: new WeakSet(),
      name(el) {
        window.axe.teardown();
        window.axe.setup(document);
        try {
          return [window.axe.utils.getSelector(el)].flat(3).join(" ");
        } finally {
          window.axe.teardown();
        }
      },
      active() {
        let el = document.activeElement;
        while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
        return el && el !== document.body && el !== document.documentElement ? el : null;
      },
      at(x, y) {
        let el = document.elementFromPoint(x, y);
        while (el?.shadowRoot) {
          const inner = el.shadowRoot.elementFromPoint(x, y);
          if (!inner || inner === el) break;
          el = inner;
        }
        return el;
      },
      within(el, outer) {
        for (let e = el; e; e = parentOf(e)) if (e === outer) return true;
        return false;
      },
    };
  });
}

/** The element with focus: its name, its place, what covers it and whether all of it is covered. Null when nothing has focus. */
const stop = () => {
  const lab = window.__lab;
  const el = lab.active();
  if (!el) return null;
  if (lab.seen.has(el)) return { again: true };
  lab.seen.add(el);
  window.__lab.stop = el;
  const box = el.getBoundingClientRect();
  const left = Math.max(0, box.left);
  const top = Math.max(0, box.top);
  const right = Math.min(innerWidth, box.right);
  const bottom = Math.min(innerHeight, box.bottom);
  const inView = right - left >= 1 && bottom - top >= 1;
  const paints = (e) => {
    const s = getComputedStyle(e);
    if (Number(s.opacity) < 0.1 || s.visibility === "hidden") return false;
    return s.backgroundImage !== "none" || !/^(transparent|rgba\(.*, 0\))$/.test(s.backgroundColor) || /^(img|video|canvas|svg|iframe|picture)$/i.test(e.tagName);
  };
  const label = el.closest("label") ?? el.labels?.[0];
  /** What lies over a point of the element: the bar or window that floats there, else the painted part itself. */
  const coverAt = (x, y) => {
    const over = lab.at(x, y);
    // Not covered: the element itself, what is in it, what it is in, and the label that draws it.
    if (!over || lab.within(over, el) || lab.within(el, over) || (label && lab.within(over, label))) return null;
    const chain = [];
    for (let e = over; e && !lab.within(el, e); e = lab.parentOf(e)) chain.push(e);
    if (!chain.some(paints)) return null;
    return chain.findLast((e) => /fixed|sticky/.test(getComputedStyle(e).position)) ?? chain.find(paints);
  };
  const covers = [];
  for (let i = 0; i < 25 && inView; i++) covers.push(coverAt(left + ((right - left) * ((i % 5) + 0.5)) / 5, top + ((bottom - top) * (Math.floor(i / 5) + 0.5)) / 5));
  const cover = covers.find(Boolean);
  const typed = el.matches("textarea, input:not([type=checkbox], [type=radio], [type=range], [type=color], [type=file], [type=button], [type=submit], [type=reset], [type=image])");
  const cursor = (typed && !el.readOnly) || el.isContentEditable;
  return { name: lab.name(el), inView, cover: cover ? lab.name(cover) : null, covered: inView && covers.every(Boolean), cursor: cursor && getComputedStyle(el).caretColor !== "rgba(0, 0, 0, 0)", box: { left, top, right, bottom }, view: { width: innerWidth, height: innerHeight } };
};

/** A picture of the element and what is near it; equal pictures are equal bytes. */
async function picture(page, { box, view }, around) {
  const x = Math.max(0, Math.floor(box.left) - around);
  const y = Math.max(0, Math.floor(box.top) - around);
  const width = Math.min(view.width, Math.ceil(box.right) + around) - x;
  const height = Math.min(view.height, Math.ceil(box.bottom) + around) - y;
  return page.screenshot({ clip: { x, y, width, height }, animations: "disabled", caret: "hide" });
}

/** Does anything within so many pixels look different while the element has focus? The element has focus again afterwards. */
async function differs(page, at, around) {
  const focused = await picture(page, at, around);
  await page.evaluate(() => window.__lab.stop.blur());
  const plain = await picture(page, at, around);
  await page.evaluate(() => window.__lab.stop.focus({ preventScroll: true }));
  return !focused.equals(plain);
}

/** Goes through the page with the Tab key. `fromHere` starts at the present focus, for a page with an opened menu. */
export async function focusRules(page, { maxTabs, fromHere, off }) {
  await prepare(page);
  // A page that opens with a modal dialog keeps the focus in it: a person cannot reach what lies behind, so the walk starts there.
  if (!fromHere) {
    await page.evaluate(() => {
      if (document.activeElement?.closest('dialog:modal, [aria-modal="true"]')) return;
      const had = document.body.getAttribute("tabindex");
      document.body.setAttribute("tabindex", "-1");
      document.body.focus({ preventScroll: true });
      document.body.blur();
      if (had === null) document.body.removeAttribute("tabindex");
      else document.body.setAttribute("tabindex", had);
    });
  }
  const hits = [];
  let stops = 0;
  let empty = 0;
  let whole = false;
  while (stops < maxTabs) {
    await page.keyboard.press("Tab");
    const at = await page.evaluate(stop);
    if (!at) {
      // The focus left the page after the last element, or nothing takes it. Twice in a row is the end.
      if (++empty > 1 || stops) { whole = true; break; }
      continue;
    }
    if (at.again) { whole = true; break; }
    stops++;
    // The fault is named after what covers: which element happens to lie under a bar changes with every line of text.
    const covered = () => !off.has("focus-not-obscured") && hits.push({ rule: "focus-not-obscured", target: at.cover, about: at.name });
    if (at.covered) covered();
    else if (off.has("focus-visible")) continue;
    else if (!at.inView) hits.push({ rule: "focus-visible", target: at.name });
    // Close by first, where little else can change; a neighbour or a frame may draw the sign further away.
    else if (!(await differs(page, at, 8)) && !(await differs(page, at, 48))) {
      // Partly covered, and the part with the sign is the covered one.
      if (at.cover) covered();
      else hits.push({ rule: at.cursor ? "focus-text-cursor" : "focus-visible", target: at.name });
    }
  }
  return { found: findings(hits), stops, whole };
}

/** The page at 320 pixels. */
export async function reflowRule(page) {
  await prepare(page);
  const hits = await page.evaluate(() => {
    const root = document.scrollingElement ?? document.documentElement;
    if (root.scrollWidth <= root.clientWidth + 1) return [];
    // The browser takes the overflow of the page from html, or from body when html says nothing.
    const html = getComputedStyle(document.documentElement).overflowX;
    const overflow = html === "visible" ? getComputedStyle(document.body).overflowX : html;
    const cut = /hidden|clip/.test(overflow);
    const out = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && b.right + scrollX > root.clientWidth + 1; };
    const held = (e) => { for (let p = e.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) if (getComputedStyle(p).overflowX !== "visible") return true; return false; };
    // The outermost elements that stick out and are not in a box that scrolls or cuts by itself.
    const all = [...document.body.querySelectorAll("*")].filter((e) => out(e) && !held(e));
    const outer = all.filter((e) => !all.includes(e.parentElement));
    return (outer.length ? outer : [document.body]).map((e) => ({ rule: cut ? "reflow-cut" : "reflow", target: window.__lab.name(e) }));
  });
  return findings(hits);
}

/** Fields whose own edge, filling or frame is weaker than 3:1. */
export async function boundaryRule(page) {
  await prepare(page);
  const hits = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const pen = canvas.getContext("2d", { willReadFrequently: true });
    // Any notation of a colour, also oklch and color-mix, as [red, green, blue, strength].
    const colour = (text) => {
      pen.clearRect(0, 0, 1, 1);
      pen.fillStyle = "rgba(0,0,0,0)";
      pen.fillStyle = text;
      pen.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
    const light = (c) => {
      const [r, g, b] = c.map((x) => (x / 255 <= 0.04045 ? x / 255 / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
    /** The colour behind an element; null when a picture lies there, which no rule can judge. */
    const behind = (el) => {
      const layers = [];
      for (let e = el; e; e = window.__lab.parentOf(e)) {
        const s = getComputedStyle(e);
        if (s.backgroundImage !== "none") return null;
        const c = colour(s.backgroundColor);
        if (c[3] > 0) layers.unshift(c);
        if (c[3] === 1) break;
      }
      return layers.reduce((under, c) => over(c, under), [255, 255, 255]);
    };
    /** The best contrast that the frame or the filling of an element gives; null when it cannot be judged. */
    const edge = (el) => {
      const outside = behind(window.__lab.parentOf(el) ?? el);
      const s = getComputedStyle(el);
      if (!outside || s.backgroundImage !== "none") return null;
      const inside = over(colour(s.backgroundColor), outside);
      const best = [ratio(inside, outside)];
      for (const side of ["Top", "Right", "Bottom", "Left"]) {
        if (parseFloat(s[`border${side}Width`]) >= 1 && !/none|hidden/.test(s[`border${side}Style`])) best.push(ratio(over(colour(s[`border${side}Color`]), outside), outside));
      }
      if (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 1) best.push(ratio(over(colour(s.outlineColor), outside), outside));
      return s.boxShadow !== "none" && Math.max(...best) < 3 ? null : Math.max(...best);
    };
    const fields = [...document.querySelectorAll("input:not([type=hidden], [type=range], [type=file], [type=color], [type=submit], [type=button], [type=reset], [type=image]), select, textarea")];
    return fields
      .filter((el) => {
        const box = el.getBoundingClientRect();
        if (box.width < 2 || box.height < 2 || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
        if (el.disabled || el.getAttribute("aria-disabled") === "true" || el.closest("[aria-hidden=true], [inert]")) return false;
        // Drawn by the browser: the standard leaves it out.
        return !(el.matches("[type=checkbox], [type=radio]") && getComputedStyle(el).appearance !== "none");
      })
      .filter((el) => {
        // The frame can be drawn by a box around this one field, at most two steps up.
        const boxes = [el];
        for (let p = el.parentElement; p && boxes.length < 3 && p.querySelectorAll("input, select, textarea").length === 1; p = p.parentElement) boxes.push(p);
        const edges = boxes.map(edge);
        return !edges.includes(null) && Math.max(...edges) + 0.005 < 3;
      })
      .map((el) => ({ rule: "control-boundary", target: window.__lab.name(el) }));
  });
  return findings(hits);
}
