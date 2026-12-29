# Shared review and design agents: where the work stands

Paused on 2026-12-29. Draft: nobody uses these files yet.

## Result so far

A fresh agent with a well-written request (goal, rules, limits, report form) found about as much as one with an agent file. No agent file has shown a gain in faults found.

| Work with known faults | No file, Opus | No file, Sonnet | Long file, Sonnet | Short file, Sonnet |
|---|---|---|---|---|
| Code, 7 planted faults | 7 | 7 | not run | not run |
| Python helpers, 12 real faults | 7 | 6 | 7 to 8 | broke off |
| Statistics, 6 real faults, not used while writing the short file | not run | 5 to 6 | 5 | 4 |
| Page, 20 planted faults | 20 | 20 | 19 | 20 |
| Design with 6 real holes (money limit) | 4 | 4 | broke off | broke off |
| Writing a design, 20 points | 20 | not run | not run | not run |

One run per cell, scored by the session that wrote the short files, so a difference of 1 or 2 says nothing. The long files are zohelo-data's agents without their zohelo rules, and zohelo-bi's designer file for the page. The runs were general agents told to read the file: the tool limits in the files' headers were not enforced, so they are untested.

What a file can still bring: a reader who did not write the work, no right to change it, a request nobody writes again, and one report form.

## Decided

- Keep three short files: `code-reviewer`, `architect`, `ux-designer` (in `agents/`). They replace longer ones because they do about the same, not because they find more.
- Products copy the files into `.claude/agents/`; a script compares them with the lab's commit. A plugin named in the repository is not loaded in a cloud session (https://code.claude.com/docs/en/plugins/loading).
- A product's own rules stay in the product and win.
- Nothing is copied from zohelo-bi's designer file (CC BY 4.0, Madina Gbotoe).
- Borders: `prompts/reading.md` reads changes on the assembly line and `prompts/backlog-reading.md` the backlog; `testers/` tries a product as a new user. These agents are for work outside those. Quality rules and role checklists (what good work is) are the next part, not this one.

## Next

1. `agents/agents.mjs` (`install`, `check`) with tests, `action.yml`, a workflow, `agents/README.md` with the table above.
2. `01_SRS.md`, `02_ARCH.md` with sources, `03_BACKLOG.json`; lines in CATALOG.md and README.md. Then delete this file.
3. One run of an installed file, to see that its tool limits hold. The three broken-off runs only if they would change the decision.
4. After the merge: name the commit; a pull request for zohelo-bi, left to zohelo; steps for zohelo-data, for after its run.
5. Look whether faults the reviewers reported are still in the lab's `python/` (formula cells without a stored value and missing sheets skipped silently, 1904 dates, refusals without a reason, `None` as an item) and `stats/` (`tPValue(NaN)` gives 0, season strength 1 for noise with exactly two years, a method chosen on one test, a half-life without evidence). Not checked against the current versions.
