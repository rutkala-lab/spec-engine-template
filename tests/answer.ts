type Edit = { find: string; replace: string };
/** An answer of the coder as the model writes it: a marked part for each file, two for each edit. */
export const answered = (files: Record<string, string | Edit[]>): string => `${Object.entries(files).flatMap(([path, v]) =>
  (typeof v === 'string' ? [`@@@ ${path}\n${v.replace(/\n$/, '')}`] : v.map((e) => `@@@ ${path} find\n${e.find}\n@@@ replace${e.replace && `\n${e.replace}`}`))).join('\n')}\n@@@ end\n`;
