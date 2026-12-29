// What a tester can do. Every action gets the round (keeper.mjs) and gives what the tester is told.
import { existsSync, readdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { readScreen, tooltipAt } from "./screen.mjs";

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const need = (act, ...names) => {
  for (const n of names) if (act[n] === undefined || act[n] === "") throw new Error(`${act.a} needs ${names.join(", ")}`);
};
const numbers = (...list) => {
  if (!list.every(Number.isFinite)) throw new Error("a place on the screen is two numbers");
  return list;
};

/** Points of a touch, sent the way a finger does it. */
async function touch(page, paths, steps = 12) {
  const cdp = await page.context().newCDPSession(page);
  const at = (i) => paths.map(({ from, to }, id) => ({ id, x: from[0] + ((to[0] - from[0]) * i) / steps, y: from[1] + ((to[1] - from[1]) * i) / steps }));
  try {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
    for (let i = 1; i <= steps; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(i) });
      await sleep(16);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await cdp.detach().catch(() => {});
  }
}

const search = async (page, text) => {
  const wanted = String(text).toLowerCase();
  return (await readScreen(page)).filter((t) => t.text.toLowerCase().includes(wanted));
};

async function locate(round, act) {
  if (act.x !== undefined) return { at: numbers(act.x, act.y) };
  if (act.selector) {
    if (!round.open) throw new Error("you see only the screen: click {text} or {x, y}");
    const element = round.page.locator(act.selector).first();
    await element.scrollIntoViewIfNeeded({ timeout: 5000 });
    const box = await element.boundingBox();
    if (!box) throw new Error(`not on the screen: ${act.selector}`);
    return { at: [box.x + box.width / 2, box.y + box.height / 2] };
  }
  need(act, "text");
  const hits = await search(round.page, act.text);
  if (!hits.length) throw new Error(`the screen does not show "${act.text}"`);
  const exact = hits.filter((h) => h.text.toLowerCase() === String(act.text).toLowerCase());
  const fit = exact.length ? exact : hits;
  // The program does not choose for the tester: a person sees both places and decides.
  if (fit.length > 1) throw new Error(`"${act.text}" stands in ${fit.length} places: look, and click one by x, y: ${fit.slice(0, 8).map((h) => `"${h.text.slice(0, 40)}" ${h.x},${h.y}`).join("; ")}`);
  return { at: [fit[0].x, fit[0].y], text: fit[0].text.slice(0, 80) };
}

async function press(round, at, act = {}) {
  if (!round.touch) return round.page.mouse.click(...at, { button: act.button ?? "left", clickCount: act.count ?? 1 });
  for (let i = 0; i < (act.count ?? 1); i++) await round.page.touchscreen.tap(...at);
}

const onlyMouse = (round, act) => {
  if (round.touch) throw new Error(`${act.a} needs a mouse; you have a ${round.device}: tap (click), swipe, pinch`);
};
const onlyFingers = (round, act) => {
  if (!round.touch) throw new Error(`${act.a} needs fingers; you have a mouse: click, drag, wheel`);
};

export const ACTIONS = {
  look: async () => ({}),
  async click(round, act) {
    const { at, ...told } = await locate(round, act);
    await press(round, at, act);
    return { clicked: at.map(Math.round), ...told };
  },
  async move(round, act) {
    onlyMouse(round, act);
    const { at } = await locate(round, act);
    await round.page.mouse.move(...at, { steps: 5 });
    await sleep(500);
    const tooltip = await round.page.evaluate(tooltipAt, at);
    return tooltip ? { tooltip } : {};
  },
  async drag(round, act) {
    need(act, "from", "to");
    const [from, to] = [numbers(...act.from), numbers(...act.to)];
    if (round.touch) return touch(round.page, [{ from, to }], act.steps).then(() => ({}));
    await round.page.mouse.move(...from);
    await round.page.mouse.down();
    await round.page.mouse.move(...to, { steps: act.steps ?? 15 });
    await round.page.mouse.up();
    return {};
  },
  async wheel(round, act) {
    onlyMouse(round, act);
    const { width, height } = round.page.viewportSize();
    await round.page.mouse.move(...numbers(act.x ?? width / 2, act.y ?? height / 2));
    await round.page.mouse.wheel(act.dx ?? 0, act.dy ?? 300);
    return {};
  },
  async swipe(round, act) {
    onlyFingers(round, act);
    const { width, height } = round.page.viewportSize();
    const by = { up: [0, -0.5], down: [0, 0.5], left: [-0.6, 0], right: [0.6, 0] }[act.to];
    if (!by) throw new Error("swipe needs to: up, down, left or right (the way the finger goes)");
    const [x, y] = numbers(act.x ?? width / 2, act.y ?? height / 2);
    await touch(round.page, [{ from: [x - (by[0] * width) / 2, y - (by[1] * height) / 2], to: [x + (by[0] * width) / 2, y + (by[1] * height) / 2] }]);
    return {};
  },
  async pinch(round, act) {
    onlyFingers(round, act);
    need(act, "x", "y", "scale");
    const [x, y, scale] = numbers(act.x, act.y, act.scale);
    if (scale <= 0) throw new Error("scale is above 1 to make bigger, below 1 to make smaller");
    const [near, far] = [30, Math.min(30 * Math.max(scale, 1 / scale), 170)];
    const [a, b] = scale > 1 ? [near, far] : [far, near];
    await touch(round.page, [{ from: [x - a, y], to: [x - b, y] }, { from: [x + a, y], to: [x + b, y] }]);
    return {};
  },
  async type(round, act) {
    need(act, "text");
    await round.page.keyboard.type(String(act.text), { delay: 20 });
    return {};
  },
  async key(round, act) {
    need(act, "key");
    await round.page.keyboard.press(String(act.key));
    return {};
  },
  async upload(round, act) {
    if (!(act.file || (round.open && act.path)) || !act.click) throw new Error('upload needs file and click: {"a":"upload","file":"plan.pdf","click":{"text":"Add a file"}}');
    if (act.path && !round.open) throw new Error("you see only the screen");
    const names = round.files ? readdirSync(round.files) : [];
    // Only the names of the folder count, so a path never leads out of it.
    if (!act.path && !names.includes(act.file)) throw new Error(`you have ${names.length ? `these files: ${names.join(", ")}` : "no files"}`);
    const { at } = await locate(round, act.click);
    const [chooser] = await Promise.all([
      round.page.waitForEvent("filechooser", { timeout: 8000 }).catch(() => {
        throw new Error("no window to choose a file opened");
      }),
      press(round, at),
    ]);
    await chooser.setFiles(act.path ? resolve(act.path) : join(round.files, act.file));
    return { chosen: act.file ?? act.path };
  },
  async wait(round, act) {
    await sleep(Math.min(act.ms ?? 1000, 30_000));
    return {};
  },
  async waitFor(round, act) {
    need(act, "text");
    const end = Date.now() + Math.min(act.ms ?? 15_000, 60_000);
    do {
      if ((await search(round.page, act.text)).length) return { appeared: true };
      await sleep(250);
    } while (Date.now() < end);
    return { appeared: false };
  },
  async find(round, act) {
    need(act, "text");
    return { seen: (await search(round.page, act.text)).slice(0, 25).map((h) => ({ ...h, text: h.text.slice(0, 120) })) };
  },
  async text(round) {
    const all = (await readScreen(round.page)).map((t) => t.text).join("\n");
    return { text: all.length > 8000 ? `${all.slice(0, 8000)}\n(and more)` : all };
  },
  async goto(round, act) {
    const url = new URL(act.address ?? "/", round.page.url().startsWith("http") ? round.page.url() : round.origin);
    if (!round.origins.has(url.origin)) throw new Error(`you test ${round.origin}, not ${url.origin}`);
    await round.page.goto(url.href, { waitUntil: "domcontentloaded" });
    return {};
  },
  async back(round) {
    await round.page.goBack({ waitUntil: "domcontentloaded" });
    return {};
  },
  async forward(round) {
    await round.page.goForward({ waitUntil: "domcontentloaded" });
    return {};
  },
  async reload(round) {
    await round.page.reload({ waitUntil: "domcontentloaded" });
    return {};
  },
  async tab(round, act) {
    const pages = round.context.pages();
    if (act.close) {
      if (pages.length === 1) throw new Error("this is the only tab");
      await round.page.close();
    } else if (act.n !== undefined) {
      if (!pages[act.n - 1]) throw new Error(`there are ${pages.length} tabs`);
      round.page = pages[act.n - 1];
      await round.page.bringToFront();
    }
    return { tabs: await Promise.all(round.context.pages().map(async (p, i) => `${i + 1}${p === round.page ? " (open)" : ""}: ${await p.title()}`)) };
  },
  async resize(round, act) {
    onlyMouse(round, act);
    const [width, height] = numbers(act.width, act.height);
    await round.page.setViewportSize({ width, height });
    return {};
  },
  // For experts and developers only (start --open).
  async eval(round, act) {
    if (!round.open) throw new Error("you see only the screen");
    return { value: await round.page.evaluate(act.js) };
  },
  async errors(round) {
    if (!round.open) throw new Error("you see only the screen");
    return { errors: round.errors };
  },
};

const RESULTS = ["yes", "partly", "no"];
export const WEIGHTS = ["stopped me", "slowed me", "annoyed me"];
export const NOTES = ["story", "word", "good", "compare"];
const oneOf = (value, list, name) => {
  if (!list.includes(value)) throw new Error(`${name} is one of: ${list.join(", ")}`);
};

/** What the tester reports. It is checked at once, so a finding without a picture never gets into the report. */
export const REPORTS = {
  async task(round, act) {
    if (!round.role?.tasks[act.n - 1]) throw new Error(`there are ${round.role?.tasks.length ?? 0} tasks`);
    round.task = act.n;
    return { started: act.n };
  },
  async done(round, act) {
    if (!round.task) throw new Error('say first which task you work on: {"a":"task","n":1}');
    oneOf(act.result, RESULTS, "result");
    if (act.result !== "yes") need(act, "why");
    const entry = { task: round.task, result: act.result, why: act.why };
    const { proof } = round.role.tasks[round.task - 1];
    if (proof) entry.proof = await Promise.resolve(proof(round.page, round.made)).then(Boolean, (e) => `the check broke: ${e.message.split("\n")[0]}`);
    round.task = null;
    return { written: true, entry };
  },
  async finding(round, act) {
    need(act, "what", "where", "expected", "happened", "shot", "weight");
    oneOf(act.weight, WEIGHTS, "weight");
    const shot = basename(String(act.shot)).replace(/\.png$/, "");
    if (!existsSync(resolve(round.shots, `${shot}.png`))) throw new Error(`there is no picture ${shot}`);
    const { what, where, expected, happened, weight } = act;
    return { written: true, entry: { what, where, expected, happened, weight, shot, task: act.task ?? round.task ?? undefined } };
  },
  async note(round, act) {
    need(act, "text");
    oneOf(act.about, NOTES, "about");
    return { written: true, entry: { about: act.about, text: act.text } };
  },
};
