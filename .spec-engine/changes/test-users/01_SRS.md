# Test users: requirements

What and why. A change to the framework itself (`LIFECYCLE.md`, Exception); `src/gates/` was not run. Sources: **Owner** = decision card "Approve moving the ten ready candidates into the lab?", answer "All ten, in the listed order", 29 Dec 2026. **MH** = my-house: `docs/dev/agents/browser.mjs`, `select-shim.js`, `.claude/agents/first-time-user.md`, `home-architect.md`. **LFR** = `../line-lifecycle/01_SRS.md`. **R-n** = research below. **P** = proposed by the architect.

## 1. Purpose
Before a real person meets a product, an AI agent uses it like somebody who sees it for the first time: only the screen, a role, a few tasks. It tells where it got stuck. my-house ran at least seven such rounds and repaired what they found. One shared version gives this to every website of ours.

## 2. Weak points
- **A test user is not a person.** In a study, language models finished more tasks than people, on shorter ways, and named fewer places where people fail (R-1). So "the tester managed it" proves little; "the tester got stuck" is worth reading. The trials with five people in zohelo (USE-01) and zohelo-bi (GUI-04) stay and are not replaced.
- An agent that starts in a repository could read the code. A guard stops that in Claude Code, but only in a folder the user has marked as trusted (R-2). Elsewhere it is a rule in the brief, and the report says that no guard was seen.
- The time of a program says nothing about the time of a person. The report counts steps, not minutes.
- Every round uses tokens of the owner's subscription. A limit of steps ends a round.

## 3. As it was, read and run on 29 Dec 2026
The survey is right that my-house has a browser that an agent drives and a brief of a first-time user. It has a second tester too, a licensed architect, on the same browser. No other repository has test users. Run on a small page, the browser had these faults:
- It opened `file:///etc/hostname` and showed the text, though `eval` was switched off. A tester who must see only the screen could read every file.
- An error of the page between two calls was lost: the list of errors stayed empty.
- A confirm box of the page stopped the browser for good.
- The text of the page held words outside the screen and invisible words, and by its code `find` also matches names meant for screen readers. Testers knew names of buttons that show only a picture.

## 4. Requirements
- **TST-01 Like a person** (MH). The tester has a mouse, a keyboard, a file to choose, the back button, tabs, and boxes of the browser. On a phone and a tablet it has fingers: tap, swipe, pinch.
- **TST-02 Only the screen** (MH; P for its proof). The tester gets a picture after every call, and the words that can be seen on it. No code, no hidden names, no words below the edge, no files, no other website.
- **TST-03 One open browser** (MH). The page stays open between calls, and several testers work at once without seeing each other.
- **TST-04 Brief** (MH, LFR-010). Role, tools they know, tasks, rules and the form of the report are one text, written by a script from the settings of the product. It gives no hint where something is.
- **TST-05 Findings can be checked** (MH; LFR-010; P). Every finding names what was expected, what happened, how bad it was, and a picture that exists. Where a product can prove a task by script, the report shows what the tester says beside what the script saw.
- **TST-06 Report** (MH). Written by a script: tasks, findings with the worst first, words not understood, comparison with known tools, what was good. What the tester cannot know stands apart: errors of the page and failed requests. A task without an answer is named.
- **TST-07 Several testers** (P). A table shows which task stopped how many.
- **TST-08 Nothing is sent on a live site** (P). There, a request that could change something is refused and named, unless the product allows its address.
- **TST-09 Prepared state** (MH). A product can sign in or make data before the tester starts.
- **TST-10 Experts** (MH). A tester with knowledge of a trade, such as the architect of my-house, uses the same browser and keeps its own brief in its product.
- **TST-11 Fixed version** (Owner). A repository names the version and holds only its roles, tasks and settings.
- **TST-12 An end** (P). A limit of steps ends a round; a forgotten browser closes itself.

Not in this change: testers that start by a timetable and enter behind a sign-in (`../line-lifecycle/`, TRY-002, DOO-001 and DOO-002). The brief here answers DOO-003.

## 5. Research
| Id | Finding | Source | Read |
| :--- | :--- | :--- | :--- |
| R-1 | Two language models in a cognitive walkthrough had higher completion than people, more optimal ways and fewer points of failure; with more prompting they could predict where people fail (paraphrased) | [Synthetic Cognitive Walkthrough](https://arxiv.org/html/2512.03568v1) | 29 Dec 2026, copy of 10 Nov |
| R-2 | "Until you trust the folder, the subagent still runs, but Claude Code skips its frontmatter hooks"; "a `-p` session doesn't count as trusted" | [Claude Code, subagents](https://code.claude.com/docs/en/sub-agents) | 29 Dec 2026 |
| R-3 | A hook that ends with 2 blocks the call; one that fails in another way does not, unless `onFailure` is `"block"` | [Claude Code, hooks](https://code.claude.com/docs/en/hooks) | 29 Dec 2026 |
| R-4 | Playwright MCP: lists of origins and the limit on files are "not a security boundary", "they do not affect redirects" | [Options](https://playwright.dev/mcp/configuration/options) | 29 Dec 2026, copy of 28 Dec |
| R-5 | Its vision mode adds tools with coordinates; snapshots of the page are recommended for most uses (paraphrased) | [Vision mode](https://playwright.dev/mcp/vision-mode) | 29 Dec 2026 |

The pages were read through a tool that gives quotes. An [article of Nielsen Norman Group](https://nngroup.com/articles/synthetic-users/) on artificial users could not be opened, so nothing here rests on it. No second session tried to disprove the findings.
