# Statistics: design

Requirements: `01_SRS.md`. How to use it: `stats/README.md`. All decisions are the architect's.

- **S-1 The code of zohelo-bi, not a library from outside.** It exists, is small, and the rule "a method has to beat the simple one on the past" is its own. A ready library would give other numbers, against STA-01.
- **S-2 The same package as the charts** (`@rutkala-lab/parts`, entry `/stats`), delivered as source. The reasons are C-2 to C-4 in `../chart-library/02_ARCH.md`. A product names one commit for both.
- **S-3 One file for each question** (trend, season, forecast, correlation, convergence) and two for the basics. The lines were moved, not rewritten.
- **S-4 SciPy and statsmodels as judges.** They run by hand, and their answers are stored, so the tests need no Python. For the forecast, statsmodels goes through the same grid of weights from the same first state.
- **S-5 Results are stored with ten digits.** That shows a changed method and hides how a machine rounds a logarithm.
- **S-6 The faults of section 4 were not repaired in 1.0.0.** The repair changes what a product says, so it is a version of its own: 2.0.0.

## 2.0.0: trend and links
The rules stand in `stats/RULES.md`, the measured tables in `stats/proof/`.

- **S-7 The pace stays, only its certainty changes.** The usual line is still the plainest answer to "how fast". When the careful test sees the opposite direction, no direction is named.
- **S-8 The trend test chooses between a line with carry-over and a walk.** Tried and left: the correction for carry-over alone (too many false answers on walks), always the walk (a clear line in 36 months is then hardly found), the larger of both `p` (the same loss), steps of a whole year (loses most real trends). The limit where it changes over was set by trial on made-up series, so the promise holds for series like those.
- **S-9 Links use Bartlett's correction over all shifts**, each weighed by the pairs that really have a partner there. The number of independent pairs is given out, so a page can show it.
- **S-10 The cases come from a second program.** `stats/cases/make.py` follows the written rule with numpy, SciPy and statsmodels and shares no code with `stats/src`. If both agree, the text is complete enough for a third.
- **S-11 Rates of false answers are measured by hand, not in the tests.** They need minutes and vary by chance; the cases catch a changed rule at once.

**Known limits:** a walk seen through strong noise is still called a trend too often (up to 55%), and a slow line in a series with much carry-over is mostly missed. Looking at longer shifts to recognise the noise was tried and cost too many real trends. Both are named in `stats/RULES.md`, section 6.

## 3.0.0: forecast, growth and more methods
- **S-12 The range is made wider by carry-over and length, not by a fixed factor.** A fixed one was tried: series without carry-over then held 91% of values. The past errors of the forecast were left as a measure, because a short series has too few that are independent.
- **S-13 The season stands in the same table as the line.** So the pace and its certainty come from one model, and gaps need no filling.
- **S-14 STL differs from the usual program in two points.** The season is a mean of the years near by, not a line through them: with 3 to 5 years a line fits any noise, and 14 to 34% of good values then counted for nothing. And it begins with weights from medians: without them one odd value among three years upset the season as much as in the classical method (error 5.2 against 4.0; now 0.8). Without the second point the results equal those of statsmodels.
- **S-15 A leader needs 15 pairs.** Not because false ones are more common below (they are rarer, at most 1.1%), but because real ones are then rarely found (yearly, r 0.9: 15 to 28% with 8 pairs, 77 to 94% with 15), so that among many tried pairs most leaders would be chance.
- **S-16 `beforeAfter` counts, the page judges.** On real series more than half lie outside by chance at 1 in 8 dates (yearly 1 in 4), however many values follow (measured by zohelo).
- **S-17 No second package.** Charts and statistics block each other only when a product names one commit for both. It can name the lab twice, with two commits (bun and npm both install that). Two packages would need a registry or two repositories, for the same result.
- **S-18 The caller sets the limits.** Whether a value can be below zero can't be seen from the numbers: a balance above zero until now may still fall below it.
- **S-19 Widths are chosen on real series that we never see.** `stats/proof/real.ts` runs where the series are and prints shares only. It tests up to 8 end years, because all series share the shocks of the same years, and chooses on one half of the groups and proves on the other.
- **S-20 A link needs two answers: the changes and their steps.** The steps lose a common course, and a curve of the second degree takes out what is left of it (without it, two amounts that both slow down are still linked in up to 93% of short pairs). Tried and left: a line or a curve out of the changes alone (up to 100% false for steep lines), steps over a quarter, half a year or a year (up to 80%), and zohelo's safeguard, a link both in per cent and in plain changes. That one holds for lines (at most 5%), but not when both slow down or speed up (42 to 100%), and loses real links where one amount grows much more than the other: at r 0.9 it finds 6% at 60 months and 33% at 120, this rule 96% and 100%. In 15 yearly values the safeguard finds more (r 0.7: 75% against 36%). 400 pairs for each of these numbers.
- **S-21 A forecast that runs on beyond a limit gives way.** "Same as a year ago" is always within the limits, so an answer with an honest range stays. No answer at all would hide that the values are near their limit.

## Proof of STA-01
All 14 functions, old beside new, on 60,400 calls with random series (short, flat, with gaps, around zero): no result differs in any digit. How zohelo-bi itself was compared stands in its pull request.

**Not checked:** real published series. zohelo compares 2.0.0 with its real data before readers see it.
