import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { faultsOf } from "../index.mjs";

const product = join(import.meta.dirname, "product");
/** As the assembly line starts a check: in the root of the product, with nothing but these three settings. */
const run = (name, root = product) =>
  new Promise((done) => {
    const child = spawn("node", [`proof/${name}.mjs`], { cwd: root, env: { PATH: process.env.PATH, HOME: process.env.HOME, LANG: "C.UTF-8" } });
    let text = "";
    child.stdout.on("data", (d) => (text += d));
    child.stderr.on("data", (d) => (text += d));
    child.on("close", (code) => done({ code, text, lines: text.trim().split("\n") }));
  });

test("steps that hold: every case is ok", async () => {
  const { code, text, lines } = await run("works");
  assert.equal(code, 0, text);
  assert.deepEqual(lines.map((l) => l.split(" ")[0]), [...Array(11).fill("ok"), "11"], text);
  assert.equal(lines.at(-1), "11 cases, 0 failed");
});

test("steps that do not hold: each case fails and says what was found", async () => {
  const { code, text, lines } = await run("fails");
  assert.equal(code, 1, text);
  assert.equal(lines.at(-1), "19 cases, 18 failed");
  assert.match(text, /^ok S-19 right$/m);
  const about = (n) => text.split(/^(?=ok |FAILED )/m).find((part) => part.startsWith(`FAILED S-${n} `)) ?? assert.fail(`S-${n} did not fail:\n${text}`);
  for (const [n, words] of [
    [1, 'found    "home"'], [2, 'expected "no such words"'], [3, "found    1"], [4, "not on the page: button Remove. The page says: Shelf"], [5, /found    "\d+ times on the page: button/],
    [6, "not so: Four"], [7, "not so: Five"], [8, "not so: The end"], [9, "not on the page: button Remove"], [10, "no error"], [11, "A book needs a name"],
    [12, "app/src/none.ts is not there"], [13, "the file has no remove"], [14, '["Novel","Atlas"]'], [15, "exit 1: read left"], [16, 'found    "read left"'], [17, "the page wrote: the shelf fell"], [18, "found    20"],
  ]) assert.match(about(n), words instanceof RegExp ? words : new RegExp(words.replace(/[[\]().?*+{}|\\^$]/g, "\\$&")));
});

test("a set-up that does not work is no failed case: the check ends as broken, without a count", async () => {
  const { code, text } = await run("broken");
  assert.equal(code, 2, text);
  assert.match(text, /^Error: S-1 a wrong set-up: what stands under `given` does not work \| step 2: .*button Remove/m);
  assert.match(text, /^ok S-2 a right one$/m);
  assert.doesNotMatch(text, /cases, \d+ failed|^FAILED/m);
});

test("a check that would pass on an empty page is refused before anything runs", async () => {
  const { code, text } = await run("refused");
  assert.equal(code, 2);
  assert.match(text, /^Error: S-1 nothing said: `then` needs a step that says what is there/);
});

test("slips in the text of a check are named", () => {
  const good = { case: "S-1 words", then: [{ see: "x" }] };
  assert.deepEqual(faultsOf([good]), []);
  for (const [cases, words] of [
    [[], "a check is a list of cases"],
    [[{ ...good, case: "words" }], "number of the scenario"],
    [[good, good], "two cases have this name"],
    [[{ ...good, when: [] }], "unknown when"],
    [[{ case: "S-1 words", then: { see: "x" } }], "lists of steps"],
    [[{ ...good, then: [{ sea: "x" }] }], "names no step or two"],
    [[{ ...good, then: [{ see: "x", press: "y" }] }], "names no step or two"],
    [[{ ...good, then: [{ see: "x", on: "y" }] }], "see does not know on"],
    [[{ ...good, then: [{ see: undefined }] }], "see has no value"],
    [[{ ...good, then: [{ start: "/" }, { see: "x" }] }], "opens under `given`"],
    [[{ ...good, then: [{ text: "h1", not: "x" }] }], "says what is there"],
    [[{ ...good, then: [{ call: "a.ts b" }] }], "says what is there"],
  ]) assert.ok(faultsOf(cases).some((f) => f.includes(words)), `${words}: ${faultsOf(cases)}`);
  assert.deepEqual(faultsOf([{ ...good, given: [{ start: "/", stored: { a: "b" } }] }]), []);
});
