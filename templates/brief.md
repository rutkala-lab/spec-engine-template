# Brief

Paste this into the ideation tool at the end of a discussion:

> Summarise our discussion as a brief for my architect. Use exactly these seven headings: 1. The idea in one paragraph. 2. Who it is for, and which problem it solves. 3. What we found, each point with its link. 4. What we considered and rejected, and why. 5. Open questions. 6. Constraints: what it must respect or must not do. 7. What "done" means for me. Add nothing we did not discuss. Leave out personal details about me.

The answer is filed as `ideas/<topic>.md` (`LIFECYCLE.md`, step 1).

## Research by Claude

Claude searches the web for each brief without the owner (`LIFECYCLE.md`, step 1), with a separate search for each of these:

1. Which products already solve this, and what do their users complain about?
2. What speaks against the claim in the brief that matters most?
3. What do people who start something like this usually miss?
4. Every open question of the brief.

A fact goes into part 3 with its link after Claude opened the source. What could not be found or checked goes into part 5.

**Why Claude does not ask Google AI Mode** (read on 29 Dec 2026):
- Google's [spam policies](https://developers.google.com/search/docs/essentials/spam-policies) (updated 23 Nov 2026) count "automated access to Google Search conducted without express permission" as a violation of these policies and of the Terms of Service.
- Google's [terms](https://policies.google.com/terms) (30 Jul 2026) forbid "using automated means to access content from any of our services" against the instructions in files such as robots.txt, and [that file](https://www.google.com/robots.txt) disallows `/search`.
- The Gemini API with Google Search is no way around it: its [terms](https://ai.google.dev/terms) (23 Mar 2026) do not allow to "analyze, train on, or otherwise learn from" the results, or to collect links by program.
