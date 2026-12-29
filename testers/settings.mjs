// The settings of a product: read, checked, and refused when something in them would be skipped silently.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const DEVICES = {
  computer: { viewport: { width: 1440, height: 900 } },
  tablet: { viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
};

const ALL = new Set(["lab", "about", "sample", "root", "spa", "api", "fixtures", "origin", "start", "origins", "writes", "files", "init", "setup", "context", "steps", "roles"]);
const ROLE = new Set(["id", "who", "knows", "device", "language", "timezone", "start", "tasks"]);
const TASK = new Set(["text", "proof"]);

const isText = (x) => typeof x === "string" && x.trim() !== "";

function refuseUnknown(object, known, where) {
  const unknown = Object.keys(object).filter((k) => !known.has(k));
  if (unknown.length) throw new Error(`${where}: unknown setting ${unknown.join(", ")}`);
}

export const taskOf = (task) => (typeof task === "string" ? { text: task } : task);

export function checkSettings(config) {
  if (!config || typeof config !== "object") throw new Error("the settings have no default export");
  refuseUnknown(config, ALL, "settings");
  if (!isText(config.about)) throw new Error("settings: `about` says what a friend told the tester about the product, in one sentence");
  if (config.sample !== undefined && !isText(config.sample)) throw new Error("settings: `sample` says in one sentence what is invented in this copy");
  if (!config.root === !config.origin) throw new Error("settings: name either `root` (a build) or `origin` (a running site)");
  if (config.writes && !Array.isArray(config.writes)) throw new Error("settings: `writes` is a list of starts of addresses");
  if (!Array.isArray(config.roles) || !config.roles.length) throw new Error("the settings name no role");
  const seen = new Set();
  for (const role of config.roles) {
    const where = `role ${role?.id ?? "without an id"}`;
    if (!/^[a-z0-9-]+$/.test(role?.id ?? "")) throw new Error(`${where}: the id has small letters, digits and dashes`);
    if (seen.has(role.id)) throw new Error(`two roles are called ${role.id}`);
    seen.add(role.id);
    refuseUnknown(role, ROLE, where);
    if (!isText(role.who)) throw new Error(`${where}: \`who\` is missing`);
    if (role.device && !DEVICES[role.device]) throw new Error(`${where}: unknown device ${role.device}; there are ${Object.keys(DEVICES).join(", ")}`);
    if (!Array.isArray(role.tasks) || !role.tasks.length) throw new Error(`${where}: no task`);
    for (const [i, raw] of role.tasks.entries()) {
      const task = taskOf(raw);
      if (!isText(task?.text)) throw new Error(`${where}, task ${i + 1}: no text`);
      refuseUnknown(task, TASK, `${where}, task ${i + 1}`);
      if (task.proof && typeof task.proof !== "function") throw new Error(`${where}, task ${i + 1}: \`proof\` is a function of the page`);
    }
  }
  return config;
}

export function roleOf(config, id) {
  const role = config.roles.find((r) => r.id === id);
  if (!role) throw new Error(`no role ${id ?? "named"}; there are ${config.roles.map((r) => r.id).join(", ")}`);
  return role;
}

/** The product names the commit of the lab; another one would give other testers without anybody noticing. */
export function checkVersion(wanted, head) {
  if (!wanted) throw new Error("settings: `lab` names the commit of the lab to use");
  if (wanted !== head) throw new Error(`the settings name the lab at ${wanted}, this is ${head}: git -C <lab> checkout ${wanted}`);
}

const headOfLab = () => execFileSync("git", ["-C", dirname(fileURLToPath(import.meta.url)), "rev-parse", "HEAD"], { encoding: "utf8" }).trim();

/** `anyVersion` is for the lab itself and for trying a new version in a product. */
export async function readSettings(path, { anyVersion = false } = {}) {
  const file = resolve(path);
  if (!existsSync(file)) throw new Error(`no settings file: ${path}`);
  const config = checkSettings((await import(pathToFileURL(file).href)).default);
  if (!anyVersion) checkVersion(config.lab, headOfLab());
  return config;
}
