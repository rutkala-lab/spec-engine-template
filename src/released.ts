import type { Config } from './config.js';
import type { Call } from './github.js';

/**
 * `"released": false` in the settings of a product says that nobody has it yet: nothing is deployed and nothing is handed
 * out, so no change can break a live product or lose anyone's data. Two rules wait until that ends: the undo tried on the
 * live product, and the copy of stored data before a change. The settings refuse it for a product with a live address, with
 * stored tables or of the type data (src/config.ts), and what GitHub shows is asked before every round, landing and setup.
 */
export const nobodyHasIt = (config: Pick<Config, 'released'>): boolean => config.released === false;

/** Why the settings may not say that nobody has the product. Undefined when nothing speaks against it. */
export async function shownAsReleased(call: Call): Promise<string | undefined> {
  const { has_pages: pages } = await call<{ has_pages?: boolean }>('GET', '');
  if (pages) return 'the settings say "released": false, but GitHub Pages shows this repository to everyone';
  const [release] = (await call<{ draft: boolean; tag_name: string }[]>('GET', '/releases?per_page=10')).filter((r) => !r.draft);
  return release && `the settings say "released": false, but there is a release: ${release.tag_name}`;
}

/** A round and a landing start only when the product was never released, or its undo was tried since. */
export async function mayRun(call: Call, config: Pick<Config, 'released' | 'undoTried'>): Promise<void> {
  const why = nobodyHasIt(config) ? await shownAsReleased(call) : config.undoTried ? undefined : 'the settings no longer say "released": false, so the undo has to be tried once on the live product first: undoTried';
  if (why) throw new Error(why);
}
