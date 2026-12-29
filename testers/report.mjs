// Writes the report of one tester, and the table over several, from the log. No AI.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { NOTES, WEIGHTS } from "./actions.mjs";

const cell = (text) => String(text ?? "").replace(/\s+/g, " ").replaceAll("|", "\\|").trim();
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const RESULT = { yes: "done", partly: "partly", no: "not done" };
const TITLES = { story: "How it went", word: "Words not understood", good: "What worked nicely", compare: "Compared with known tools" };

export function readRound(dir, state) {
  const file = join(dir, "log.jsonl");
  const log = existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  const steps = log.filter((e) => e.act);
  const tasks = state.tasks.map((text, i) => {
    const own = steps.filter((e) => e.task === i + 1);
    return { n: i + 1, text, steps: own.length, failed: own.filter((e) => e.error).length, end: log.findLast((e) => e.report === "done" && e.task === i + 1) };
  });
  return {
    dir,
    state,
    tasks,
    steps: steps.length,
    guarded: existsSync(join(dir, "guarded")),
    refused: existsSync(join(dir, "refused")) ? readFileSync(join(dir, "refused"), "utf8").trim().split("\n") : [],
    findings: log.filter((e) => e.report === "finding").sort((a, b) => WEIGHTS.indexOf(a.weight) - WEIGHTS.indexOf(b.weight)),
    notes: log.filter((e) => e.report === "note"),
    behind: log.filter((e) => e.behind),
  };
}

/** What the tester says, and beside it what the check of the product saw. */
function resultOf({ end }) {
  if (!end) return "**no answer**";
  const said = RESULT[end.result];
  if (end.proof === undefined) return said;
  if (typeof end.proof === "string") return `${said}; ${end.proof}`;
  return end.proof === (end.result === "yes") ? `${said}, the check agrees` : `**says ${said}, the check says ${end.proof ? "done" : "not done"}**`;
}

export function reportOf(round) {
  const { state, tasks, findings, notes, behind } = round;
  const out = [`# Test user ${state.id}: ${count(findings.length, "finding")}, ${tasks.filter((t) => t.end?.result === "yes").length} of ${count(tasks.length, "task")} done`, ""];
  out.push(`${cell(state.role.who)} On a ${state.device}, ${state.origin}, ${count(round.steps, "step")}.`, "");
  out.push("An AI played this person. It finds its way more easily than people do, so a task it finished proves little, and a place where it got stuck is worth a look. Steps are counted, not minutes.", "");
  if (state.sample) out.push(`The tester was told about this copy: ${cell(state.sample)}`, "");
  out.push(round.guarded ? "The guard was on: the tester could use only the browser." : "**No guard was seen**, so only the brief kept the tester away from the code.", "");
  if (round.refused.length) out.push(`The guard refused: ${round.refused.map((r) => `\`${cell(r).replaceAll("`", "'")}\``).join(", ")}`, "");
  out.push("| Task | Result | Steps | Failed steps | What stopped it |", "| :--- | :--- | ---: | ---: | :--- |");
  for (const t of tasks) out.push(`| ${t.n}. ${cell(t.text)} | ${resultOf(t)} | ${t.steps} | ${t.failed} | ${cell(t.end?.why)} |`);
  const story = notes.filter((n) => n.about === "story");
  if (story.length) out.push("", `## ${TITLES.story}`, "", ...story.map((n) => cell(n.text)));
  out.push("", "## Findings");
  if (!findings.length) out.push("", "None.");
  for (const [i, f] of findings.entries()) out.push("", `### ${i + 1}. ${cell(f.what)} (${f.weight})`, "", `- Where: ${cell(f.where)}${f.task ? `, task ${f.task}` : ""}`, `- Expected: ${cell(f.expected)}`, `- Happened: ${cell(f.happened)}`, `- Picture: ${join(round.dir, "shots", `${f.shot}.png`)}`);
  for (const about of NOTES.filter((n) => n !== "story")) {
    const list = notes.filter((n) => n.about === about);
    if (list.length) out.push("", `## ${TITLES[about]}`, "", ...list.map((n) => `- ${cell(n.text)}`));
  }
  out.push("", "## Behind the screen, not seen by the tester", "");
  const kinds = Map.groupBy(behind, (b) => `${b.behind}: ${cell(b.text)}`);
  out.push(...(kinds.size ? [...kinds].map(([text, list]) => `- ${text}${list.length > 1 ? ` (${list.length} times)` : ""}`) : ["Nothing."]));
  return out.join("\n");
}

/** One row for each task, so it shows what stopped more than one tester. */
export function tableOf(rounds) {
  const rows = Map.groupBy(rounds.flatMap((r) => r.tasks.map((t) => ({ ...t, id: r.state.id }))), (t) => t.text);
  const out = [`# ${count(rounds.length, "test user")}, ${count(rounds.reduce((n, r) => n + r.findings.length, 0), "finding")}`, "", "| Task | Done | Not or partly done | No answer |", "| :--- | :--- | :--- | :--- |"];
  const ids = (list) => list.map((t) => t.id).join(", ") || "none";
  // Where the check of the product and the tester disagree, the check counts.
  const done = (t) => (typeof t.end?.proof === "boolean" ? t.end.proof : t.end?.result === "yes");
  for (const [text, list] of rows) {
    const answered = list.filter((t) => t.end);
    out.push(`| ${cell(text)} | ${ids(answered.filter(done))} | ${ids(answered.filter((t) => !done(t)))} | ${ids(list.filter((t) => !t.end))} |`);
  }
  return out.join("\n");
}
