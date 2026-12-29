// A hook of Claude Code (PreToolUse) that keeps a tester on the screen: only its own command, its own pictures and its brief.
// Ends with 2 to refuse; everything unclear is refused.
import { appendFileSync, existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

/** The tester whose call this is, or null when the call is not allowed. */
export function testerOf(home, { tool_name: tool, tool_input: input = {} }) {
  if (tool === "Bash") {
    const command = String(input.command ?? "").trim();
    // Inside single quotes the shell changes nothing, so one quoted text can hold no second command.
    const id = command.startsWith(`${home}/`) && /^([A-Za-z0-9-]+)\/do '[^']*'$/.exec(command.slice(home.length + 1))?.[1];
    return id && existsSync(join(home, id, "do")) ? id : null;
  }
  if (tool === "Read") {
    let file;
    try {
      file = relative(realpathSync(home), realpathSync(String(input.file_path)));
    } catch {
      return null;
    }
    const parts = file.split(sep);
    const own = (parts.length === 2 && parts[1] === "brief.md") || (parts.length === 3 && parts[1] === "shots" && /^\d+\.png$/.test(parts[2]));
    return own ? parts[0] : null;
  }
  return null;
}

/** Null when the call may go on, else the reason. An agent stays the tester it was at its first call. */
export function judge(home, call) {
  const id = testerOf(home, call);
  const agent = String(call.agent_id ?? call.session_id ?? "").replace(/[^A-Za-z0-9_-]/g, "");
  const mine = join(home, `agent-${agent}`);
  const known = agent && existsSync(mine) ? readFileSync(mine, "utf8") : null;
  if (id && agent && (known === null || known === id)) {
    if (known === null) writeFileSync(mine, id);
    writeFileSync(join(home, id, "guarded"), "");
    return null;
  }
  const what = `${call.tool_name} ${call.tool_input?.command ?? call.tool_input?.file_path ?? ""}`.slice(0, 200).replace(/\s+/g, " ");
  if (known && existsSync(join(home, known))) appendFileSync(join(home, known, "refused"), what + "\n");
  return "You are a test user: you may only run your one command and open the pictures it names. Your brief says how.";
}

if (process.argv[1] === import.meta.filename) {
  let refusal = "the guard could not read the call";
  try {
    refusal = judge(process.argv[2], JSON.parse(readFileSync(0, "utf8")));
  } catch (error) {
    refusal = `the guard broke: ${error.message}`;
  }
  if (refusal) {
    console.error(refusal);
    process.exitCode = 2;
  }
}
