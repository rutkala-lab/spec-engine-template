// The steps. Each does one thing, or reads one value and compares it. `run` gives nothing when all is well, else
// { expected, found }; an error counts as not done.
import { execFile } from "node:child_process";
import { isDeepStrictEqual } from "node:util";

const ROLES = "alert button cell checkbox combobox dialog group heading img link list listitem menu menuitem navigation option radio region row spinbutton status switch tab tabpanel table textbox".split(" ");
/** What holds other things is found by a text in it; everything else by its whole name. */
const HOLDERS = "alert cell dialog group list listitem menu navigation region row status tabpanel table".split(" ");
const CONTROLS = "button link tab checkbox radio switch menuitem option combobox textbox spinbutton".split(" ");
const FIELDS = "checkbox combobox listbox radio spinbutton textbox".split(" ");
const PATIENCE = 5000;

const plain = (text) => String(text ?? "").replace(/[\s\u00a0\u202f]+/g, " ").trim();

/** What went wrong, without the names of the driver's functions and the places in its files. */
export const wordsOf = (error) => String(error?.message ?? error).replace(/\u001b\[\d+m/g, "").split("\n").filter((line) => line.trim() && !/^\s+at /.test(line)).slice(0, 3).join(" ").replace(/^(page|locator)\.\w+: (Error: )?/, "").slice(0, 500);

/** Finds what a text names: `button Save`, `field Width`, `@test-id`, `css .x`, `text …`; ` >> ` goes inside, `nth 2` counts. */
export function find(page, target) {
  let at = page;
  for (const part of target.split(" >> ")) {
    const [, word, rest = ""] = /^(\S+)(?: ([\s\S]*))?$/.exec(part) ?? [];
    if (!word) throw new Error(`names nothing: ${JSON.stringify(target)}`);
    if (part.startsWith("@")) at = at.getByTestId(part.slice(1));
    else if (word === "css") at = at.locator(rest);
    else if (word === "nth") at = at.nth(Number(rest) - 1);
    // A label written around its list also holds the words of the list; the name of the list itself does not.
    else if (word === "field") at = FIELDS.map((role) => at.getByRole(role, { name: rest, exact: true })).reduce((a, b) => a.or(b), at.getByLabel(rest, { exact: true }));
    else if (word === "text") at = at.getByText(rest, { exact: true });
    else if (HOLDERS.includes(word)) at = rest ? at.getByRole(word).filter({ hasText: rest }) : at.getByRole(word);
    else if (ROLES.includes(word)) at = rest ? at.getByRole(word, { name: rest, exact: true }) : at.getByRole(word);
    else at = CONTROLS.map((role) => at.getByRole(role, { name: part, exact: true })).reduce((a, b) => a.or(b));
  }
  return at;
}

/** A text such as `{plan}` is the kept value itself; inside a longer text it is written into it. */
function filled(value, kept) {
  if (typeof value === "string") {
    const whole = /^\{(\w+)\}$/.exec(value)?.[1];
    if (whole && kept.has(whole)) return kept.get(whole);
    return value.replace(/\{(\w+)\}/g, (all, name) => (kept.has(name) ? String(kept.get(name)) : all));
  }
  if (Array.isArray(value)) return value.map((v) => filled(v, kept));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, filled(v, kept)]));
  return value;
}

export const compared = ["is", "not", "has", "lacks", "matches", "min", "max"];
const data = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

function fits(step, found, kept) {
  const want = (name) => data(filled(step[name], kept));
  const holds = (whole, part) => (typeof whole === "string" ? whole.includes(plain(part)) : Array.isArray(whole) ? whole.some((v) => isDeepStrictEqual(v, part)) : Boolean(whole) && typeof part === "object" && Object.entries(part).every(([k, v]) => isDeepStrictEqual(whole[k], v)));
  const amount = typeof found === "number" ? found : typeof found === "string" && /\d/.test(found) ? Number(found.replace(",", ".").replace(/[^\d.-]/g, "")) : NaN;
  return (
    (!("is" in step) || isDeepStrictEqual(found, want("is"))) &&
    (!("not" in step) || !isDeepStrictEqual(found, want("not"))) &&
    (!("has" in step) || holds(found, want("has"))) &&
    (!("lacks" in step) || (found !== undefined && !holds(found, want("lacks")))) &&
    (!("matches" in step) || (typeof found === "string" && new RegExp(step.matches, "u").test(found))) &&
    (!("min" in step) || amount >= want("min")) &&
    (!("max" in step) || amount <= want("max"))
  );
}

/** Reads until the value is the wanted one, at most five seconds. */
async function until(read, good) {
  const end = Date.now() + PATIENCE;
  for (;;) {
    let found;
    let fault;
    try {
      found = await read();
      if (good(found)) return { found, good: true };
    } catch (error) {
      fault = error;
    }
    if (Date.now() > end) {
      if (fault) throw fault;
      return { found, good: false };
    }
    await new Promise((done) => setTimeout(done, 50));
  }
}

/** A step that reads a value. `keep` stores it for later steps under a name. */
const reads = (read, options = []) => ({
  value: true,
  options,
  async run(visit, step) {
    const asks = compared.some((c) => c in step);
    if (!asks && !step.keep) throw new Error(`says neither what is expected (${compared.join(", ")}) nor \`keep\``);
    const { found, good } = await until(async () => data(await read(visit, step)), (v) => (asks ? fits(step, v, visit.kept) : v !== undefined));
    if (!good) return { expected: Object.fromEntries(compared.filter((c) => c in step).map((c) => [c, data(filled(step[c], visit.kept))])), found: found === undefined ? "nothing" : found };
    if (step.keep) visit.kept.set(step.keep, found);
  },
});

/** Exactly one element, or an error that says how many there are and what the page shows. */
async function one(visit, target) {
  const page = await visit.page();
  const at = find(page, filled(target, visit.kept)).filter({ visible: true });
  const { found } = await until(() => at.count(), (n) => n === 1);
  if (found === 1) return at;
  const seen = plain(await page.locator("body").innerText()).slice(0, 300);
  throw new Error(`${found ? `${found} times on the page` : "not on the page"}: ${target}. The page says: ${seen}`);
}
const now = async (visit, target) => {
  const all = find(await visit.page(), filled(target, visit.kept)).filter({ visible: true });
  const n = await all.count();
  if (n !== 1) throw new Error(`${n ? `${n} times on the page` : "not on the page"}: ${target}`);
  return all;
};

/** `at` is a place inside the element: [120, 40] in pixels or ["30%", "60%"] of its size. */
async function placed(step, element) {
  const how = step.with ? { modifiers: [].concat(step.with) } : {};
  if (!step.at) return how;
  const { width, height } = await element.boundingBox();
  const [x, y] = [width, height].map((size, i) => (String(step.at[i]).endsWith("%") ? (size * parseFloat(step.at[i])) / 100 : step.at[i]));
  return { ...how, position: { x, y } };
}

/** All that fit and are drawn, as soon as there is one; each with what `look` finds out about it. */
async function each(visit, target, look) {
  const all = find(await visit.page(), filled(target, visit.kept)).filter({ visible: true });
  if (!(await all.count())) throw new Error(`not on the page: ${target}`);
  return all.evaluateAll(look);
}

/** In the page: the names of what a person cannot bring under a finger, or, with `still`, does not see without scrolling. */
const hiddenFrom = (elements, still) => {
  const name = (e) => (e.getAttribute("aria-label") || e.textContent || e.title || e.tagName).trim().slice(0, 40);
  const free = (e) => {
    const r = e.getBoundingClientRect();
    if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) return false;
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return e.contains(top);
  };
  // scrollIntoView also moves what a person cannot scroll (overflow: hidden), so the way there is looked at first.
  const moves = (e) => {
    const r = e.getBoundingClientRect();
    for (let p = e.parentElement; p; p = p.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(p);
      const root = p === document.documentElement || p === document.body;
      const box = root ? { left: 0, top: 0, right: innerWidth, bottom: innerHeight } : p.getBoundingClientRect();
      const across = r.left < box.left - 1 || r.right > box.right + 1;
      const down = r.top < box.top - 1 || r.bottom > box.bottom + 1;
      if (across && /auto|scroll/.test(overflowX)) return true;
      if (down && /auto|scroll/.test(overflowY)) return true;
      if ((across && /hidden|clip/.test(overflowX)) || (down && /hidden|clip/.test(overflowY))) return false;
    }
    const page = document.scrollingElement;
    return page.scrollHeight > page.clientHeight || page.scrollWidth > page.clientWidth;
  };
  return elements.filter((e) => {
    if (free(e)) return false;
    if (still || !moves(e)) return true;
    e.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    return !free(e);
  }).map(name);
};
const within = (still) => ({
  async run(visit, step) {
    const target = step[still ? "visible" : "reach"];
    const page = await visit.page();
    const { found, good } = await until(async () => {
      const all = find(page, filled(target, visit.kept)).filter({ visible: true });
      if (!(await all.count())) throw new Error(`not on the page: ${target}`);
      return all.evaluateAll(hiddenFrom, still);
    }, (names) => !names.length);
    if (!good) return { expected: still ? "all of it on the screen" : "each can be scrolled to and pressed", found: `not so: ${found.join(", ")}` };
  },
});

/**
 * Calls a function of the product in the page, so the page and the call share what is in memory. A kept object, such as a
 * tool with functions of its own, stays in the page; its name in braces stands for it.
 */
async function call(visit, step) {
  const [path, name] = step.call.split(" ");
  const page = await visit.page();
  const own = /^\{(\w+)\}\.(\w+)$/.exec(step.call);
  if (!own && !name) throw new Error('call names a file and what it exports: "app/src/x.ts name", or a function of a kept object: "{tool}.name"');
  const address = own ? null : visit.address(path);
  return page.evaluate(
    async ({ address, name, own, given, kept, keep }) => {
      const held = (globalThis.__steps ??= {});
      const fill = (v) => {
        const whole = typeof v === "string" && /^\{(\w+)\}$/.exec(v)?.[1];
        if (whole && whole in held) return held[whole];
        if (whole && whole in kept) return kept[whole];
        if (Array.isArray(v)) return v.map(fill);
        return v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)])) : v;
      };
      const args = given.map(fill);
      let result;
      if (own) {
        const [, object, member] = own;
        if (!(object in held)) throw new Error(`nothing is kept as ${object} in this page`);
        if (typeof held[object][member] !== "function") throw new Error(`${object} has no function ${member}`);
        result = await held[object][member](...args);
      } else {
        const module = await import(address);
        if (!(name in module)) throw new Error(`the file has no ${name}`);
        result = typeof module[name] === "function" ? await module[name](...args) : module[name];
      }
      if (keep) held[keep] = result;
      try {
        return result === undefined ? { nothing: true } : { value: JSON.parse(JSON.stringify(result)) };
      } catch {
        return { value: "(cannot be written down)" };
      }
    },
    { address, name, own: own && [...own], given: step.with ?? [], kept: Object.fromEntries(visit.kept), keep: step.keep },
  );
}

export const VERBS = {
  // To begin with
  start: {
    options: ["screen", "language", "clock", "stored", "answers"],
    run: (visit, { start, ...how }) => visit.open(filled(start, visit.kept), filled(how, visit.kept)),
  },
  /** One component alone: `mount: "app/src/x.tsx Name", with: { its properties }`. */
  mount: {
    options: ["with"],
    async run(visit, step) {
      const [path, name] = step.mount.split(" ");
      const address = visit.address(path);
      await (await visit.page()).evaluate(
        async ({ address, name, mount, props }) => {
          const part = (await import(address))[name];
          if (!part) throw new Error(`the file has no ${name}`);
          (await import(mount)).show(part, props);
        },
        { address, name, mount: visit.mountAddress, props: filled(step.with ?? {}, visit.kept) },
      );
    },
  },
  // To do
  /** A tap on a touch screen, else a click. */
  press: {
    options: ["at", "with"],
    async run(visit, step) {
      const element = await one(visit, step.press);
      await element[visit.touch ? "tap" : "click"](await placed(step, element));
    },
  },
  /** Into a field it takes the place of what stood there; without `into` it goes where the cursor is. */
  type: {
    options: ["into"],
    async run(visit, step) {
      const page = await visit.page();
      if (step.into) await (await one(visit, step.into)).fill("");
      await page.keyboard.type(String(filled(step.type, visit.kept)));
    },
  },
  keys: { run: async (visit, step) => { for (const key of step.keys.split(" ")) await (await visit.page()).keyboard.press(key); } },
  choose: { options: ["in"], run: async (visit, step) => void (await (await one(visit, step.in)).selectOption({ label: step.choose })) },
  reload: { run: async (visit) => void (await (await visit.page()).reload({ waitUntil: "load" })) },
  // To expect
  /** A text that can be read anywhere on the page, or inside `in`. */
  see: {
    options: ["in"],
    async run(visit, step) {
      const page = await visit.page();
      const want = plain(filled(step.see, visit.kept));
      const { found, good } = await until(async () => plain(await (step.in ? await now(visit, step.in) : page.locator("body")).innerText()), (text) => text.includes(want));
      if (!good) return { expected: want, found };
    },
  },
  /**
   * Neither this element nor, for `gone: "text …"`, this text is there. A page that has not drawn anything yet also lacks it,
   * so there has to be something on the page, and it stays away for half a second.
   */
  gone: {
    async run(visit, step) {
      const page = await visit.page();
      let since;
      const { found, good } = await until(async () => {
        const n = await find(page, filled(step.gone, visit.kept)).filter({ visible: true }).count();
        const drawn = plain(await page.locator("body").innerText()) !== "";
        since = n === 0 && drawn ? (since ?? Date.now()) : undefined;
        return drawn ? n : "an empty page";
      }, () => since !== undefined && Date.now() - since > 500);
      if (!good) return { expected: 0, found };
    },
  },
  count: reads(async (visit, step) => find(await visit.page(), filled(step.count, visit.kept)).filter({ visible: true }).count()),
  text: reads(async (visit, step) => plain(await (await now(visit, step.text)).innerText())),
  /** The texts of all that fit, in their order. */
  texts: reads(async (visit, step) => (await find(await visit.page(), filled(step.texts, visit.kept)).filter({ visible: true }).allInnerTexts()).map(plain)),
  value: reads(async (visit, step) => (await now(visit, step.value)).inputValue()),
  /** What a list to choose from offers, in its order. */
  choices: reads(async (visit, step) => (await now(visit, step.choices)).evaluate((e) => [...e.options].map((o) => o.label.trim()))),
  attribute: reads(async (visit, step) => find(await visit.page(), step.of).evaluate((e, n) => e.getAttribute(n), step.attribute), ["of"]),
  stored: reads(async (visit, step) => (await visit.page()).evaluate((k) => localStorage.getItem(k), step.stored)),
  address: reads(async (visit) => { const { pathname, search, hash } = new URL((await visit.page()).url()); return pathname + search + hash; }),
  /** Each one that fits can be brought onto the screen and lies free there, so that a finger reaches it. */
  reach: within(false),
  /** Each one that fits is on the screen without scrolling, and nothing covers it. */
  visible: within(true),
  /** The height in pixels of the lowest one that fits, and the width of the narrowest. */
  height: reads((visit, step) => each(visit, step.height, (all) => Math.min(...all.map((e) => Math.round(e.getBoundingClientRect().height))))),
  width: reads((visit, step) => each(visit, step.width, (all) => Math.min(...all.map((e) => Math.round(e.getBoundingClientRect().width))))),
  /** In how many rows they stand: two are in one row when the middle of one lies beside the other. */
  rows: reads((visit, step) => each(visit, step.rows, (all) => {
    const rows = [];
    for (const r of all.map((e) => e.getBoundingClientRect()).sort((a, b) => a.top - b.top)) if (!rows.some((o) => r.top + r.height / 2 < o.bottom)) rows.push(r);
    return rows.length;
  })),
  /** A program of the product, started in its root without a shell: `run: "node app/scripts/x.mjs a b"`. */
  run: {
    value: true,
    options: ["exit"],
    async run(visit, step) {
      const [program, ...given] = String(filled(step.run, visit.kept)).split(" ");
      const { status, stdout, stderr } = await new Promise((done, stop) => {
        const child = execFile(program, given, { cwd: visit.root, timeout: 60_000, maxBuffer: 1 << 26 }, (error, stdout, stderr) => (typeof error?.code === "string" || error?.killed ? stop(error) : done({ status: child.exitCode, stdout, stderr })));
      });
      const wanted = step.exit ?? 0;
      const found = plain(stdout);
      if (status !== wanted) return { expected: `exit ${wanted}`, found: `exit ${status}: ${(found || plain(stderr)).slice(0, 400)}` };
      if (!fits(step, found, visit.kept)) return { expected: Object.fromEntries(compared.filter((c) => c in step).map((c) => [c, step[c]])), found };
      if (step.keep) visit.kept.set(step.keep, found);
    },
  },
  /** Called once, never again while waiting: a call may change something. */
  call: {
    value: true,
    options: ["with", "throws"],
    async run(visit, step) {
      let answer;
      try {
        answer = await call(visit, step);
      } catch (error) {
        if (!("throws" in step)) throw error;
        const found = plain(wordsOf(error));
        return found.includes(step.throws) ? undefined : { expected: step.throws, found };
      }
      if ("throws" in step) return { expected: `an error: ${step.throws}`, found: "no error" };
      const found = answer.nothing ? undefined : answer.value;
      if (!fits(step, found, visit.kept)) return { expected: Object.fromEntries(compared.filter((c) => c in step).map((c) => [c, data(filled(step[c], visit.kept))])), found: found === undefined ? "nothing" : found };
      if (step.keep) visit.kept.set(step.keep, found);
    },
  },
};

export function verbOf(step) {
  const named = Object.keys(step ?? {}).filter((k) => k in VERBS);
  // `start` has an option that is a step of its own as well: stored.
  const main = named.filter((k) => named.every((other) => other === k || VERBS[k].options?.includes(other)));
  return main.length === 1 ? main[0] : undefined;
}

/** Does this step say what is there, not only what is missing or what is done? */
export const isPositive = (step) => ["see", "reach", "visible", "run"].includes(verbOf(step)) || "throws" in (step ?? {}) || (VERBS[verbOf(step)]?.value && ["is", "has", "matches", "min", "max"].some((c) => c in step));
