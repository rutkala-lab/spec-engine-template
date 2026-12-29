// The parts that need no browser: settings, brief, guard, report.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { brief, fill } from "../brief.mjs";
import { judge } from "../guard.mjs";
import { readRound, reportOf, tableOf } from "../report.mjs";
import { checkSettings, checkVersion } from "../settings.mjs";
import settings from "./testers.config.mjs";

const change = (more) => () => checkSettings({ ...settings, ...more });
const role = (more) => change({ roles: [{ ...settings.roles[1], ...more }] });

test("settings that would be skipped silently are refused", () => {
  assert.doesNotThrow(change({}));
  assert.throws(change({ rolls: [] }), /unknown setting rolls/);
  assert.throws(change({ about: "" }), /about/);
  assert.throws(change({ origin: "https://x.example" }), /either/);
  assert.throws(change({ root: undefined }), /either/);
  assert.throws(change({ roles: [] }), /no role/);
  assert.throws(change({ roles: [settings.roles[1], settings.roles[1]] }), /two roles/);
  assert.throws(role({ device: "watch" }), /unknown device watch/);
  assert.throws(role({ tasks: [] }), /no task/);
  assert.throws(role({ tasks: [{ text: "x", hint: "left" }] }), /unknown setting hint/);
  assert.throws(role({ who: " " }), /who/);
});

test("another commit of the lab than the one named is refused", () => {
  assert.throws(() => checkVersion(undefined, "b"), /names the commit/);
  assert.throws(() => checkVersion("a", "b"), /checkout a/);
  assert.doesNotThrow(() => checkVersion("a", "a"));
});

test("the brief has the role, the tasks and only the actions of the device", () => {
  const make = (r, files = []) => brief({ about: settings.about, role: r, dir: "/tmp/testers/x", size: { width: 1, height: 2 }, files });
  const anna = make(settings.roles[0], ["plan.txt"]);
  for (const part of ["You are Anna", "paper lists", "It sells bread.", "1. Buy bread\n2. Choose the dark kind", "/tmp/testers/x/do", '"a":"wheel"', "you have: plan.txt", "`en-GB`"]) assert.ok(anna.includes(part), part);
  assert.ok(!anna.includes("swipe"));
  const ben = make(settings.roles[1]);
  assert.ok(ben.includes("swipe") && !ben.includes("wheel") && !ben.includes("upload") && !ben.includes("compare with them"));
  const tried = brief({ about: "x", sample: "All prices are invented.", role: settings.roles[1], dir: "/x", size: { width: 1, height: 2 }, files: [] });
  assert.ok(tried.includes("All prices are invented.") && !ben.includes("trying out"));
  for (const text of [tried, anna, ben]) assert.doesNotMatch(text, /\{\{|undefined/);
  assert.throws(() => fill("{{nobody}}", {}), /nobody/);
});

test("the guard lets a tester use only its own browser and pictures", () => {
  const home = mkdtempSync(join(tmpdir(), "guard-"));
  for (const id of ["a", "b"]) {
    mkdirSync(join(home, id, "shots"), { recursive: true });
    for (const name of ["do", "brief.md", "log.jsonl", "shots/001.png"]) writeFileSync(join(home, id, name), "");
  }
  symlinkSync("/etc/hostname", join(home, "a", "shots", "002.png"));
  const bash = (command, agent = "one") => judge(home, { agent_id: agent, tool_name: "Bash", tool_input: { command } });
  const read = (file_path, agent = "one") => judge(home, { agent_id: agent, tool_name: "Read", tool_input: { file_path } });
  assert.equal(read(join(home, "a", "brief.md")), null);
  assert.equal(read(join(home, "a", "shots", "001.png")), null);
  assert.equal(bash(`${home}/a/do '{"a":"look"}'`), null);
  for (const command of ["ls", `${home}/a/do '{}'; ls`, `${home}/a/do '{}' && ls`, `${home}/a/do "$(ls)"`, `${home}/a/do '{}' '$x'`, `${home}/a/do '{}'\nls`, `cat ${home}/a/log.jsonl`, `${home}/../x/do '{}'`, `${home}/c/do '{}'`]) assert.ok(bash(command), command);
  for (const file of ["/etc/hostname", join(home, "a", "log.jsonl"), join(home, "a", "shots", "002.png"), join(home, "a", "shots", "009.png"), join(home, "a", "shots", "..", "log.jsonl")]) assert.ok(read(file), file);
  assert.ok(judge(home, { agent_id: "one", tool_name: "Grep", tool_input: {} }));
  assert.ok(read(join(home, "b", "brief.md")), "the tester of a is not the tester of b");
  assert.equal(read(join(home, "b", "brief.md"), "two"), null);
  assert.ok(judge(home, { tool_name: "Read", tool_input: { file_path: join(home, "a", "brief.md") } }), "nobody knows who asks");
  assert.match(readFileSync(join(home, "a", "refused"), "utf8"), /Bash ls\n/);
});

test("the report puts the worst first and names what is missing", () => {
  const make = (id, entries) => {
    const dir = mkdtempSync(join(tmpdir(), "round-"));
    writeFileSync(join(dir, "log.jsonl"), entries.map((e) => JSON.stringify(e)).join("\n"));
    return readRound(dir, { id, role: { who: "Anna | cook" }, device: "computer", origin: "http://x", tasks: ["Buy bread", "Choose"] });
  };
  const finding = (what, weight) => ({ report: "finding", what, weight, where: "w", expected: "e", happened: "h", shot: "001", task: 1 });
  const one = make("a", [{ task: 1, act: { a: "click" }, error: "no" }, finding("small", "annoyed me"), finding("big", "stopped me"), { report: "done", task: 1, result: "yes", proof: false }, { behind: "error of the page", text: "boom" }, { behind: "error of the page", text: "boom" }]);
  const text = reportOf(one);
  assert.ok(text.indexOf("1. big") > 0 && text.indexOf("1. big") < text.indexOf("2. small"));
  assert.match(text, /\*\*says done, the check says not done\*\* \| 1 \| 1/);
  assert.match(text, /2\. Choose \| \*\*no answer\*\*/);
  assert.match(text, /boom \(2 times\)/);
  assert.match(text, /No guard was seen/);
  assert.match(text, /Anna \\\| cook/);
  const table = tableOf([one, make("b", [{ report: "done", task: 1, result: "yes" }])]);
  assert.match(table, /\| Buy bread \| b \| a \| none \|/);
  assert.match(table, /\| Choose \| none \| none \| a, b \|/);
});
