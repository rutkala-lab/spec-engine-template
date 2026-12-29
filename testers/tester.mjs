// Test users: node tester.mjs start|report|stop. How to use it: README.md.
import { fork } from "node:child_process";
import { cpSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { brief } from "./brief.mjs";
import { readRound, reportOf, tableOf } from "./report.mjs";
import { DEVICES, readSettings, roleOf } from "./settings.mjs";

// A fixed place, because the agent file of a product has to name it.
export const HOME = process.env.TESTERS_DIR ?? "/tmp/testers";
const here = import.meta.dirname;
const quote = (text) => `'${text.replaceAll("'", `'\\''`)}'`;
const folderOf = (id) => {
  if (!/^[A-Za-z0-9-]+$/.test(id ?? "")) throw new Error("--id has letters, digits and dashes");
  return join(HOME, id);
};
const all = () => (existsSync(HOME) ? readdirSync(HOME).filter((id) => existsSync(join(HOME, id, "round.json"))) : []);
const readState = (dir) => JSON.parse(readFileSync(join(dir, "round.json"), "utf8"));

async function start({ config: path, role: roleId, id = roleId, origin, open, "any-version": anyVersion }) {
  if (!path) throw new Error("say which settings: --config <testers.config.mjs>");
  const config = await readSettings(path, { anyVersion });
  const role = open && !roleId ? null : roleOf(config, roleId);
  const dir = folderOf(id ?? "open");
  if (existsSync(dir)) throw new Error(`${dir} is there from an earlier test: keep its report, then stop --id ${id ?? "open"} --clean`);
  mkdirSync(HOME, { recursive: true, mode: 0o700 });
  mkdirSync(dir);
  try {
    const site = origin ?? config.origin;
    if (!site && !existsSync(join(config.root, "index.html"))) throw new Error(`no build in ${config.root}: build the product first`);
    if (!site) cpSync(config.root, join(dir, "site"), { recursive: true });
    const log = openSync(join(dir, "keeper.log"), "a");
    const keeper = fork(join(here, "keeper.mjs"), ["keep"], { detached: true, stdio: ["ignore", log, log, "ipc"] });
    const ready = await new Promise((done, fail) => {
      keeper.once("message", (m) => (m.error ? fail(new Error(m.error)) : done(m.ready)));
      keeper.once("exit", () => fail(new Error(`the browser did not start; see ${dir}/keeper.log`)));
      keeper.send({ dir, settings: resolve(path), origin: site?.replace(/\/$/, ""), role: role?.id, open, root: join(dir, "site"), anyVersion });
    });
    keeper.unref();
    writeFileSync(join(dir, "do"), `#!/bin/sh\nexec ${quote(process.execPath)} ${quote(join(here, "do.mjs"))} ${quote(dir)} "$@"\n`, { mode: 0o755 });
    writeFileSync(join(HOME, "guard"), `#!/bin/sh\nexec ${quote(process.execPath)} ${quote(join(here, "guard.mjs"))} ${quote(HOME)}\n`, { mode: 0o755 });
    writeFileSync(join(dir, "round.json"), JSON.stringify({ id, origin: ready.origin, about: config.about, sample: config.sample, open: Boolean(open), lab: config.lab, role, device: role?.device ?? "computer", tasks: role?.tasks.map((t) => t.text ?? t) ?? [] }, null, 2));
    if (role) writeFileSync(join(dir, "brief.md"), brief({ about: config.about, sample: config.sample, role, dir, size: DEVICES[role.device ?? "computer"].viewport, files: config.files ? readdirSync(config.files) : [] }));
    console.log(role ? `Give a fresh agent this and nothing else:\n\nRead ${dir}/brief.md and do what it says.` : `The browser is open: ${dir}/do '{"a":"look"}'`);
  } catch (error) {
    if (!existsSync(join(dir, "keeper.log")) || !readFileSync(join(dir, "keeper.log"), "utf8")) rmSync(dir, { recursive: true });
    throw error;
  }
}

function report({ id, out }) {
  const ids = id ? [id] : all();
  const rounds = ids.map((one) => readRound(folderOf(one), readState(folderOf(one)))).filter((r) => r.state.role);
  if (!rounds.length) throw new Error(`no test in ${HOME}`);
  const text = [rounds.length > 1 ? tableOf(rounds) : null, ...rounds.map(reportOf)].filter(Boolean).join("\n\n");
  if (out) writeFileSync(out, text + "\n");
  else console.log(text);
}

/** Asked through its socket, not by the number of the process, which could belong to another program by now. */
const close = (dir) =>
  new Promise((done) => {
    const socket = connect(join(dir, "socket"));
    socket.on("error", () => done()); // it has closed itself
    socket.on("close", () => done());
    socket.resume();
    socket.end('"close"');
  });

async function stop({ id, clean }) {
  for (const one of id ? [id] : all()) {
    const dir = folderOf(one);
    await close(dir);
    if (clean) rmSync(dir, { recursive: true, force: true });
    console.log(`${one}: closed${clean ? " and removed" : ""}`);
  }
}

const COMMANDS = { start, report, stop };
const command = COMMANDS[process.argv[2]];
try {
  if (!command) throw new Error("node tester.mjs start --config <settings> --role <id> [--id <name>] [--origin <address>] [--open] | report [--id] [--out <file>] | stop [--id] [--clean]");
  const { values } = parseArgs({
    args: process.argv.slice(3),
    options: { config: { type: "string" }, role: { type: "string" }, id: { type: "string" }, origin: { type: "string" }, out: { type: "string" }, open: { type: "boolean" }, clean: { type: "boolean" }, "any-version": { type: "boolean" } },
  });
  await command(values);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
