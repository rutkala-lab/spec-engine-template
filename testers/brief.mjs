// Writes the brief of one tester: brief.md with the role and the tasks of the product.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { taskOf } from "./settings.mjs";

/** Parts between {{#name}} and {{/name}} stay only when the name is true. */
export function fill(template, values) {
  const kept = template.replace(/\{\{#(\w+)\}\}\n?([\s\S]*?)\{\{\/\1\}\}\n?/g, (_, name, part) => (values[name] ? part : ""));
  return kept.replace(/\{\{(\w+)\}\}/g, (_, name) => {
    if (values[name] === undefined) throw new Error(`the brief has no value for ${name}`);
    return values[name];
  });
}

export const brief = ({ about, sample, role, dir, size, files }) =>
  fill(readFileSync(join(import.meta.dirname, "brief.md"), "utf8"), {
    who: role.who,
    knows: role.knows,
    about,
    sample,
    tasks: role.tasks.map((t, i) => `${i + 1}. ${taskOf(t).text}`).join("\n"),
    dir,
    width: size.width,
    height: size.height,
    device: role.device ?? "computer",
    mouse: (role.device ?? "computer") === "computer",
    fingers: (role.device ?? "computer") !== "computer",
    files: files.join(", "),
    language: role.language,
  });
