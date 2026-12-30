<!-- The proof before a release (LIFECYCLE.md, step 5). One line for each type of test; what each one means is in src/release/check.ts.
"passed" needs a proof: a link, or a file beside this one. For rules, unit and scenarios it is a run on GitHub. A type that does not
apply says why; rules, scenarios, real, undo, users and owner always apply.
Commit is the one that was tested. Files outside this folder that change later make every proof about it old.
Since is the release before; for the first one, the commit that closed the backlog. -->
Release: <name or number>
Commit: <full commit>
Since: <full commit>

- rules | passed | <run> | style, types, keys, licences, personal data
- unit | passed | <run> | <what ran>
- scenarios | passed | <run> | <how many scenarios of how many>
- together | passed | <proof> | <main ways from start to end>
- data | does not apply | <why>
- access | passed | <proof> | <pages and tool>
- speed | passed | <proof> | <limit and measured value>
- real | passed | <proof> | <address, device, account, hardware, data, and what was done there>
- undo | passed | <proof> | <what was taken back and how it was seen>
- users | passed | <report of the test users> | <what became of the findings>
- owner | passed | <link to the second session> | <points compared>
