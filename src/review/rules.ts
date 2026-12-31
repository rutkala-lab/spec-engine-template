import { readFileSync, writeFileSync } from 'node:fs';

/**
 * How small an issue is (owner, 28 Dec 2026: as atomic as possible, and one issue that is too big refuses the backlog).
 * Counted on the 65 issues the cheap model was asked that day: inside these limits 19 of 19 passed within three answers,
 * over them 19 of 46. The limits were chosen on the same issues, so every run counts both sides again.
 */
export const LIMITS = { files: 2, scenarios: 3, scenariosOfTwo: 2, checkChars: 7_000, readBytes: 60_000 };

/** GitHub allows this many "blocked by" and this many "blocking" links on one issue (changelog of 21 Aug 2025). */
export const LINKS = 50;

/** So many issues go live as one at most: such a group cannot be halved, and all of it goes back when one is wrong. */
export const TOGETHER = 5;

/** Words that leave the decision to the coder. */
export const OPEN_WORDS = ['if needed', 'as needed', 'if necessary', 'if possible', 'where possible', 'if appropriate', 'as appropriate', 'where appropriate', 'and so on', 'etc', 'to be decided', 'TBD', 'TODO', 'user-friendly', 'easy to use'];

/**
 * The mandatory rules for one issue. This is the only place they are written: ISSUE_RULES.md is printed from here,
 * and every fault of the reviews starts with one of these numbers.
 */
export const RULES = {
  'F-01': 'Every part is there, once. A part with nothing in it says so.',
  'F-02': 'It names exactly one module and one feature.',
  'F-03': 'It names at least one requirement, and each one is in the specification.',
  'F-04': 'It names at least one file. Every path lies inside the repository and is named once.',
  'F-05': 'A file to change, read or remove exists when the issue starts: now, or made by an issue it waits for. For a file to read it is enough that its names are agreed in `.assembly/agreed/`.',
  'F-06': 'A new file does not exist yet, and no other issue creates the same one.',
  'F-07': 'A removed file is not also changed or read by the same issue.',
  'F-08': 'It divides at most one file, and that issue creates at least one new file.',
  'F-09': 'It has at least one scenario, each with given, when and then.',
  'F-10': 'Every scenario has an example with the exact input and the exact result.',
  'F-11': 'A scenario number is used once in the whole backlog.',
  'F-12': 'What it uses, its severity and the issues it waits for or goes live with are written in the fixed form.',
  'F-13': `It leaves nothing open. Refused words: ${OPEN_WORDS.join(', ')}.`,
  'F-14': 'A new program says what starts it: a file of this issue, a file it reads, a later issue, or a command run by hand. A document or the new program itself is no answer.',
  'F-15': 'Every issue it waits for is merged. Until then it waits; this is not a rework.',

  'T-01': `The coder writes at most ${LIMITS.files} files. Not counted, because the coder does not write them: the check, documents, lists of steps (steps.yaml), tables (.csv), other lists the architect prepared, files only a tool writes, removed files.`,
  'T-02': `It has at most ${LIMITS.scenarios} scenarios, and at most ${LIMITS.scenariosOfTwo} when the coder writes two files. An issue that divides a file may have ${LIMITS.scenarios}: it writes nothing new.`,
  'T-03': `The coder reads at most ${LIMITS.readBytes.toLocaleString('en-US')} bytes. The one file to divide, and files only a tool writes, do not count.`,

  'C-01': 'Every scenario has its own case in the check of the issue. The architect writes the check, never the coder. An issue that divides a file may leave it out: it changes no behaviour, so the tests that exist are the proof.',
  'C-02': 'The check holds the exact result of every example.',
  'C-03': 'Before the coding, the check runs to its end and at least one case of every scenario fails. A check that crashes or passes already proves nothing.',
  'C-04': `The check of an issue is shorter than ${LIMITS.checkChars.toLocaleString('en-US')} characters. A longer one shows that the issue is too big: it is split, with its check.`,
  'C-05': 'The check writes only into a temporary folder, never into the product, not even for a moment: other checks read the product at the same time.',

  'A-01': 'Its module is in the closed design.',
  'A-02': 'Every file it changes, creates or removes lies inside its module.',
  'A-03': 'Every table, tool, package, key and data format it uses is in the closed design.',

  'B-01': 'An issue number is used once.',
  'B-02': 'It waits only for issues that exist and stand before it.',
  'B-03': 'Its module and feature are in the specification, and its requirements belong to that feature or to the whole product.',
  'B-04': 'It belongs to a release, and the releases stand in order.',
  'B-05': 'Inside a release the core comes before the modules, and the core never depends on a module or waits for one of the same or a later release. What an earlier release made is there already.',
  'B-06': 'Every requirement that is not built yet has an issue, or stands in `releases.json` under the later release that writes its issues.',
  'B-07': 'When one issue creates or removes a file and another uses it, one of them waits for the other.',
  'B-08': 'After a file is removed, no file that stays still names it. Specifications and designs may, because they tell the history. A workflow that names it is reported to the architect, who changes it before the run.',
  'B-09': 'A file named in its text and made by another issue exists by then: it waits for that issue.',
  'B-10': 'When its text speaks of another issue, it gives the number of that issue.',
  'B-11': 'The design has exactly the modules of the specification.',
  'B-12': 'Every requirement leads to its source, and the research behind it is complete.',
  'B-13': 'One AI reading of the whole backlog was done, it quotes the issue word for word, and every note has an answer.',
  'B-14': 'Every standard element of the product type (`elements/`) is covered by a requirement of the specification, or a reason says why the product goes without it. Holds for a product whose `state.json` names its sets.',
  'B-15': 'The feasibility study gives every requirement a way: build it, reuse it from another product of ours, or take a part of others, with the reason. No way removes a requirement, so what is reused or taken still has an issue that connects and tests it (B-06). Holds for the same products as B-14.',
  'B-16': `At most ${LINKS} issues wait directly for the same one, and an issue waits directly for at most ${LINKS}. GitHub shows every such link on the issue and allows no more. What follows from other links does not count.`,
  'B-17': `Issues that only pass the product's tests together say so: the later one names the earlier one in \`lands_with\`. They stand in the same release, at most ${TOGETHER} go together, and each still passes its own check without the others that come after it.`,

  'R-01': 'It can be read in one way only.',
  'R-02': 'It asks for what its requirement says, no more and no less.',
  'R-03': 'It does not contradict another issue.',
  'R-04': 'The result in each example follows from its scenario.',
  'R-05': 'What it says about the product as it is today is true.',
  'R-06': 'When it is done, the change takes effect in a normal run, not only in its own test.',
  'R-07': 'The requirements named for a standard element really bring that element, not something near it.',
} as const;

export type RuleId = keyof typeof RULES;

/** The text of a fault. The number leads back to the list. */
export const fault = (id: RuleId, detail: string): string => `${id} ${detail}`;

const GROUPS: [letter: string, title: string, about: string][] = [
  ['F', 'Formal review', 'By script. Before the backlog is closed, and again when the issue enters the line.'],
  ['T', 'Technical review', 'By script. Is the issue small enough for a cheap model?'],
  ['C', 'Scenario checks', 'By script, when the issue enters the line. A fault goes to the architect at once, because a rework may not touch a check.'],
  ['A', 'Architectural review', 'By script. Does the issue stay inside the closed design?'],
  ['B', 'Review of the whole backlog', 'By script. One issue against all others, the specification and the repository.'],
  ['R', 'What no script can see', 'By one AI session that did not write the issues, once, before the backlog is closed. It only writes notes. The architect corrects the issue or answers the note; an open note stops the backlog (B-13).'],
];

export function renderRules(): string {
  const lines = [
    '# Mandatory rules for an issue', '',
    '<!-- Printed from src/review/rules.ts by `npm run rules`. Do not edit here. -->', '',
    'Every issue passes every rule. There are no exceptions and no warnings: one broken rule refuses the issue, and the script names the rule and the place. The order of the reviews and what happens after a refusal are in `LIFECYCLE.md`.',
  ];
  for (const [letter, title, about] of GROUPS) {
    lines.push('', `## ${title}`, '', about, '', '| Rule | Mandatory |', '| :--- | :--- |');
    for (const [id, text] of Object.entries(RULES)) if (id.startsWith(letter)) lines.push(`| ${id} | ${text} |`);
  }
  return `${lines.join('\n')}\n`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = process.argv[2] ?? 'ISSUE_RULES.md';
  writeFileSync(file, renderRules());
  console.log(`${file}: ${readFileSync(file, 'utf8').split('\n').length} lines`);
}
