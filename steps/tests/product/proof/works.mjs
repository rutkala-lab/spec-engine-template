import { check } from "../../../index.mjs";
const SHELF = "app/src/shelf.ts";
const open = { start: "/" };

await check([
  {
    case: "S-1 a person adds a book",
    given: [open, { see: "Shelf" }, { gone: "listitem" }],
    then: [
      { type: "Emma", into: "field Name" },
      { value: "field Name", is: "Emma" },
      { press: "Add" },
      { see: "Emma", in: "listitem" },
      { count: "listitem", is: 1 },
      { text: "listitem", is: "Emma: 1 200,5 g", matches: "^Emma" },
      { texts: "listitem", has: "Emma: 1 200,5 g", lacks: "Emma" },
      { attribute: "aria-pressed", of: "button Add", is: "true" },
      { stored: "last", is: "Emma", keep: "last" },
      { call: `${SHELF} books`, is: ["{last}"] },
    ],
  },
  { case: "S-2 each case begins anew", given: [open, { see: "Shelf" }], then: [{ call: `${SHELF} books`, is: [] }, { stored: "last", is: null }] },
  {
    case: "S-3 keys, a choice, an address and a reload",
    given: [{ start: "/", stored: { last: "Ulysses" } }],
    then: [
      { type: "x", into: "field Name" }, { keys: "Escape" }, { value: "field Name", is: "" },
      { choices: "field Kind", is: ["Novel", "Atlas"] }, { choose: "Atlas", in: "field Kind" }, { value: "field Kind", is: "Atlas" },
      { stored: "last", is: "Ulysses" }, { reload: true }, { value: "field Kind", is: "Novel" }, { address: true, is: "/" },
    ],
  },
  { case: "S-4 an address behind the # changes the page it is on", given: [open, { call: `${SHELF} add`, with: ["Emma"] }, { start: "/#/two" }], then: [{ text: "@place", is: "#/two" }, { call: `${SHELF} books`, is: ["Emma"] }] },
  { case: "S-5 the clock stands on a fixed day and nothing outside is reached", given: [open], then: [{ text: "@today", is: "2026-01-15" }, { text: "@news", is: "offline" }] },
  {
    case: "S-6 the day, the language and an answer are chosen",
    given: [{ start: "/", clock: "2027-03-01T10:00:00Z", language: "pl", answers: { "https://news.example/": { text: "rain" } } }],
    then: [{ text: "@today", is: "2027-03-01" }, { text: "@news", is: "rain" }, { stored: "words", is: "pl" }],
  },
  { case: "S-7 a click on a computer", given: [open], then: [{ press: "@map", at: ["25%", 40], with: "Shift" }, { text: "@tapped", is: "mouse 50,40 shift" }] },
  { case: "S-8 a finger on a phone", given: [{ start: "/", screen: "phone" }], then: [{ press: "@map", at: [10, 20] }, { text: "@tapped", is: "touch 10,20" }] },
  {
    case: "S-9 sizes and places",
    given: [open],
    then: [
      { visible: "button Add" }, { reach: "@scrolls >> button" }, { reach: "@end" },
      { height: "@cut >> button", is: 20 }, { width: "@cut >> button", min: 150, max: 150 },
      { rows: "@scrolls >> button", is: 1 }, { rows: "@stacked >> button", is: 2 }, { text: "button >> nth 2", is: "Shake" },
    ],
  },
  {
    case: "S-10 files of the product alone",
    given: [{ call: `${SHELF} counter`, with: [5], keep: "counter" }],
    then: [
      { call: "{counter}.next", with: [2], is: 7 }, { call: `${SHELF} later`, is: "late" }, { call: `${SHELF} kept`, is: [] },
      { call: `${SHELF} add`, with: [""], throws: "needs a name" }, { call: `${SHELF} add`, with: ["Emma"], has: { place: 1 } },
      { mount: "proof/worlds/two.tsx Two", with: { words: "pressed" } }, { press: "pressed 0 of 1" }, { see: "pressed 1 of 1" },
    ],
  },
  { case: "S-11 a program of the product", then: [{ run: "node app/list.mjs", is: "" }, { run: "node app/list.mjs books", is: "read books" }, { run: "node app/list.mjs books 3", exit: 3 }] },
]);
