/** Columns of every stored table, as the product builds them on its samples: `{"silver.rates": ["day", "value"]}`. */
export type Tables = Record<string, string[]>;

function tables(json: string | undefined): Tables | undefined {
  try {
    const value = JSON.parse(json ?? '') as unknown;
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
    return Object.values(value).every((v) => Array.isArray(v) && v.every((c) => typeof c === 'string')) ? (value as Tables) : undefined;
  } catch {
    return undefined;
  }
}

/** What a change would take away from stored data. When it cannot be told, the owner decides. */
export function lossReasons(main: string | undefined, change: string | undefined): string[] {
  const before = tables(main);
  const after = tables(change);
  if (!before || !after) return ['the stored tables before and after the change could not be compared'];
  return Object.entries(before).flatMap(([table, columns]) => {
    if (!after[table]) return [`stored table is dropped: ${table}`];
    const gone = columns.filter((c) => !after[table]!.includes(c));
    return gone.length ? [`stored columns are dropped: ${table}: ${gone.join(', ')}`] : [];
  });
}
