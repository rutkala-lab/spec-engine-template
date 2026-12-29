export const kept: string[] = [];
export const add = (name: string) => {
  if (!name) throw new Error("A book needs a name");
  kept.push(name);
  return { place: kept.length, name };
};
export const books = () => kept;
/** A thing with a function of its own, which cannot leave the page. */
export const counter = (from: number) => ({ at: from, next: (by: number) => (from += by) });
export const later = () => new Promise((done) => setTimeout(() => done("late"), 50));
