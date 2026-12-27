# TRY-003: the first real issue by hand, 27 Dec 2026

Issue SRC-001 of zohelo-data ([3926](https://github.com/zohelo/zohelo-data/issues/3926)): the source register checks how often a publisher has news. Two programs and one document, no stored data. Pull request: [4220](https://github.com/zohelo/zohelo-data/pull/4220).

## Stations
| Station | Result | Fault found, and what changes |
| :--- | :--- | :--- |
| Import | 289 issues exist, each once | They had no type, and the required check of zohelo-data takes only a Task or a Bug. The import now sets the type |
| Reviews of the issue | Passed | All but 4 issues name their scenario check as a file the coder writes, against `LIFECYCLE.md`. Files in the proof folders of a product belong to the architect (design L-4) |
| Scenario checks by the architect | 8 cases, all failed on the old code | The first version let an answer pass that knew only the example, and three answers that printed faulty entries. Every sentence of the promise needs a case, every rule a second example (L-4) |
| Coding, level 1 | Second answer of the last round passed | See below (L-20) |
| Coding, levels 2 and 3 | Not needed | Not tried here |
| Tests of the answer | Refused 99 of 116 answers | Form that a script can make cost tries. A script now makes it (L-20) |
| Document | Of the 7 answers that passed in the last round, 3 wrote something untrue and 4 only named the two new fields without saying what they mean | No script can see an untrue sentence. The architect writes the text of a document together with the checks (L-20) |
| Pull request | Opened with the unchanged code of the model | The table "Coding" shows how it was made |
| Merge and live | Merged on 27 December by the owner's yes. It changes no page, so it was live with the merge | The review of the whole backlog then refused every change, because the new files of a finished issue existed. It now gets the list of finished issues |

## Coding, round by round
All answers by `gemini-3.5-flash-lite`, thinking low, except where noted. "Passed" means the tests of that round; they became stricter in round 5.

| Round | What was new | Passed | Tokens a try |
| :--- | :--- | :--- | ---: |
| 1 | Whole files back | 0 of 4, and each cut about 350 lines out of the long document | about 14,400 |
| 1 | Exact text to find and replace | 0 of 6, 4 did not fit into the file (Flash: 0 of 1, another request got no answer) | about 14,400 |
| 2 | Only the needed part of the long document; edits by text or by line number | 0 of 12, all fit | about 5,930 |
| 3 | Repair of four answers of round 2 | 0 of 12 | about 6,420 |
| 4 | Rules for JSON, commands and imports; messages say what to do | 3 of 6 fresh, 1 of 9 repairs | about 6,650 fresh |
| 5 | One stricter scenario case | 0 of 10 fresh, all forgot the document; 2 of 8 repairs | about 6,390 fresh |
| 6 | One place in the answer for every file | 0 of 12, all files filled | about 6,450 |
| 7 | A script makes the form; type checker taken out, it refused right code | 2 of 12 | about 6,420 |
| 8 | Short files whole, long ones as edits | 2 of 12; 10 lost the first text of a file, because one of our rules said so | about 6,480 |
| 9 | That rule corrected | 7 of 12 | about 6,590 |

120 requests, together about 844,000 tokens, all free. Flash (the stronger model) was busy most of the time and met its limit of 20 requests a day in round 4.

## What it means
- **The rules decide, not the model.** The same cheapest model went from 0 of 10 to 7 of 12.
- **A rule is taken literally.** "`from __future__` first" removed the description of the file above it. Rules need the same trial as code.
- **Repairs were weak:** 3 of 29 passed. They started from answers made under the older rules, so this is not measured for the final ones.
- **7 of 12 is measured on the issue the rules were tuned on.** The next issues show whether it holds.
- Not measured: the time of the architect. Writing the checks took far more thought than any other station.
- The starting points of the repairs are in the history of the branch of this pull request, not here.
