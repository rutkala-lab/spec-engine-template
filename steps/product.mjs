// The product of a check: its application served by Vite from the source files, and a browser that reaches nothing else.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";

export const SCREENS = {
  computer: { viewport: { width: 1440, height: 900 } },
  tablet: { viewport: { width: 1180, height: 820 }, isMobile: true, hasTouch: true },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
};
const BLANK = "/__steps/blank";
const MOUNT = "/__steps/mount.js";

/** Serves an empty page of the application's address, and the program that shows one component. */
const extras = (app, root) => ({
  name: "steps",
  enforce: "pre",
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      if (request.url !== BLANK) return next();
      response.setHeader("content-type", "text/html");
      response.end('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>steps</title></head><body><div id="root"></div></body></html>');
    });
  },
  async resolveId(name, from) {
    if (name === MOUNT) return `\0${MOUNT}`;
    // A helper beside the checks lies outside the application and still uses its packages.
    if (!/^[./\0]/.test(name) && from && (from.startsWith("\0/__steps") || (from.startsWith(root) && !from.startsWith(app)))) return this.resolve(name, join(app, "index.html"), { skipSelf: true });
  },
  load(id) {
    if (id === `\0${MOUNT}`) return `import { createElement } from "react"; import { createRoot } from "react-dom/client"; let root; export const show = (part, props) => (root ??= createRoot(document.getElementById("root"))).render(createElement(part, props));`;
  },
});

/** The packages as Vite prepares them, made once for one list of packages; every check gets a copy, so that two never write to one folder. */
function prepared(app) {
  const hash = createHash("sha256");
  for (const file of ["package-lock.json", "bun.lock", "pnpm-lock.yaml", "yarn.lock", "package.json", "vite.config.ts", "vite.config.js", "vite.config.mjs"]) if (existsSync(join(app, file))) hash.update(readFileSync(join(app, file)));
  const kept = join(tmpdir(), `steps-packages-1-${hash.update(app).digest("hex").slice(0, 16)}`);
  const own = mkdtempSync(join(tmpdir(), "steps-"));
  if (existsSync(kept)) cpSync(kept, join(own, "deps"), { recursive: true });
  return {
    folder: own,
    keep() {
      if (existsSync(kept) || !existsSync(join(own, "deps/_metadata.json"))) return;
      const made = mkdtempSync(join(tmpdir(), "steps-new-"));
      cpSync(join(own, "deps"), join(made, "deps"), { recursive: true });
      try {
        renameSync(join(made, "deps"), kept);
      } catch {
        // Another check was faster.
      }
      rmSync(made, { recursive: true, force: true });
    },
    remove: () => rmSync(own, { recursive: true, force: true }),
  };
}

async function serve(app, root) {
  // As a person gets it: React's strict mode, for one, starts everything twice in development, and only there.
  process.env.NODE_ENV = "production";
  const { createServer } = await import(pathToFileURL(createRequire(join(app, "package.json")).resolve("vite")).href);
  const packages = prepared(app);
  mkdirSync(packages.folder, { recursive: true });
  const server = await createServer({
    root: app,
    mode: "production",
    logLevel: "silent",
    cacheDir: packages.folder,
    plugins: [extras(app, root)],
    server: { host: "127.0.0.1", port: 0, strictPort: false, hmr: false, watch: null, open: false, fs: { allow: [root] } },
  });
  await server.listen();
  return {
    origin: `http://127.0.0.1:${server.httpServer.address().port}`,
    close: async () => {
      await server.close();
      packages.keep();
      packages.remove();
    },
  };
}

async function launch() {
  let fault;
  for (const more of [{}, { executablePath: "/opt/pw-browsers/chromium" }, { channel: "chrome" }]) {
    try {
      return await chromium.launch({ args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"], ...more });
    } catch (error) {
      fault ??= error;
    }
  }
  throw new Error(`no browser; it is installed before a check starts, with: npx playwright install chromium. ${fault.message.split("\n")[0]}`);
}

export async function openProduct(config) {
  const app = join(config.root, config.app);
  const server = await serve(app, config.root);
  const browser = await launch().catch(async (error) => {
    await server.close();
    throw error;
  });
  return {
    /** One case: its own storage, its own clock, its own page. It opens when a step first needs it. */
    async visit() {
      const errors = [];
      const kept = new Map();
      let context;
      let page;
      const visit = {
        errors,
        kept,
        root: config.root,
        /** The address under which the browser loads a file of the product, the same one the application uses. */
        address(path) {
          const file = join(config.root, path);
          if (!existsSync(file)) throw new Error(`${path} is not there`);
          const inside = relative(app, file);
          return inside.startsWith("..") ? `/@fs${file}` : `/${inside}`;
        },
        async open(path, how = {}) {
          const { screen = "computer", language = "en", clock = "2026-01-15T10:00:00Z", stored = {}, answers = {}, ...other } = { ...config.start, ...how };
          const size = Array.isArray(screen) ? { viewport: { width: screen[0], height: screen[1] } } : SCREENS[screen];
          if (!size) throw new Error(`unknown screen ${screen}; there are ${Object.keys(SCREENS).join(", ")}, or [width, height]`);
          const unknown = Object.keys(other);
          if (unknown.length) throw new Error(`unknown ${unknown.join(", ")}`);
          if (!context) {
            context = await browser.newContext({ ...size, locale: language, timezoneId: "Europe/Warsaw", reducedMotion: "reduce" });
            await context.clock.install({ time: new Date(clock) });
            await context.route(
              (url) => url.origin !== server.origin,
              async (route) => {
                const address = route.request().url();
                const found = Object.entries(answers).find(([start]) => address.startsWith(start))?.[1];
                if (found === undefined) return route.abort();
                return route.fulfill(typeof found === "string" ? { body: found } : { json: found });
              },
            );
            const texts = Object.entries({ ...config.language?.(language), ...stored }).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]);
            // Only where nothing is stored yet, so that a reload keeps what the page wrote.
            await context.addInitScript((all) => all.forEach(([k, v]) => localStorage.getItem(k) ?? localStorage.setItem(k, v)), texts);
            visit.touch = Boolean(size.hasTouch);
            page = await context.newPage();
            page.setDefaultTimeout(5000);
            page.on("pageerror", (error) => errors.push(error.message));
          } else if (Object.keys(how).length) throw new Error("screen, language, clock, stored and answers belong to the first `start` of a case");
          if (path === "blank") path = BLANK;
          // As in a browser: where only the part behind the # changes, the page stays and follows it.
          await page.goto(server.origin + path, { waitUntil: "load", timeout: 60_000 });
        },
        async page() {
          if (!page) await visit.open(BLANK);
          return page;
        },
        mountAddress: `${MOUNT}`,
        close: () => context?.close(),
      };
      return visit;
    },
    async close() {
      await browser.close();
      await server.close();
    },
  };
}
