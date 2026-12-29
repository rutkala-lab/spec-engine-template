// The one command a tester has: hands the actions to the browser that is kept open, and prints what came of them.
import { connect } from "node:net";
import { join } from "node:path";

const [dir, json] = process.argv.slice(2);
try {
  if (typeof JSON.parse(json ?? "") !== "object") throw new Error();
} catch {
  console.error("one action or a list of actions as JSON, for example '{\"a\":\"look\"}'. Write an apostrophe as \\u0027");
  process.exit(2);
}
const socket = connect(join(dir, "socket"));
socket.on("error", () => {
  console.error("the browser of this test is closed");
  process.exitCode = 1;
});
socket.end(json);
let told = "";
socket.on("data", (part) => (told += part));
socket.on("end", () => {
  if (told) return console.log(told);
  console.error("the browser of this test broke; stop here and say so");
  process.exitCode = 1;
});
