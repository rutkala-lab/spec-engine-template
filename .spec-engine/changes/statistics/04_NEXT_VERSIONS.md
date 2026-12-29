# Statistics: plan of the next versions

**3.3.0: a forecast range that holds on real series** (STA-15). zohelo runs `stats/proof/real.ts` on its published series; the widths follow from its result. The likely cause for yearly series, seen on made-up ones: growth that goes on by itself, from the second year ahead on.

Known limits that a later version could take up, each named in `stats/RULES.md`, section 6:

- a walk seen through strong noise is called a trend too often;
- a link in under 25 yearly values is mostly missed, and so is a slow link under much noise;
- three odd values in three or four years can still upset the season of `stl`.
