# What the runs taught

After every run of every product a script groups the reasons of all failed tries (`src/lessons.ts`), and the architect answers each group here, once, for all products (owner, 27 December 2026: "we make it better and better"). The first column is the name the script gives the cause. When a cause with an answer comes back, the script says so: then the answer did not help and gets a better one.

An answer is, in this order of preference: a script that repairs it, a script that tells the coder before it writes, a sentence in the prompt or in the product's `.assembly/context.md`, a rule for issues in `ISSUE_RULES.md`, a better test.

Counted on zohelo-data, 27 December 2026: three trials and round 1 of the full run, 43 issues, 217 tries, 190 failed. One try can fail for several causes.

| Cause | Answer | Seen |
|---|---|---|
| `rule C901` | A script tells the coder which functions are full before it writes (`tools/limits.py`); without it half of the issues tried to add to a function that was already over the limit. | 33 tries, 17 issues |
| `rule PLR0912` | The same script. | 22 tries, 13 issues |
| `rule PLR0915` | The same script. | 10 tries, 9 issues |
| `answer not usable: no content for <file>` | A file whose last text is right may be left out of the answer (PR 67). | 13 tries, 12 issues |
| `answer not usable: a part … and a part … always stand together, in this order` | The fault shows the marks of the answer (PR 67). | 5 tries, 4 issues |
| `answer not usable: <file>: these lines of a part … stand nowhere in the file; copy them exactly as they are, with their` | The place is also found when a few words differ, if it is the only such place (PR 69). | 6 tries, 5 issues |
| `rule BLE001` | The product's page for coders forbids `except Exception` and shows the right form. | 17 tries, 7 issues |
| `test: a finished issue broke` | A shared file that a finished test checks is shown with that test's words. **Not built yet.** | 19 tries, 6 issues |
| `test: the program ends with ModuleNotFoundError` | A file that a neighbour issue writes at the same time stands in with its agreed names (PR 67); made-up modules are named as such (PR 68). | 9 tries, 4 issues |
| `test: the program ends with ImportError` | The same. | 5 tries, 3 issues |
| `rule: the file is no valid Python` | An answer names the lines to change by their text and is plain text, no longer line numbers inside JSON (PR 62 and 67). | 9 tries, 6 issues |
| `rule F821` | Forgotten imports of the product's own modules are added by a script (PR 68). | 5 tries, 4 issues |
| `test: wrong result`, group "nothing arrives" | The code asked GitHub or the storage in a way the test does not answer (`urllib` instead of `requests`), and hid the refusal as an empty list. The product's page for coders names the one way for each. | OPER-005, 12 tries |
| `test: wrong result`, group "dbt macros" | dbt reads a macro twice and gives it no files. The product's page for coders says what is empty when, and which modules exist. | OPER-030, 035, 036 and CLEAN-001, 48 tries |
| `test: wrong result`, group "hard by nature" | A state that is kept over many runs, or a rule that has to say the same in Python and in SQL. Level 3 wrote them (OPER-006, CLEAN-001). In a new backlog such an issue starts at level 2. | 2 issues, 24 tries |
| `test: wrong result`, group "a name, not a row" | The code took a file name for the row of the file (`string indices must be integers`). The product's page for coders says what an item is and names the file that shows it. | LOAD-004, LOAD-005 |
| `test: a finished issue broke`, group "the plan came first" | A division planned for a script was refused because a test of another issue puts a stand-in into the old file; a model then took it over and failed. The script now accepts stand-ins of tests in both forms. | PUBL-001 |
| `test: passed alone, broke the group` | A check of settings loaded the modules it names, and the job that runs it lacks their packages. Code that checks names reads the file as text (`ast`), it does not load it. | OPER-003 |
| `test: wrong result`, group "the columns are made up" | A check builds a list such as `kpi` itself, and the coder guessed its columns (`kpi` instead of `kpi_key`), so it found nothing. A script now shows the columns and the first row of every list that the issue and its checks name. | KPI-005, 12 tries |
| `test: wrong result`, group "a fault becomes a yes" | The code caught every fault of a query and answered "yes", so a broken query looked like good data and nothing was ever stopped. The page for coders of the product says: a fault is never caught to give a good answer. | CLEAN-002 |
| `test: the scenario check is too weak`, answers of Claude | Small faults were put into comments of dbt macros, where no test can see them, and into code that the architect wrote together with the check. Comments are left alone now, and for an answer of level 3 a weak check is a note, no refusal. | OPER-030, KPI-003, LOAD-005 |
| `test: every try is used`, answers of Claude | Answers that build on each other were tested without each other, failed, and went to a model for nothing. They are now tested on top of what they need, and a wrong one goes back to the architect at once. | OPER-035, CLEAN-001 |
| `test: passed alone, broke the group`, a real list of steps | A check started a real step and with it every later step that a new issue hangs on it. A check that starts steps brings its own list. | CAT-001 against OPER-003 |
| The board was written as a new issue after every step (68 copies) | The list of issues was made faster by reading only those with a label of a state, and the board had none. The board has the label `line:ignored` now. The test had missed it because its stand-in for GitHub gave every issue; it gives only labelled ones now, like GitHub. | board of zohelo-data |
| Issues written before what they need | The plan let an issue be written beside those it needs when they share no file, and only their merge waited. In round 2 of the full run 3 of 49 such issues passed the first try, against 5 of 17 whose needs were written, and the ones that hold up most others stood in round 4. Now an issue starts only on top of what it needs, and the ones that hold up most go first. | 49 of 81 issues of round 2 |
| `check: sqlfluff`, long lines | Answers that were right failed because of line breaks and spaces in SQL, or a long comment. The product names a command that makes the layout (`commands.form`), and `tools/tidy.py` folds long comments. | KPI-015, FACTS-022, DIM-026, FACTS-038 |
| `answer not usable: the answer was cut off` | The paid coder thinks before it writes, and both counted against 32,000 tokens. It has 64,000 now, its answer is read while it is written, and a finished answer without its last line counts as whole. | 5 of 29 first answers, 28 Dec |
| `the coder says it cannot be done`, group "the text and the check disagree" | The check asked for a function in a file the issue may not change, or for more parameters than the rule allows. The paid coder says so at its first try instead of guessing. The architect corrects the issue; names under `.assembly/agreed/` go before the rule, and so does a check that calls the function itself. | OPER-038, CAT-004, QUAL-002, FACTS-004 |
| `the coder says it cannot be done`, group "files to remove" | A script removes those files, but nobody told the coder, so it refused an issue it could do. The question says it now, and shows small files that go, because what others still need from them has to move. | PORT-012 |
| An answer of Claude was wrong, its check too | A step whose function answers more than a number broke, and the check only had functions that answer nothing. The next issue noticed it before it went live. A corrected answer in `.assembly/solved/` now takes the place of the one that is written; the old one no longer goes live. A check that replaces a real function uses what the real one answers. | OPER-003, found by PUBL-003 |
| `test: wrong result`, group "the wrong store" | A listing of the wrong bucket is empty and gives no error, so the coder searched the fault elsewhere. The page for coders of the product names every store and what lies in it. | SRC-002 |

Without an answer yet, in the order of the issues they hit: `test: wrong result` (27 issues; six of them are answered above, the others are not read yet), `test: the program ends with AttributeError` (6), `rule PLR0913` (5), `test: the program ends with TypeError` (4), `rule B007` (3).
