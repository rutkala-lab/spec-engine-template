# Web page theme: requirements

What and why. A change to the lab itself, so `src/gates/` was not run. **Owner** = his request of 29 Dec 2026 for one reusable layout and one set of colours for all his web pages, taken from zohelo, with logos. **P** = proposed by the architect.

## Weak points
- zohelo has two looks. The website has a newspaper look, which the owner picked there on pictures on 27 Dec 2026 (its `merge.md`, line for issue 350). The portal has a blue one. Which of them he means is open until he picks on a picture.
- With the newspaper look, the portal and its charts stay blue until the owner wants that changed.
- The live sites could not be opened from the working environment. Everything is read from their repositories, and the live website still shows an older mix of the look.

## Requirements
- **WEB-01 One list** (Owner). Colours, letters, sizes and distances stand in one file with names. A script refuses a colour elsewhere in the theme.
- **WEB-02 Layout** (Owner). Page width, rhythm of sections, header, footer and the order of a start page are given, for phone and computer.
- **WEB-03 Shared parts** (Owner, P). What two or more sites need. A part of one site stays there and uses the names.
- **WEB-04 Charts match** (P). The charts of the lab draw with the same list, without a second file.
- **WEB-05 Logos** (Owner). One common style, made by a script from the name. A product with its own logo keeps it.
- **WEB-06 No scripts, no other address** (P, asked by the first user).
- **WEB-07 Readable** (P). Text 4.5 to 1 on every ground, edges of fields and chart colours 3 to 1. Any two chart colours differ for the usual and for the three other ways of seeing colours. No serious fault in the shared accessibility check, light and dark, down to 320 pixels.
- **WEB-08 Print** (P, asked by the first user). A page prints without menu, buttons and grounds.
