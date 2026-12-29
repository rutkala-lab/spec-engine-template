# Python helpers: design

Requirements: `01_SRS.md`. How to use it: `python/README.md`. All decisions are the architect's.

- **P-1 One package, four modules that do not know each other.** One commit to name, and a product imports only what it needs. The names of the modules are those of zohelo-data, so its switch stays small.
- **P-2 Installed by pip from this repository, not published on PyPI.** No account, no key, and the commit is the version. The archive of a commit works with `--require-hashes`, a git address does not.
- **P-3 No dependencies.** `requests` is loaded only where it is asked for.
- **P-4 The product keeps what is its own:** its name for robots.txt, its store, its certificates, the columns of its tables.
- **P-5 robots.txt is matched without regular expressions**, so a rule with many stars cannot hold up the program.
- **P-6 A site that gives no usable answer is closed**, also with an older copy at hand. The RFC would allow the older copy; the strict way is the one of zohelo-data.
- **P-7 A cell with an ISO date is refused unless asked for** (`iso_dates`), because a table that expects a number of days would take it wrongly.

## Repairs compared with zohelo-data
| Module | Before | Now |
| :--- | :--- | :--- |
| robots | A rule `/żółw` did not close `/%C5%BC%C3%B3%C5%82w`; `%7E` and `~` were different | Both spellings are the same |
| robots | A rule for `zohelo-data/1.0` was not taken as ours | The name in front counts |
| robots | One answer of 503 closed the site for the whole run | Asked again after 5 minutes |
| robots | robots.txt was asked without the proxy and certificate settings of the machine; the error text showed the whole address | Uses them; leaves out the part after `?` |
| report | `:` and `,` in a title were not written the way GitHub asks | They are |
| report | A summary above 1 MiB was lost as a whole; a level GitHub does not know gave no annotation | Cut with a note; refused |
| workers | A worker killed in the middle of a large answer, or before it took its item, broke off the whole load | Counts as stopped |
| workers | An answer that cannot be sent stopped the worker twice | Refused with the reason |
| xlsx_cells | A "Strict" workbook gave no cells at all, without an error | Read |
| xlsx_cells | Cells without an address were refused | Counted on from the one before |
| xlsx_cells | A format of conditional formatting could replace the one of a cell with the same number | Only the formats of cells count |
| xlsx_cells | Damaged files ended in five kinds of errors | One, `NotAWorkbook` |

## Proof of PY-11, 29 Dec 2026
- **robots:** 100,000 random questions gave the same answer in the old program, the new one and [Protego](https://pypi.org/project/Protego/), the parser of Scrapy. The addresses held no characters outside ASCII. Not done: the real robots.txt files of zohelo-data's sites, which this machine could not reach.
- **xlsx_cells:** 368 workbooks of [Apache POI](https://github.com/apache/poi/tree/trunk/test-data/spreadsheet), 1.1 million cells: 334 the same, 25 refused by both, 9 different, and each of the 9 is a repair above or P-7. About a third slower. Not done: the workbooks of zohelo-data's sources, not reachable either.
- **workers, report:** zohelo-data's own checks of LOAD-004, LOAD-005 and OPER-004 pass with the shared part in place of its files.

## Next versions
- **A web helper** (tries, pauses, speed for each site): zohelo-data builds its own in the current run (`ingestion/to_landing/patterns/http.py`), job-radar has a small one. The lab takes it when that one is finished.
- **Writing once to R2** (`landing_write.py`) and its retries go with storage on R2, which waits (`CATALOG.md`).
