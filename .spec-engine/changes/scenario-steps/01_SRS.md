# Scenario checks from written steps: requirements

What and why. A change to the framework itself (`LIFECYCLE.md`, Exception); `src/gates/` was not run. Sources: **L** = `LIFECYCLE.md`, step 2, point 11, and `CHECK_GUIDE.md`, kind 2 (tests must save tokens; one shared program runs exact steps). **T** = ten checks that [my-house](https://github.com/rutkala-personal/my-house) had written by hand, and their issues, 29 Dec 2026. **P** = proposed by the architect.

## 1. Purpose
Most issues of an application are about something a person can see or a function gives. Each such check used to be a program with its own server, browser and waiting. A list of steps says the same in half the text, and the hard parts are written and tested once (L).

## 2. Requirements
- **ST-01** A check is a list of cases; a case is what is there, and what must then hold (L).
- **ST-02** It fits the assembly line as it stands: same output, same rules C-01 to C-04, same search for small faults (`breaks`) (L).
- **ST-03** A mistake in the set-up never looks like a feature that is missing (P: C-03 cannot tell the two apart).
- **ST-04** A case that would hold on an empty page is refused (L: a weak check lets wrong work through).
- **ST-05** No network, no clock of today, no key (L).
- **ST-06** The steps the ten checks need: open the application or one component, on a computer, a tablet and a phone, in a language; press, tap, type, choose; read texts, choices, stored values, sizes and places; call a function; run a program (T).
- **ST-07** A product adds steps of its own as functions, without a change here (T).
- **ST-08** Each product names a fixed commit (L).

## 3. Result on the ten checks, 29 Dec 2026
Both kinds were run on the same commit of my-house, one after another on the same machine. The ten were chosen by my-house.

| | Written by hand | From steps |
| :--- | :--- | :--- |
| Characters of the ten checks | 18,133 | 8,900 |
| Characters of the shared helpers of the product | 7,799 | 8,300 |
| Time for all ten | 95 s | 51 s |
| Fail on today's code | 10 of 10 | 10 of 10 |
| Accepted by the review (C-01 to C-04) | not tried | 10 of 10 |

While the ten were written, five wrong set-ups ended as broken and none as a failed case. One wrong step in `given` held by accident (`count` in place of `text`) and showed itself one step later.

**Not checked:** that the ten pass once the issues are built, because no issue is coded only to try its check (`CHECK_GUIDE.md`, point 5). The program's own tests show passing steps. The ten checks of the two kinds do not hold exactly the same cases: the one by hand for the dark theme also asks that every colour is defined again.
