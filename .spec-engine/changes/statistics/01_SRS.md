# Statistics: requirements

What and why. A change to the framework itself (`LIFECYCLE.md`, Exception); `src/gates/` was not run. Sources: **Owner** = decision card "Approve moving the ten ready candidates into the lab?", answer "All ten, in the listed order", 29 Dec 2026. **BI** = zohelo-bi, `packages/stats`, read and run at `f3bcddc` on 29 Dec 2026. **P** = proposed by the architect.

## 1. Purpose
A wrong statistic looks as good as a right one. One shared version, checked once against other programs, gives every product the same answer to the same question.

## 2. Weak points
- **One product uses it today**, as with the charts. The gain comes with the second one.
- **Three faults moved along** with 1.0.0 (section 4), because no result of a product could change with the move. 2.0.0 repairs them.
- **TypeScript only.** zohelo-data plans analyses of its own in Python (its issues KITS-009 to 012 and 021), partly with other methods. The two can then give different answers about the same series. 2.0.0 begins to solve it: the rules for trend and links stand in words, with cases that a Python program can run.

## 3. As it was
The survey named it free of dependencies and of zohelo. Checked: true, but for the name in the first comment. 443 lines, 14 functions, 10 tests, all pass. A search for the same methods in zohelo, zohelo-data, my-house and job-radar found no second version in use. The chart library has a small line fit and a median of its own for drawing; they stay there, because a change would touch drawings for no gain.

## 4. Faults found
| Id | Fault | Seen how | What a reader could see |
| :--- | :--- | :--- | :--- |
| W-1 | A series whose values are all equal can get `p` = 0 (certain) and `r2` = 1 | 24 values of 5.75 | "falling by 0.0 a year" in place of "no clear trend" |
| W-2 | `p` of a correlation takes changes against a year ago as independent, though neighbours share eleven of twelve months | 2,000 made-up pairs of unrelated walks: `p` below 0.05 in 50% of monthly, 24% of quarterly and 5% of yearly pairs | "confidence: very high" for a link that is not there |
| W-3 | `p` of a trend takes neighbouring values as independent | 2,000 made-up series without a trend in each cell: `p` below 0.05 in 26% at carry-over 0.5, 64 to 67% at 0.9 and 80 to 92% of random walks | "rising by 1.2% a year on average" for a series without a direction |

The band of the forecast was tried as well: on made-up yearly walks, 77 to 81% of later values lay inside the 80% band, as they should.

## 5. Requirements
- **STA-01 Nothing changes for readers** (Owner's limit through the coordinator). The same input gives the same result as in zohelo-bi, to the last digit.
- **STA-02 No product and no package in it** (Owner, BI).
- **STA-03 Checked by others** (P). Every method agrees with a program that shares no code with it.
- **STA-04 A change is seen** (P). A test names the series whose result changed.
- **STA-05 Fixed version** (Owner). A repository names the commit.
- **STA-06 The guide says when not to trust a result** (P).
- **STA-07 Few false directions and links** (zohelo, through the coordinator, 29 Dec 2026). At most about 5% where nothing is there, for a carry-over from 0 to 1 and 36 to 240 months. Where a short series can't give an answer, `p` says so. How often a real trend or link is still found is measured too.
- **STA-08 One rule for two languages** (zohelo, as above). The rule stands in words, with cases as plain data, so that a program in Python reaches the same answers without this package.
- **STA-09 A flat series has no direction, no link and no season** (W-1).
