// Holds the browser of one tester between the calls and does what the calls ask. Started by tester.mjs; one process per tester.
import { appendFileSync, mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { basename, join, resolve } from "node:path";
import { chromium } from "playwright";
import { serve } from "../accessibility/server.mjs";
import { ACTIONS, REPORTS } from "./actions.mjs";
import { DEVICES, readSettings, roleOf, taskOf } from "./settings.mjs";

const IDLE = 60 * 60 * 1000;
const STEPS = 300;
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
/** The frame of a request; null for the first request of a new tab, which has none yet. */
const frameOf = (request) => {
  try {
    return request.frame();
  } catch {
    return null;
  }
};
const line = (error) => String(error?.message ?? error).split("\n")[0].slice(0, 300);

export class Round {
  constructor({ dir, config, role, origin, open }) {
    Object.assign(this, { dir, config, origin, open });
    this.role = role && { ...role, tasks: role.tasks.map(taskOf) };
    this.device = role?.device ?? "computer";
    this.touch = Boolean(DEVICES[this.device].hasTouch);
    this.shots = join(dir, "shots");
    this.files = config.files ? resolve(config.files) : null;
    this.origins = new Set([new URL(origin).origin, ...(config.origins ?? [])]);
    this.live = !LOCAL.test(new URL(origin).hostname);
    Object.assign(this, { box: null, task: null, notices: [], errors: [], steps: 0, shot: 0 });
    mkdirSync(this.shots, { recursive: true });
  }

  log(entry) {
    appendFileSync(join(this.dir, "log.jsonl"), JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n");
  }

  /** Something the tester could not know; it stands apart in the report. */
  behind(kind, text) {
    this.errors.push(`${kind}: ${text}`);
    this.log({ behind: kind, text });
  }

  async start() {
    const args = ["--enable-unsafe-swiftshader"]; // three dimensions without a graphics card
    if (process.env.TESTERS_HOSTS) args.push(`--host-resolver-rules=${process.env.TESTERS_HOSTS}`); // the own tests of the lab
    this.browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args });
    this.context = await this.browser.newContext({
      ...DEVICES[this.device],
      locale: this.role?.language,
      timezoneId: this.role?.timezone,
      serviceWorkers: "block", // their requests would pass by the rules below
      ...this.config.context,
    });
    this.context.setDefaultTimeout(20_000);
    await this.context.addInitScript({ path: join(import.meta.dirname, "select.js") });
    await this.prepare();
    await this.context.route("**/*", (route) => this.judge(route));
    this.context.on("page", (page) => {
      if (this.unwanted) {
        this.unwanted = false;
        return page.close().catch(() => {});
      }
      this.watch(page);
      this.page = page;
      this.notices.push("a new tab opened, and you are on it");
    });
    this.page = await this.context.newPage();
    this.notices = [];
    await this.page.goto(new URL(this.role?.start ?? this.config.start ?? "/", this.origin).href, { waitUntil: "domcontentloaded" });
    await this.settle();
  }

  /** Stored values and the preparation of the product, before the tester sees anything. */
  async prepare() {
    const { init, setup } = this.config;
    if (!init && !setup) return;
    const page = await this.context.newPage();
    if (init) {
      const blank = `${this.origin}/__testers`;
      await page.route(blank, (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
      await page.goto(blank);
      await page.evaluate((entries) => entries.forEach(([k, v]) => localStorage.setItem(k, v)), Object.entries(init));
    }
    if (setup) this.made = await setup({ page, context: this.context, origin: this.origin });
    await page.close();
  }

  /** Keeps the tester on the product, and keeps a live site as it is. */
  async judge(route) {
    const request = route.request();
    const url = new URL(request.url());
    if (!/^https?:$/.test(url.protocol)) return route.continue();
    const frame = frameOf(request);
    const main = request.isNavigationRequest() && !frame?.parentFrame();
    if (main && !this.origins.has(url.origin)) {
      this.notices.push(`that leads to another website (${url.host}); you test only this one`);
      // Answered with "nothing new", the browser stays where it is; a tab opened only for this closes.
      this.unwanted = !frame;
      await route.fulfill({ status: 204 });
      if (frame?.page().url() === "about:blank" && this.context.pages().length > 1) await frame.page().close();
      return;
    }
    const own = this.origins.has(url.origin);
    if (!/^(GET|HEAD|OPTIONS)$/.test(request.method()) && (this.live || !own) && !(this.config.writes ?? []).some((start) => (own ? url.pathname : url.href).startsWith(start))) {
      this.behind("not sent", `${request.method()} ${url.origin}${url.pathname}`);
      return route.abort("blockedbyclient");
    }
    return route.continue();
  }

  watch(page) {
    page.on("pageerror", (e) => this.behind("error of the page", line(e)));
    page.on("console", (m) => m.type() === "error" && !m.text().includes("ERR_BLOCKED_BY_CLIENT") && this.behind("message of the page", line(m.text())));
    page.on("response", (r) => r.status() >= 400 && this.behind(`HTTP ${r.status()}`, r.url().slice(0, 300)));
    page.on("requestfailed", (r) => !/ERR_(ABORTED|BLOCKED_BY_CLIENT)/.test(r.failure()?.errorText ?? "") && this.behind("no answer", `${r.url().slice(0, 200)} ${r.failure()?.errorText}`));
    page.on("crash", () => this.behind("the page crashed", page.url()));
    page.on("dialog", (dialog) => {
      this.box = dialog;
      this.boxOpened?.();
    });
    page.on("download", async (download) => {
      const name = basename(download.suggestedFilename());
      this.notices.push(`the browser saved a file: ${name}`);
      await download.saveAs(join(this.dir, "downloads", name)).catch((e) => this.behind("file not saved", line(e)));
    });
    page.on("close", () => {
      if (this.page !== page) return;
      this.page = this.context.pages().at(-1);
      this.notices.push("the tab closed");
    });
    // A redirect passes by the rule for addresses, so the tester is brought back from it.
    page.on("request", (request) => {
      if (!request.redirectedFrom() || !request.isNavigationRequest() || frameOf(request) !== page.mainFrame()) return;
      const url = new URL(request.url());
      if (this.origins.has(url.origin)) return;
      this.notices.push(`that led to another website (${url.host}); you test only this one`);
      page.goto(new URL("/", this.origin).href).catch(() => {});
    });
  }

  /** Until the page is quiet, but not longer than a person would wait before looking. */
  async settle() {
    await sleep(300);
    await this.page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
  }

  async picture() {
    const name = String(++this.shot).padStart(3, "0");
    await this.page.screenshot({ path: join(this.shots, `${name}.png`), scale: "css", animations: "allow", caret: "initial" });
    return name;
  }

  async one(act) {
    if (act.a === "answer") {
      if (!this.box) throw new Error("no box is open");
      const box = this.box;
      this.box = null;
      await (act.yes ? box.accept(act.text === undefined ? undefined : String(act.text)) : box.dismiss());
      await this.pending?.catch(() => {});
      this.pending = null;
      return {};
    }
    if (this.box) throw new Error('answer the box first: {"a":"answer","yes":true}');
    const work = ACTIONS[act.a](this, act);
    // A box of the browser holds the page still, and with it the action that opened it.
    const opened = new Promise((done) => (this.boxOpened = done)).then(() => {
      this.pending = work;
      work.catch(() => {});
      return {};
    });
    const told = await Promise.race([work, opened]);
    if (!this.box) await this.settle();
    return told;
  }

  /** Does the actions one after the other, stops at the first that fails, and shows the screen. */
  async do(acts) {
    const results = [];
    let used = false;
    for (const act of acts) {
      const known = act && typeof act === "object" && (Object.hasOwn(ACTIONS, act.a) || Object.hasOwn(REPORTS, act.a) || act.a === "answer");
      const report = known && Object.hasOwn(REPORTS, act.a);
      const entry = { task: this.task ?? undefined, act };
      try {
        if (!known) throw new Error(`unknown action ${act?.a}; your brief lists them`);
        if (report) {
          const { entry: made, ...told } = await REPORTS[act.a](this, act);
          if (made) this.log({ report: act.a, ...made });
          results.push({ a: act.a, ...told });
          continue;
        }
        if (!this.open && this.steps >= (this.config.steps ?? STEPS)) throw new Error("the time of this test is over: finish your report now (done, finding, note)");
        this.steps++;
        used = true;
        results.push({ a: act.a, ...(await this.one(act)) });
        this.log(entry);
      } catch (error) {
        results.push({ a: act?.a, error: line(error) });
        this.log({ ...entry, error: line(error) });
        break;
      }
    }
    const told = { results };
    if (used && !this.box) {
      told.look = join(this.shots, `${await this.picture()}.png`);
      told.address = this.page.url();
      this.log({ shot: told.look, address: told.address });
    }
    if (this.box) told.box = { kind: this.box.type(), says: this.box.message(), answer: '{"a":"answer","yes":true} or false; "text" for what you type into it' };
    if (this.notices.length) told.notices = this.notices.splice(0);
    return told;
  }
}

/** Runs in its own process: tester.mjs forks it and waits for the first message. */
async function keep({ dir, settings, origin, role: roleId, open, root, anyVersion }) {
  const config = await readSettings(settings, { anyVersion });
  const role = roleId ? roleOf(config, roleId) : null;
  const site = origin ? null : await serve({ ...config, root });
  const round = new Round({ dir, config, role, origin: origin || site.origin, open });
  const end = async () => {
    await round.browser?.close().catch(() => {});
    process.exit(0);
  };
  process.on("SIGTERM", end);
  process.on("unhandledRejection", (error) => round.behind("fault of the test browser", line(error)));
  await round.start();
  let timer = setTimeout(end, IDLE);
  let queue = Promise.resolve();
  const server = createServer({ allowHalfOpen: true }, (socket) => {
    let text = "";
    socket.on("error", () => {});
    socket.on("data", (part) => (text += part));
    socket.on("end", () => {
      clearTimeout(timer);
      if (text === '"close"') return end();
      queue = queue
        .then(() => round.do([].concat(JSON.parse(text))))
        .catch((error) => ({ error: line(error) }))
        .then((told) => {
          socket.end(JSON.stringify(told, null, 1));
          timer = setTimeout(end, IDLE);
        });
    });
  });
  await new Promise((done, fail) => server.once("error", fail).listen(join(dir, "socket"), done));
  return { origin: round.origin };
}

if (process.send && process.argv[2] === "keep") {
  process.once("message", (message) =>
    keep(message).then(
      (ready) => process.send({ ready }, () => process.disconnect()),
      (error) => process.send({ error: error.message }, () => process.exit(1)),
    ),
  );
}
