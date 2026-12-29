# Statistics: design

Requirements: `01_SRS.md`. How to use it: `stats/README.md`. All decisions are the architect's.

- **S-1 The code of zohelo-bi, not a library from outside.** It exists, is small, and the rule "a method has to beat the simple one on the past" is its own. A ready library would give other numbers, against STA-01.
- **S-2 The same package as the charts** (`@rutkala-lab/parts`, entry `/stats`), delivered as source. The reasons are C-2 to C-4 in `../chart-library/02_ARCH.md`. A product names one commit for both.
- **S-3 One file for each question** (trend, season, forecast, correlation, convergence) and two for the basics. The lines were moved, not rewritten.
- **S-4 SciPy and statsmodels as judges.** They run by hand, and their answers are stored, so the tests need no Python. For the forecast, statsmodels goes through the same grid of weights from the same first state.
- **S-5 Results are stored with ten digits.** That shows a changed method and hides how a machine rounds a logarithm.
- **S-6 The faults W-1 and W-2 are not repaired in 1.0.0.** The repair changes what a product says, so it is a version of its own. For W-1: `p` = 1 and `r2` = 0 when all values are equal. For W-2: count fewer independent pairs when neighbours resemble each other (Bartlett's correction).

## Proof of STA-01
All 14 functions, old beside new, on 60,400 calls with random series (short, flat, with gaps, around zero): no result differs in any digit. How zohelo-bi itself was compared stands in its pull request.

**Not checked:** real published series; W-2 on the pairs that readers choose.
