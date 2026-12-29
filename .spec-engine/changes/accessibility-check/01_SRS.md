# Accessibility check: requirements

What and why. A change to the framework itself (`LIFECYCLE.md`, Exception), so the owner approves it with the pull request that holds these files; `src/gates/` was not run. Sources: **Owner** = decision card "Approve moving the ten ready candidates into the lab?", answer "All ten, in the listed order", 29 Dec 2026. **Z** = the runner of the three zohelo repositories. **ZB** = the second check of zohelo-bi, `tests/ui/run.mjs`. **MH** = the check of my-house, `docs/dev/a11y/audit.mjs`. **R-n** = research below. **P** = proposed by the architect.

## 1. Purpose
Every website of ours has to be usable without a mouse, on a small screen and with poor sight. A script finds a part of the faults before a change is merged. Today five programs do this, each with something the others lack. One shared version holds all of it, and a repository names a fixed version instead of keeping a copy.

## 2. Weak points
- **A green check is no proof of an accessible page.** The maker of the rules counts 57 percent of the issues in its own audits as found by script (R-1). The rest needs a person with a keyboard and a screen reader.
- New rules find new faults. In a product that has none on its list today, they have to be repaired or listed with a Bug before its check is green.
- The focus rule compares pictures. A page that changes by itself at the same place can hide a missing focus ring.
- What lies in a frame of another page is searched by the rules, not walked through with the keyboard.

## 3. As it was, read and run on 29 Dec 2026
| | zohelo, zohelo-bi, zohelo-data (one identical file) | zohelo-bi, second check | my-house |
| :--- | :--- | :--- | :--- |
| Rules of axe | WCAG 2.2 A and AA | the same and best practice | none, own arithmetic for contrast, names, target size |
| Visible focus | no | outline of 2 pixels or more | any outline or shadow, first 20 stops |
| Focus not covered | no | no | centre of the element |
| Small screen | no | no sideways scroll at 390 and wider | 320 pixels, on marked pages |
| Edges of input fields | no | no | 3:1 |
| Known faults with a Bug | yes | no, zero faults | no, zero faults |
| Page that did not load | refused | not noticed | not noticed |
| Prepared state | one action before the scan | stored settings, answers of the server | whole project made through the interface |
| Pages | 22, 20 and 1 | 46 | 60 |

The survey said that my-house "wrote its own" check and that the file is identical in the three zohelo repositories. Both hold. It missed the second check of zohelo-bi. The assembly line's own proofs in zohelo-data also call axe on single screens; they belong to the run in progress and stay. Two of its open issues, PORT-014 and PORT-047, are tested by starting the copy itself, so zohelo-data can switch only after that run.

The approved backlog of zohelo changes the copy in four issues (LOOK-005, 008, 010 and 013). With the shared version all four need only the settings and the list, so their texts have to be corrected before they are built.

## 4. Requirements
- **ACC-01 Known rules** (Z, ZB, R-2). Every listed page is searched with the rules for WCAG 2.0, 2.1 and 2.2, level A and AA, at every listed width. More rules can be added.
- **ACC-02 Focus is visible** (ZB, MH, R-3). Going through the page with the Tab key, every stop looks different from the same element without focus, and is on the screen.
- **ACC-03 Focus is not covered** (MH, R-4). No stop is completely covered by something else. Partly covered passes, as the standard says.
- **ACC-04 Small screen** (ZB, MH, R-5). At 320 pixels nothing makes the page scroll sideways. A page that needs two dimensions, such as a drawing or a map, is left out by name and with a reason.
- **ACC-05 Edges of input fields** (MH, R-6). A field whose edge is weaker than 3:1 is reported. It blocks only where a product asks for it, because the standard allows a field that is recognisable in another way.
- **ACC-06 Only a loaded page is judged** (Z). Wrong status, an error of the program, a failed request, a missing main part or an error text means "not checked" and blocks.
- **ACC-07 Known faults** (Z). A serious or critical fault blocks unless its element is on the list of known faults. Every entry of the list has a Bug. What no longer fails is named, so the list shrinks.
- **ACC-08 Prepared state** (Z, ZB, MH). A product can sign in or make data once, store settings, answer requests from files, and open a menu or a dialog before the search. Pages do not influence each other.
- **ACC-09 Nothing is left out silently** (P). Settings with an unknown name, an empty list of pages, a missing build and an exception without a reason are refused. What a rule could not decide, and pages with more stops than were walked through, are named in the report.
- **ACC-10 Report** (Z). A summary by rule and page, a file with everything, and one line for each new fault.
- **ACC-11 Fixed version** (Owner). A repository chooses the version. The rules and the browser belong to it, so the same page gives the same answer in every product.
- **ACC-12 Same command by hand** (Z). It runs on a computer the same way as in the pull request, also against a page that is online.
- **ACC-13 Swap without loss** (P). In the three zohelo repositories the shared version finds at least what the copy finds, with their settings and lists of known faults unchanged.

Not taken over, because they are rules of one product and no accessibility standard: the size of chart texts, the ring of 2 pixels and the pictures for review in zohelo-bi.

## 5. Research
| Id | Finding | Source | Read |
| :--- | :--- | :--- | :--- |
| R-1 | "on average, 57 percent of accessibility issues were completely covered by this automated testing"; counted by number of issues, by the maker of axe | [Deque](https://www.deque.com/blog/automated-testing-study-identifies-57-percent-of-digital-accessibility-issues) | 29 Dec 2026, copy of 28 Dec |
| R-2 | axe has no rule for 2.4.7, 2.4.11, 1.4.10 and 1.4.11, and its WCAG 2.2 rules "are disabled by default" | [Rule descriptions of axe-core](https://github.com/dequelabs/axe-core/blob/develop/doc/rule-descriptions.md) | 29 Dec 2026, copy of 13 Dec |
| R-3 | 2.4.7, AA: "the keyboard focus indicator is visible"; "pixels that are changed to visually indicate when a user interface component is in a focused state"; a bar in a text field counts | [Focus Visible](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html) | 29 Dec 2026 |
| R-4 | 2.4.11, AA: fails only when the element is completely hidden by content of the author (paraphrased) | [Focus Not Obscured](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html) | 29 Dec 2026, copy of 28 Dec |
| R-5 | 1.4.10, AA: "a width equivalent to 320 CSS pixels", "Except for parts of the content which require two-dimensional layout for usage or meaning" | [Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) | 29 Dec 2026 |
| R-6 | 1.4.11, AA: "does not require that controls have a visual boundary indicating the hit area"; needed only when "there is no other visual way to identify the presence of the control" | [Non-text Contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast) | 29 Dec 2026 |

The pages were read through a tool that gives quotes, not on the page itself. No second session tried to disprove them. Finished programs were searched for once; [axe-routes](https://github.com/derblub/axe-routes) and [pa11y-ci](https://github.com/pa11y/pa11y-ci) came up, but their pages were not read, so this file claims nothing about them.
