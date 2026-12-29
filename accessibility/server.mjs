// Serves a build the way a static host does.
import { createReadStream, existsSync, readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, relative, resolve, sep } from "node:path";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".map": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ico": "image/x-icon",
  ".xml": "application/xml",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
  ".geojson": "application/geo+json",
};
const typeOf = (path) => TYPES[extname(path)] ?? "application/octet-stream";

/** Finds the file for an address. All files are listed once, so an address never reaches the file system. */
export function finder(root) {
  const files = new Map(
    readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name))
      .map((file) => ["/" + relative(root, file).split(sep).join("/"), file]),
  );
  const file = (path) => {
    const base = path.replace(/\/+$/, "");
    return [path, `${base}/index.html`, `${base}.html`].map((p) => files.get(p)).find(Boolean) ?? null;
  };
  /** The nearest 404.html up the address, as Cloudflare Pages serves it. */
  const missing = (path) => {
    const parts = path.split("/").filter(Boolean).slice(0, -1);
    for (let i = parts.length; i >= 0; i--) {
      const found = files.get(["", ...parts.slice(0, i), "404.html"].join("/"));
      if (found) return found;
    }
    return null;
  };
  return { file, missing, index: files.get("/index.html") ?? null };
}

/**
 * config.spa: an unknown address gets index.html, else the nearest 404.html with status 404.
 * config.fixtures: address to file, answered before everything else. config.api: other addresses that start with it get 503.
 */
export async function serve(config) {
  const root = resolve(config.root ?? "");
  if (!config.root || !existsSync(root)) throw new Error(`no build to check: ${config.root ?? "the settings have no root"}`);
  const find = finder(root);
  const fixtures = Object.entries(config.fixtures ?? {});
  for (const [path, file] of fixtures) if (!existsSync(file)) throw new Error(`fixtures: ${path} names ${file}, which is not there`);
  const server = createServer((req, res) => {
    let path;
    try {
      path = decodeURIComponent((req.url ?? "/").split("?")[0]);
    } catch {
      res.writeHead(400).end("bad address");
      return;
    }
    const fixture = fixtures.find(([p]) => p === path)?.[1];
    if (fixture) {
      res.writeHead(200, { "content-type": typeOf(fixture) }).end(readFileSync(fixture));
      return;
    }
    if (config.api && path.startsWith(config.api)) {
      res.writeHead(503, { "content-type": "application/json" }).end('{"error":"API not served"}');
      return;
    }
    const found = find.file(path);
    const file = found ?? (config.spa ? find.index : find.missing(path));
    if (!file) {
      res.writeHead(404).end("not found");
      return;
    }
    res.writeHead(found || config.spa ? 200 : 404, { "content-type": typeOf(file) });
    createReadStream(file).pipe(res);
  });
  await new Promise((done, fail) => server.once("error", fail).listen(0, "127.0.0.1", done));
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
