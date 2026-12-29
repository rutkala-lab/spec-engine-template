// A tester in a real browser, through the same commands that a product and a tester use.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const top = join(import.meta.dirname, "..");
const homes = [];
const exec = (file, args, env = {}) => new Promise((done) => execFile(file, args, { cwd: top, env: { ...process.env, ...env } }, (error, out, err) => done({ code: error?.code ?? 0, words: out + err, out })));

/** A home of its own for each test, so that they run side by side. */
function home() {
  const TESTERS_DIR = mkdtempSync(join(tmpdir(), "t-"));
  homes.push(TESTERS_DIR);
  const tester = (...args) => exec(process.execPath, [join(top, "tester.mjs"), ...args], { TESTERS_DIR });
  const start = async (...args) => {
    const told = await tester("start", "--any-version", "--config", "tests/testers.config.mjs", ...args);
    assert.equal(told.code, 0, told.words);
    return told;
  };
  const call = (id) => async (...acts) => {
    const { out, words } = await exec(join(TESTERS_DIR, id, "do"), [JSON.stringify(acts)]);
    try {
      return JSON.parse(out);
    } catch {
      throw new Error(words);
    }
  };
  return { dir: TESTERS_DIR, tester, start, call };
}
after(() => Promise.all(homes.map((TESTERS_DIR) => exec(process.execPath, [join(top, "tester.mjs"), "stop", "--clean"], { TESTERS_DIR }))));

const click = (text) => ({ a: "click", text });
const words = { a: "text" };
const last = (told) => told.results.at(-1);

test("a tester sees the words on the screen and no others", { concurrency: true }, async (t) => {
  const { start, call } = home();
  await start("--role", "anna");
  const act = call("anna");
  const { text } = last(await act(words));
  for (const seen of ["Bread shop", "Buy bread", "Search here", "White", "Mouse passes", "drawn words", "framed words", "Two lines", "★"]) assert.ok(text.includes(seen), `${seen} in ${text}`);
  for (const not of ["Secret name", "favourites", "offscreen", "reader words", "clear words", "glass", "covered", "below", "Dark"]) assert.ok(!text.includes(not), `${not} in ${text}`);
  assert.match(last(await act(click("Secret name"))).error, /does not show/);
  assert.match(last(await act(click("Twice"))).error, /in 2 places: .*"Twice" \d+,\d+; "Twice" \d+,\d+/);
  const star = last(await act({ a: "find", text: "★" })).seen[0];
  assert.equal(last(await act({ a: "move", x: star.x, y: star.y })).tooltip, "Add to favourites");
  assert.match(last(await act({ a: "wheel", dy: 9000 }, words)).text, /below words/);
});

test("a tester does what a person does", async () => {
  const { start, call } = home();
  await start("--role", "anna");
  const act = call("anna");
  const says = async (pattern, ...acts) => assert.match(last(await act(...acts, words)).text, pattern);
  await says(/bought/, click("Buy bread"));
  await says(/chose Dark/, click("White"), click("Dark"));
  await says(/chose Dark/, click("Dark"), click("Sold out"));
  await says(/rye/, click("Search here"), { a: "type", text: "rye" });
  const boxed = await act(click("Ask"));
  assert.equal(boxed.box.says, "Are you sure?");
  assert.match(last(await act(words)).error, /answer the box/);
  await says(/\bsure/, { a: "answer", yes: true });
  await act(click("Name"));
  await says(/hello Eve/, { a: "answer", yes: true, text: "Eve" });
  const field = last(await act({ a: "find", text: "Name" })).seen[0];
  assert.ok(field);
  await says(/bought/, { a: "reload" }, click("Buy bread"));
  assert.match((await act(click("Save list"))).notices.join(), /saved a file: price list/);
  const opened = await act(click("New tab"));
  assert.match(opened.notices.join(), /new tab/);
  await says(/Second page/);
  await says(/Bread shop/, { a: "tab", close: true });
});

test("a tester stays in the product, without files, code or other websites", async () => {
  const { dir, start, call } = home();
  await start("--role", "anna");
  const act = call("anna");
  assert.match(last(await act({ a: "goto", address: "file:///etc/hostname" })).error, /you test/);
  assert.match(last(await act({ a: "goto", address: "https://example.com" })).error, /you test/);
  const led = await act(click("Elsewhere"));
  assert.match(led.notices.join(), /example\.com/);
  assert.match(last(await act(words)).text, /Bread shop/);
  const tab = await act(click("Away tab"));
  assert.match(tab.notices.join(), /example\.org/);
  assert.equal(last(await act({ a: "tab" })).tabs.length, 1);
  assert.match(last(await act(words)).text, /Bread shop/);
  for (const a of ["eval", "errors"]) assert.match(last(await act({ a, js: "1" })).error, /only the screen/);
  assert.match(last(await act({ a: "click", selector: "#buy" })).error, /only the screen/);
  assert.match(last(await act({ a: "upload", file: "../site/index.html", click: { x: 1, y: 1 } })).error, /plan\.txt/);
  assert.match(last(await act({ a: "upload", path: "/etc/hostname", click: { x: 1, y: 1 } })).error, /only the screen/);
  assert.match(last(await act({ a: "constructor" })).error, /unknown action/);
  await act(click("Break"));
  assert.match(readFileSync(join(dir, "anna", "log.jsonl"), "utf8"), /"behind":"error of the page","text":"boom"/);
});

test("findings and results are checked, and the report is written from them", async () => {
  const { dir, tester, start, call } = home();
  const told = await start("--role", "anna");
  assert.match(told.out, /Read .*\/anna\/brief\.md and do what it says/);
  const act = call("anna");
  const finding = { a: "finding", what: "No price", where: "first page", expected: "a price", happened: "none", shot: "001", weight: "slowed me" };
  assert.match(last(await act({ a: "done", result: "yes" })).error, /which task/);
  await act({ a: "task", n: 1 }, { a: "look" });
  assert.match(last(await act({ ...finding, shot: "099" })).error, /no picture 099/);
  assert.match(last(await act({ ...finding, weight: "bad" })).error, /stopped me/);
  assert.match(last(await act({ ...finding, expected: undefined })).error, /needs/);
  assert.ok(last(await act(finding)).written);
  await act({ a: "done", result: "yes" });
  assert.match(last(await act({ a: "task", n: 2 }, { a: "done", result: "no" })).error, /why/);
  const { out } = await tester("report");
  assert.match(out, /1 finding, 1 of 2 tasks done/);
  assert.match(out, /says done, the check says not done/);
  assert.match(out, /No price \(slowed me\)/);
  assert.ok(existsSync(join(dir, "anna", "shots", "001.png")));
});

test("on a phone there are fingers, and two testers do not meet", async () => {
  const { start, call } = home();
  await Promise.all([start("--role", "ben"), start("--role", "ben", "--id", "ben-2")]);
  const [one, two] = [call("ben"), call("ben-2")];
  assert.match(last(await one({ a: "wheel" })).error, /swipe/);
  assert.match(last(await one({ a: "pinch", x: 200, y: 300, scale: 2 }, words)).text, /two fingers/);
  await one({ a: "reload" });
  assert.match(last(await one(click("Buy bread"), words)).text, /bought/);
  assert.match(last(await two(words)).text, /nothing yet/);
  await one({ a: "swipe", to: "up" });
  assert.doesNotMatch(last(await one({ a: "swipe", to: "up" }, words)).text, /Bread shop/);
});

test("a live site gets no data unless the settings allow it, and a redirect does not lead away", async () => {
  const { dir, tester } = home();
  const orders = [];
  const server = createServer((req, res) => {
    if (req.method === "POST") orders.push(req.url);
    if (req.url === "/away") return res.writeHead(302, { location: "http://127.0.0.1:1/" }).end();
    res.writeHead(200, { "content-type": "text/html" }).end(readFileSync(join(top, "tests/site/index.html"), "utf8").replace("Elsewhere", '</a><a href="/away">Away</a><a>'));
  });
  await new Promise((done) => server.listen(0, done));
  // A name that is not of this computer makes the site live; the settings of the browser lead it here.
  const file = join(dir, "live.mjs");
  const write = (writes) => writeFileSync(file, `export default { about: "x", origin: "http://shop.test:${server.address().port}", ${writes} roles: [{ id: "a", who: "Anna", tasks: ["Send"] }] };`);
  const env = { TESTERS_HOSTS: "MAP shop.test 127.0.0.1" };
  const round = async (id) => {
    const told = await exec(process.execPath, [join(top, "tester.mjs"), "start", "--any-version", "--config", file, "--role", "a", "--id", id], { TESTERS_DIR: dir, ...env });
    assert.equal(told.code, 0, told.words);
    return async (...acts) => JSON.parse((await exec(join(dir, id, "do"), [JSON.stringify(acts)])).out);
  };
  try {
    write("");
    const act = await round("no");
    assert.match(last(await act(click("Send"), words)).text, /not sent/);
    assert.deepEqual(orders, []);
    assert.match((await tester("report", "--id", "no")).out, /not sent: POST http:\/\/shop\.test:\d+\/order/);
    assert.match((await act(click("Away"))).notices.join(), /another website/);
    write('writes: ["/order"],');
    const free = await round("yes");
    assert.match(last(await free(click("Send"), words)).text, /\bsent/);
    assert.deepEqual(orders, ["/order"]);
  } finally {
    server.close();
    server.closeAllConnections();
  }
});

test("an open start has no role, and stored values and the limit of steps work", async () => {
  const { dir, tester } = home();
  const file = join(dir, "open.mjs");
  writeFileSync(file, `export default { about: "x", root: "tests/site", init: { greeting: "good morning" }, files: "tests/files", steps: 4, setup: async ({ page, origin }) => { await page.goto(origin); await page.evaluate(() => localStorage.setItem("made", "1")); return 1; }, roles: [{ id: "a", who: "Anna", tasks: ["Send"] }] };`);
  const told = await tester("start", "--any-version", "--config", file, "--open", "--id", "dev");
  assert.equal(told.code, 0, told.words);
  const act = async (...acts) => JSON.parse((await exec(join(dir, "dev", "do"), [JSON.stringify(acts)])).out);
  const [greeting, made] = (await act(words, { a: "eval", js: "localStorage.getItem('made')" })).results;
  assert.match(greeting.text, /good morning/);
  assert.equal(made.value, "1");
  assert.match(last(await act({ a: "upload", file: "plan.txt", click: { selector: "#file" } }, words)).text, /file plan\.txt/);
  assert.match(last(await act({ a: "upload", path: join(top, "README.md"), click: { selector: "#file" } }, words)).text, /file README\.md/);
  assert.equal((await tester("start", "--any-version", "--config", file, "--role", "a")).code, 0);
  const limited = async (...acts) => last(JSON.parse((await exec(join(dir, "a", "do"), [JSON.stringify(acts)])).out));
  for (let i = 0; i < 4; i++) assert.equal((await limited(words)).error, undefined);
  assert.match((await limited(words)).error, /time of this test is over/);
  assert.ok((await limited({ a: "note", about: "story", text: "fine" })).written);
  assert.match((await tester("start", "--any-version", "--config", file, "--open", "--id", "dev")).words, /earlier test/);
  assert.match((await tester("stop", "--id", "dev", "--clean")).out, /dev: closed and removed/);
  assert.ok(!existsSync(join(dir, "dev")));
});

test("a start that cannot work says why", async () => {
  const { dir, tester } = home();
  assert.match((await tester("start", "--config", "tests/testers.config.mjs", "--role", "anna")).words, /names the commit/);
  assert.match((await tester("start", "--any-version", "--config", "tests/testers.config.mjs", "--role", "eve")).words, /there are anna, ben/);
  const file = join(dir, "x.mjs");
  writeFileSync(file, `export default { about: "x", root: "nowhere", roles: [{ id: "a", who: "Anna", tasks: ["Send"] }] };`);
  assert.match((await tester("start", "--any-version", "--config", file, "--role", "a")).words, /no build in nowhere/);
  assert.ok(!existsSync(join(dir, "a")));
});
