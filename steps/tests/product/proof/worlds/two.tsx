// A helper beside the checks: it lies outside the application and uses its packages.
import { useState } from "react";
import { books } from "../../app/src/shelf";

export function Two({ words }: { words: string }) {
  const [n, set] = useState(0);
  return <button onClick={() => set(n + 1)}>{`${words} ${n} of ${books().length}`}</button>;
}
