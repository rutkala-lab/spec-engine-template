# How the architect writes a scenario check

Every issue gets its check before the run of the assembly line. The check decides alone whether the work of a cheap model is good, so a weak check lets wrong work through. This is the method; the rules C-01 to C-05 in `ISSUE_RULES.md` say what a script refuses.

## First: does this issue need a check written by hand?

Tests must save tokens, not cost them (owner, 27 Dec 2026). Take the first of these that fits:

1. **No check of its own.** The product's existing checks already decide: an issue that divides a file (`divide`), because the product behaves as before. It is the only kind that the scripts let through without a check (C-01). An issue that changes what the product does always needs one: a test that is there today and passes today would pass without the work too, so it proves nothing (C-03). The check may be short and start a test program that the product has, as long as the cases it asks for fail before the coding.
2. **Exact steps, run by the shared program.** The issue is about something a user or a command can see: a page and its text, a saved file, a command and its answer, a function and its result. The architect adds the exact steps to the example in the backlog (which page, language and screen, which data, what is pressed, what must appear or must not). One program runs all of them, written once and tested once; for an application built with Vite it is `steps/` (`steps/README.md` has the steps). An example says what a person must see; without the exact steps no script can run it.
3. **A check by hand.** Only for what the shared program cannot do: time and movement, a comparison before and after, several programs together, the checks of the test program itself. When a third issue needs the same kind, the kind goes into the shared program instead.

The steps below are for the third kind.

## Steps for one issue

1. Read the issue in `03_BACKLOG.json`, the files it changes and reads, and the agreed names in `.assembly/agreed/`.
2. Look for what the issue leaves open: a name another issue calls, a number, a column, a fact about the world. Settle it from the repository, the specification or the research; for a fact about the world open the source. Never let the coder guess. A name that a second issue uses goes into `.assembly/agreed/`; everything else into the text at the top of the check, because the coder reads the check.
3. Write the check to `.assembly/proof/<path of the check>`. Its texts of documents go to `.assembly/proof/<path>.patch`. When several issues of the backlog change the same document, check or list, the later ones put the id of their issue behind the name: `.assembly/proof/<path>.patch.PUBL-006`, `.assembly/proof/<path of the check>.FACTS-026`. Such a text starts from what the issue before it leaves, not from today's file.
4. Judge it: `node <framework>/dist/src/index.js tests <change>/03_BACKLOG.json:<ID>` in the folder of the product must say `ready`.
5. **No trial solution.** Writing the code of an issue once, only to try its check, spends the tokens that the cheap coder should save. Two scripts take its place: the judge above proves that the check fails on today's code for every scenario, and after the coding the line makes small faults in the new code on purpose and names those the check does not notice (`breaks`). A check that refuses right work shows itself when every try of the coder fails; it goes to the architect. Write a trial solution only for a new kind of check that nothing like it has proven, and for the shared program.

6. Read what the coder will read: `node <framework>/dist/src/question.js <product> <ID>` prints the question word for word. Go through it as someone who knows nothing else and can open nothing. For every name, column, file, limit and form that the check asks for, find the place in the question that says it. What is not there goes into the issue or the agreed names. This holds above all for a form of data and a function that the issue only names ("by the rules of `mergeManifest`"): a function that its file does not export is not shown, and a coder that has to guess a form fails every case (31 Dec 2026: 13 cases, one cause).
7. Look at the size: `node <framework>/dist/src/question.js <product> --sizes <ID>`. A check of 7,000 characters or more is refused (C-04): of the first 65 issues a paid small model got (28 Dec 2026), 27 of 31 with a shorter check passed within three answers, 9 of 20 below 10,000 and 2 of 14 above. Divide the issue where one function or one file ends, not only the check; what both parts need to build their world goes into one helper directly in the folder `proof`. Leave out what the coder cannot change: a workflow or a document that the architect prepared has its own check, and does not stand under "read". The new lines of a list of steps wait in `.assembly/proof/<path>/steps.yaml.lines.<ID>`; a script adds them. What stands below a line `# last` stays at the end of its list; a step that ends with `# instead` takes the place of the step with its name.

An issue that fails its three answers, or of which the coder says that it cannot be done, is taken as wrong until its cause is found. It goes back only changed.

**When a check is divided with its issue**, each part has to stand alone (three issues of one round failed for this, 29 Dec 2026):
- Run every part alone, in a fresh folder. No case reads what a case of another part made.
- A count over all parts ("of 3 programs") becomes the count of this part.
- A part starts no program that a later part writes. The plan of the run lists every such file that a check or its helpers name.

## What a good check does

- It starts the program from outside and compares the result. It does not search the source text, except where the issue is about the text itself.
- Each scenario has a case of its own, and every example of the issue stands in it with its exact result as one piece of text.
- It tries more than the examples: the border (day 14 and day 15), the empty input, the other order, and that the normal case still works. A program that only returns the examples must fail.
- It names the reason it expects, not only that something fails: an error for another cause must not pass.
- Each case goes through a function (`found=lambda: ...`), so that a file that is not there yet gives FAILED and no crash.
- It rests on three things only: files of its own issue, what is on the main branch today, and agreed names. For a file another issue writes it uses a stand-in with the agreed names; that both fit together is tested when the group is put together.
- `PROVES` names the files it proves, as narrow as is true. It runs again whenever one of them changes.
- It writes only into a temporary folder that it makes itself (`tempfile.mkdtemp()`, `mkdtempSync`) and takes a copy of what it wants to change. In the product's folder a file that stands there for a second makes another check fail that reads it, and right answers were written again for money (29 Dec 2026). `tests` refuses such a check (C-05).
- It needs no network, no key and no clock of today; days are given.
- It ends in a few seconds; one that starts the temporary store may take a minute.

## Lists of facts

A model invents rows of a long official list. So a `.csv`, `.json` or `.yaml` file that holds facts, such as codes and their names, is made by the architect: a script takes it from the official source, and it waits as `.assembly/proof/<path of the list>`. The line moves it into its place after the coding. The coder reads its first rows and cannot change it, and an issue made of lists only asks no model. The pull request names the address and the day of the source. Another issue that reads the list sees it there too, so it needs no second copy in `.assembly/agreed/`. The check still fails before the coding, because the review does not place the list.

## When the issue is wrong

An issue that cannot be checked as it stands is corrected first: the text in the backlog and in the issue on GitHub are kept the same, by the one who keeps the backlog. Never bend the check around a wrong sentence. When what a check asks for changes, the change is written down and reported (`LIFECYCLE.md`, step 2, point 11).
