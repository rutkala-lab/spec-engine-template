# Python helpers: requirements

What and why. A change to the framework itself (`LIFECYCLE.md`, Exception); `src/gates/` was not run. Sources: **Owner** = decision card "Approve moving the ten ready candidates into the lab?", answer "All ten, in the listed order", 29 Dec 2026. **ZD** = [zohelo-data, `ingestion/common`](https://github.com/zohelo/zohelo-data/tree/8e983cc1370c228664f965475e80871ada39fc1c/ingestion/common). **B** = the approved backlog of zohelo-data. **R-n** = research below. **P** = proposed by the architect.

## 1. Purpose
A Python program that reads public websites and runs on GitHub needs the same four things: to respect robots.txt, to say what it did, to survive a killed worker, and to read Excel files whose layout is a report. zohelo-data has them, tested in daily use. One shared version serves the next data product too (Owner).

## 2. As it was, read on 29 Dec 2026
Python stands in four repositories. zohelo-data has all four helpers, used by 48 sources that read pages, about 160 programs that report, 3 loads with workers and about 50 programs that read workbooks. job-radar reads websites with a helper of its own and never asks robots.txt. zohelo and zohelo-bi use Python only for small scripts that need none of the four.

## 3. Requirements
- **PY-01** Before an address is read, robots.txt of its site decides, by RFC 9309 (ZD, R-1).
- **PY-02** Every program names itself; the name is a setting (P: it was fixed to zohelo-data).
- **PY-03** It works with the standard library and with `requests`, and can check every call of `requests` by itself (ZD, P).
- **PY-04** Rules are used for at most 24 hours; a store of the product can keep them between runs, and the product can bring its own certificate (B: FETCH-004, FETCH-036; R-1).
- **PY-05** A run says results as annotations and a summary, in a form GitHub reads completely (ZD, R-2, R-3), and can keep them for a record of the run (ZD).
- **PY-06** When a worker is killed, its item is named and tried once more alone, and all others are done (ZD).
- **PY-07** Nothing a worker does can break the program that started it (P).
- **PY-08** Every non-empty cell of a workbook is given as stored, with its place and number format (ZD).
- **PY-09** A file from outside that is damaged, of another kind or too large is refused with one kind of error (P).
- **PY-10** No packages of its own; it can be installed with checked hashes at a fixed commit (P: zohelo-data installs with `--require-hashes`, job-radar uses the standard library only).
- **PY-11** Swap without loss: zohelo-data gets the same results, except for the repairs named in `02_ARCH.md` (P).

## 4. Research, read on 29 Dec 2026
| Id | Finding | Source |
| :--- | :--- | :--- |
| R-1 | Names are compared without case; groups with the same name count together; the longest rule wins; both spellings of a character (`%62` and `b`) are the same; five redirects; 4xx opens, 5xx closes; 24 hours; at least 500 KiB | [RFC 9309](https://datatracker.ietf.org/doc/html/rfc9309), 2.2 to 2.5 |
| R-2 | A summary holds at most 1 MiB for one step; a larger one is not uploaded | [GitHub, workflow commands](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands) |
| R-3 | In the title of an annotation `:` and `,` are written `%3A` and `%2C` | [GitHub's own program](https://github.com/actions/toolkit/blob/main/packages/core/src/command.ts) |
| R-4 | The checksum of a source archive changes only with six months' notice | [GitHub blog, 21 Feb 2023](https://github.blog/open-source/git/update-on-the-future-stability-of-source-code-archives-and-hashes/) |

Not checked: the limit of 4 KB for one annotation is a measurement of zohelo-data; GitHub's page does not name it. The standard of the Excel format (ECMA-376) was not read; the files of section Proof in `02_ARCH.md` stand in for it.
