type Edit = { first: number; last: number; replace: string };
/** An answer of the coder as the model writes it: a marked part for each file or edit. */
export const answered = (files: Record<string, string | Edit[]>): string => `${Object.entries(files).flatMap(([path, v]) =>
  (typeof v === 'string' ? [`@@@ ${path}\n${v.replace(/\n$/, '')}`] : v.map((e) => `@@@ ${path} ${e.first}-${e.last}${e.replace ? `\n${e.replace.replace(/\n$/, '')}` : ''}`))).join('\n')}\n@@@ end\n`;
