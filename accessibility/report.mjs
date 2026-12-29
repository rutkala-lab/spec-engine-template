// The words of the check: the summary for people, the lines for GitHub.
const cell = (text) => String(text).replace(/\|/g, "\\|");
/** GitHub reads % and line breaks in a message as signs of its own. */
const plain = (text) => String(text).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const title = (text) => plain(text).replace(/:/g, "%3A").replace(/,/g, "%2C");
const line = (kind, name, text) => `::${kind} title=${title(name)}::${plain(text)}`;
const sum = (list, value) => list.reduce((n, x) => n + value(x), 0);
const table = (head, rows) => [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.map(cell).join(" | ")} |`), ""];

export function summary({ result, outcome, tags, exceptions }) {
  const { pages, scans, found, unsure, errors } = result;
  const { faults, fresh, fixed, noBug, blocks } = outcome;
  const lines = [
    "## Accessibility",
    "",
    `**New faults: ${sum(fresh, (v) => v.unknown.length)}** · pages that did not load: ${errors.length} · known faults: ${sum(faults, (v) => v.targets.length) - sum(fresh, (v) => v.unknown.length)} · only reported: ${sum(found.filter((v) => !blocks(v)), (v) => v.targets.length)}`,
    "",
    `${pages.length} pages, ${scans} scans. Rules: axe ${tags.join(", ")}; visible focus, covered focus, 320 pixels, edges of fields. A script finds only a part of the faults: a person still has to try the page with a keyboard and a screen reader.`,
    "",
  ];
  if (errors.length) lines.push("### Did not load, not judged", "", ...errors.map((e) => `- \`${e.page}\` at ${e.width} px: ${e.problem}`), "");
  if (found.length) {
    const rows = [...Map.groupBy(found, (v) => v.rule)].map(([rule, group]) => [rule, group[0].impact, sum(group, (v) => v.nodes), new Set(group.map((v) => v.page)).size]);
    lines.push("### By rule", "", ...table(["rule", "weight", "elements (all widths)", "pages"], rows.sort((a, b) => b[2] - a[2])));
    const news = new Map(fresh.map((v) => [`${v.page} ${v.width} ${v.rule}`, v.unknown.length]));
    const status = (v) => (!blocks(v) ? "reported" : news.has(`${v.page} ${v.width} ${v.rule}`) ? `**${news.get(`${v.page} ${v.width} ${v.rule}`)} new**` : "known");
    lines.push("### By page", "", ...table(["page", "width", "rule", "weight", "elements", "status"], found.map((v) => [`\`${v.page}\``, v.width, v.rule, v.impact, v.nodes, status(v)])));
  } else if (!errors.length) lines.push("Nothing found.", "");
  if (noBug.length) lines.push("### Known faults without a Bug", "", ...noBug.map((k) => `- \`${k.page}\` ${k.width} px ${k.rule}`), "");
  if (fixed.length) lines.push("### No longer failing, take them off the list", "", ...fixed.map((k) => `- \`${k.page}\` ${k.width} px ${k.rule} (${k.bug || "no Bug"}): ${k.gone.length} elements`), "");
  if (unsure.length) {
    const rows = [...Map.groupBy(unsure, (v) => v.rule)].map(([rule, group]) => [rule, sum(group, (v) => v.nodes) || "", [...new Set(group.map((v) => v.page))].slice(0, 5).join(", ")]);
    lines.push("### Not decided by the script, look yourself", "", ...table(["rule", "elements", "pages (first five)"], rows));
  }
  if (exceptions.length) lines.push("### Switched off by the settings", "", ...exceptions.map(([where, rule, reason]) => `- ${where}: ${rule}, because ${reason}`), "");
  return lines.join("\n");
}

const aboutOf = (v) => (v.about ? ` It covers ${v.about.length}, such as ${v.about.slice(0, 3).join(", ")}.` : "");

/** The new elements as entries for the list, in at most 8 notes of about 3.5 kB: a session can read notes, not artifacts. */
function candidates(fresh) {
  const chunks = [[]];
  for (const v of fresh) {
    const row = { page: v.page, width: v.width, rule: v.rule, impact: v.impact, targets: v.unknown };
    if (chunks.at(-1).length && JSON.stringify([...chunks.at(-1), row]).length > 3500) chunks.push([]);
    chunks.at(-1).push(row);
  }
  return chunks.slice(0, 8).map((chunk, i) => line("notice", `a11y baseline candidates ${i + 1}/${chunks.length}`, JSON.stringify(chunk)));
}

export function annotations({ result, outcome }) {
  const { fresh, fixed, noBug } = outcome;
  return [
    ...fresh.map((v) => line("error", `a11y ${v.rule}`, `${v.page} at ${v.width}px: ${v.help}; new elements: ${v.unknown.slice(0, 5).join(", ")}.${aboutOf(v)} ${v.helpUrl}`)),
    ...result.errors.map((e) => line("error", "a11y page", `${e.page} at ${e.width}px: ${e.problem}`)),
    ...noBug.map((k) => line("error", "a11y baseline", `${k.page} ${k.width}px ${k.rule} has no Bug`)),
    ...(fresh.length ? candidates(fresh) : []),
    // One line for all: GitHub shows only the first ten notes of a step.
    ...(fixed.length ? [line("notice", "a11y fixed", `${sum(fixed, (k) => k.gone.length)} elements on ${new Set(fixed.map((k) => k.page)).size} pages no longer fail; the summary names them, take them off the list`)] : []),
  ];
}
