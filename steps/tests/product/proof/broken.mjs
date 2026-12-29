import { check } from "../../../index.mjs";

await check([
  { case: "S-1 a wrong set-up", given: [{ start: "/" }, { press: "button Remove" }], then: [{ see: "Shelf" }] },
  { case: "S-2 a right one", given: [{ start: "/" }], then: [{ see: "Shelf" }] },
]);
