// What a person can read on the screen. Runs in the page, so it uses nothing from outside.

/** Gives the visible texts in reading order: [{ text, x, y }], where x, y is a point on the text. */
export function visibleTexts() {
  const UNIT = "button,a,label,summary,td,th,li,h1,h2,h3,h4,h5,h6,p,dt,dd,option,[role=button],[role=tab],[role=menuitem],[role=option],[role=radio],[role=link]";
  const strength = (color) => (color === "transparent" ? 0 : Number(/^rgba\(.*,\s*([\d.]+)\)$|\/\s*([\d.]+)\)$/.exec(color)?.slice(1).find(Boolean) ?? 1));
  const paints = (el) => {
    if (/^(IMG|CANVAS|VIDEO|IFRAME|INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return true;
    const s = getComputedStyle(el);
    if (el instanceof SVGElement) return !/^(svg|g|text|tspan)$/i.test(el.tagName) && s.fill !== "none" && strength(s.fill) * Number(s.fillOpacity) > 0.5;
    return s.backgroundImage !== "none" || strength(s.backgroundColor) > 0.5;
  };
  const shown = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true });
  // Elements the mouse passes through are missing in elementsFromPoint, so for this moment the mouse meets everything.
  const sheet = new CSSStyleSheet();
  sheet.replaceSync("*{pointer-events:auto!important}");
  const roots = [];
  /** True when nothing painted lies over the element at this point. */
  const onTop = (el, x, y) => {
    while (el.parentElement && getComputedStyle(el).display === "contents") el = el.parentElement;
    for (const hit of el.getRootNode().elementsFromPoint(x, y)) {
      if (el.contains(hit)) return true;
      if (hit.contains(el)) return false; // what is around it is here, but not itself: it is cut to nothing, as names for screen readers are
      if (shown(hit) && paints(hit)) return false;
    }
    return false;
  };
  const point = (el, rects) => {
    for (const r of rects) {
      const [left, right, top, bottom] = [Math.max(r.left, 0), Math.min(r.right, innerWidth), Math.max(r.top, 0), Math.min(r.bottom, innerHeight)];
      if (right - left < 1 || bottom - top < 1) continue;
      for (const part of [0.5, 0.1, 0.9]) {
        const [x, y] = [left + (right - left) * part, (top + bottom) / 2];
        if (onTop(el, x, y)) return { x: Math.round(x), y: Math.round(y) };
      }
    }
    return null;
  };
  const blockOf = (el) => {
    while (el.parentElement && /^(inline|contents)$/.test(getComputedStyle(el).display) && !(el instanceof SVGElement)) el = el.parentElement;
    return el;
  };
  const units = new Map();
  const add = (el, text, rects) => {
    const clean = text.replace(/\s+/g, " ");
    if (!clean.trim() || !shown(el) || !strength(getComputedStyle(el).color)) return;
    const at = point(el, rects);
    if (!at) return;
    const block = blockOf(el);
    const unit = el.closest(UNIT) ?? block;
    const known = units.get(unit);
    if (!known) return units.set(unit, { text: clean, block, ...at });
    known.text += known.block === block ? clean : ` ${clean}`;
    known.block = block;
  };
  const walk = (root) => {
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
    roots.push(root);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType === 1) {
        if (node.shadowRoot) walk(node.shadowRoot);
        const field = /^(INPUT|TEXTAREA|SELECT)$/.test(node.tagName) && !/^(hidden|checkbox|radio|range|color|file|image)$/.test(node.type);
        if (!field) continue;
        const value = node.tagName === "SELECT" ? node.selectedOptions[0]?.label : node.type === "password" ? "•".repeat(node.value.length) : node.value;
        add(node, value || node.placeholder || "", [node.getBoundingClientRect()]);
        continue;
      }
      const el = node.parentElement ?? node.getRootNode().host;
      if (!el || !node.data.trim() || /^(SCRIPT|STYLE|NOSCRIPT|OPTION|OPTGROUP|TEXTAREA|TITLE)$/i.test(el.tagName)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      add(el, node.data, range.getClientRects());
    }
  };
  try {
    walk(document);
    return [...units.values()].map(({ text, x, y }) => ({ text: text.replace(/\s+/g, " ").trim(), x, y }));
  } finally {
    for (const root of roots) root.adoptedStyleSheets = [...root.adoptedStyleSheets].filter((s) => s !== sheet);
  }
}

/** The little text that the browser shows under a resting mouse; it is not in a picture of the page. */
export function tooltipAt([x, y]) {
  for (let el = document.elementFromPoint(x, y); el; el = el.parentElement) {
    if (el instanceof SVGElement) {
      const title = [...el.children].find((c) => c.tagName === "title")?.textContent.trim();
      if (title) return title;
    }
    if (el.hasAttribute("title")) return el.getAttribute("title") || null;
  }
  return null;
}

/** The texts of the page and of the frames in it, at their place on the screen. */
export async function readScreen(page) {
  const all = [];
  for (const frame of page.frames()) {
    let at = { x: 0, y: 0 };
    try {
      if (frame !== page.mainFrame()) {
        const element = await frame.frameElement();
        if (!(await element.isVisible())) continue;
        at = await element.boundingBox();
      }
      const size = page.viewportSize();
      for (const t of await frame.evaluate(visibleTexts)) {
        const [x, y] = [Math.round(t.x + at.x), Math.round(t.y + at.y)];
        if (x >= 0 && y >= 0 && x < size.width && y < size.height) all.push({ text: t.text, x, y });
      }
    } catch (error) {
      if (frame === page.mainFrame()) throw error; // a frame that has just gone is no fault
    }
  }
  return all;
}
