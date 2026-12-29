# Where to go on: the lab as one existing product

Working note, not a lifecycle file. The next pull request of this change brings it up to date or deletes it. Stopped on 29 Dec 2026, 23:32 UTC. **Work starts again only when the owner says so.**

## Done
- Step 2.1, `input`: `input.md`, closed by script, pull request 220. Label `merge when green`: a script merges it when its test is green and main has not moved. If it is still open: merge the newest main into the branch, name every newly open issue or pull request in `input.md`, close `input` again, push.

## Written, not in the repository and not closed
In the shared files of the project, folder `lab-spec/`:
- `initial-spec.md`: 17 modules with their sources. The step check accepted it in a trial. Faults 5 and 6 of `input.md`, which its first module names as open, are repaired since.
- `library.json`: list of 31 standard elements for a library, framework or developer tool, 29 mandatory. The quotes come from a page reader and **were not checked**: the workflow `quotes` does it once the list is in a pull request. Which elements are mandatory was decided by one reading.

## Left, one pull request each
1. `initial-spec.md`, closes `initial`.
2. `elements/library.json` and its name in the list in `README.md`. The framework thread gives it a second reading; tell the coordinator when it is ready.
3. `research.md`: four topics for each of the 17 modules, at least the elements of the lists `core`, `library` and `website` (theme, charts) covered. A second session, which did not write it, tries to disprove every finding; since pull request 222 the script asks for its note.
4. `questions.md`: the nine open questions of `input.md`, heading 5.
5. `sets` in `state.json`, `01_SRS.md` with `elements.md` and `owner-check.md` by a second session. The 107 requirement numbers of the parts and the 44 of the line stay; Android is new, wanted behaviour of the line.
6. Then the feasibility study with the design, and the backlog.

## Command
`node dist/src/gates/main.js close <step> --repo . --change .spec-engine/changes/lab --issues <file with the open numbers, pull requests included>` after `npm ci` and `npx tsc`.
