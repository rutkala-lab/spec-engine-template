# Web page theme: design

Requirements: `01_SRS.md`. How to use it: `theme/README.md`. Technical decisions are the architect's; the look is the owner's.

- **W-1 The newspaper look, not the blue one.** The owner picked it on 29 Dec 2026 between two pictures of the same page. The portal's look is made for tools with a side bar, and the portal keeps it for now.
- **W-2 Plain CSS with names, not components.** Products use Astro, React and plain pages; CSS with classes serves all of them, and a site can take only the names.
- **W-3 Kept from zohelo:** grounds, ink, teal `#2c6e76`, lines, the three typefaces, the first two chart colours, width 1168 with a side column of 340, white header of 70 pixels with a firm line, key figures under a teal line, lists with thin lines.
- **W-4 Changed or added:** one filled and one outlined button; tinted and dark sections; a boxed card; three more chart colours; fluid title sizes; the darker edge of fields, because zohelo's line is too weak for them. zohelo tells two lines apart by a broken line; in the lab's charts a broken line means a forecast, so point shapes do that.
- **W-5 Chart colours were searched by script.** The nearest pair is 12 apart in Oklab times 100 for every way of seeing colours; in the lab's present light set it is 5.8. A test holds 11.
- **W-6 The files of the letters are in the folder** (all SIL Open Font License 1.1), so no site asks another address and no build step is needed.
- **W-7 Logos are outlines made by fontkit** (MIT), used only on the maker's computer.
- **W-8 Dark never switches by itself**, because a site has to be tried in dark first.
