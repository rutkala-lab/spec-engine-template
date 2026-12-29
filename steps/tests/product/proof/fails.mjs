import { check } from "../../../index.mjs";
const given = [{ start: "/" }];

// Each of these is wrong on purpose; the word behind the number is what the check must say about it.
await check([
  { case: "S-1 text", given, then: [{ text: "@place", is: "away" }] },
  { case: "S-2 see", given, then: [{ see: "no such words" }] },
  { case: "S-3 gone", given, then: [{ gone: "button Add" }, { see: "Shelf" }] },
  { case: "S-4 press", given, then: [{ press: "button Remove" }, { see: "Shelf" }] },
  { case: "S-5 twice", given, then: [{ press: "button" }, { see: "Shelf" }] },
  { case: "S-6 cut", given, then: [{ reach: "@cut >> button" }] },
  { case: "S-7 covered", given, then: [{ reach: "@covered >> button" }] },
  { case: "S-8 visible", given, then: [{ visible: "@end" }] },
  { case: "S-9 nothing", given, then: [{ reach: "button Remove" }] },
  { case: "S-10 throws", given, then: [{ call: "app/src/shelf.ts add", with: ["Emma"], throws: "needs a name" }] },
  { case: "S-11 other error", given, then: [{ call: "app/src/shelf.ts add", with: [""], throws: "no room" }] },
  { case: "S-12 no file", given, then: [{ call: "app/src/none.ts add", is: 1 }] },
  { case: "S-13 no function", given, then: [{ call: "app/src/shelf.ts remove", is: 1 }] },
  { case: "S-14 lacks", given, then: [{ choices: "field Kind", lacks: "Atlas", has: "Novel" }] },
  { case: "S-15 exit", then: [{ run: "node app/list.mjs left 1", is: "" }] },
  { case: "S-16 output", then: [{ run: "node app/list.mjs left", is: "" }] },
  { case: "S-17 page error", given, then: [{ press: "Shake" }, { see: "no such words" }] },
  { case: "S-18 min", given, then: [{ height: "@cut >> button", min: 44 }] },
  { case: "S-19 right", given, then: [{ see: "Shelf" }] },
]);
