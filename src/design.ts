import type { UseKind } from './ticket/format.js';

export interface Module {
  name: string;
  /** folders, or single files, that belong to this module and to no other */
  paths: string[];
  mayImport: string[];
}

/** `.assembly/design.json`: the part of an approved design a script can compare a ticket with. */
export interface Design {
  modules: Module[];
  /** what a ticket may use, by kind; `silver.nbp_*` allows every name that starts so */
  uses: Record<UseKind, string[]>;
  /** folders or files whose change can drop or rewrite stored data; empty when the product stores none */
  storedData: string[];
  /** files or folders only a tool writes and nobody reads; they count against no size limit */
  generated: string[];
}

export class DesignError extends Error {}

const KINDS: UseKind[] = ['table', 'tool', 'package', 'key', 'format'];

function fields(value: unknown, where: string, names: string[]): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new DesignError(`${where} must be an object`);
  const found = value as Record<string, unknown>;
  for (const key of Object.keys(found)) if (!names.includes(key)) throw new DesignError(`unknown field: ${where}.${key}`);
  for (const key of names) if (!(key in found)) throw new DesignError(`missing field: ${where}.${key}`);
  return found;
}

function strings(value: unknown, where: string): string[] {
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string' || !v.trim())) throw new DesignError(`${where} must be a list of strings`);
  return value as string[];
}

export const inside = (path: string, folder: string) => path === folder || path.startsWith(`${folder}/`);

/** Fails closed: anything unexpected refuses the repository. */
export function loadDesign(json: string): Design {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (e) {
    throw new DesignError(`design is not valid JSON: ${(e as Error).message}`);
  }
  const root = fields(parsed, 'design', ['modules', 'uses', 'storedData', 'generated']);
  if (!Array.isArray(root['modules']) || !root['modules'].length) throw new DesignError('design.modules must name at least one module');
  const modules = root['modules'].map((value, i): Module => {
    const m = fields(value, `modules[${i}]`, ['name', 'paths', 'mayImport']);
    if (typeof m['name'] !== 'string' || !m['name'].trim()) throw new DesignError(`modules[${i}].name must be text`);
    const paths = strings(m['paths'], `${m['name']}.paths`).map((p) => p.replace(/\/+$/, ''));
    if (!paths.length || paths.some((p) => !p || p.startsWith('/') || p.split('/').some((x) => x === '..' || x === '.'))) {
      throw new DesignError(`${m['name']}.paths must hold paths inside the repository`);
    }
    return { name: m['name'], paths, mayImport: strings(m['mayImport'], `${m['name']}.mayImport`) };
  });
  const names = modules.map((m) => m.name);
  for (const [i, m] of modules.entries()) {
    if (names.indexOf(m.name) !== i) throw new DesignError(`module is named twice: ${m.name}`);
    for (const other of m.mayImport) if (!names.includes(other)) throw new DesignError(`${m.name} may import an unknown module: ${other}`);
    for (const other of modules.slice(i + 1)) {
      const shared = m.paths.find((a) => other.paths.some((b) => inside(a, b) || inside(b, a)));
      if (shared) throw new DesignError(`${m.name} and ${other.name} both claim ${shared}`);
    }
  }
  const uses = fields(root['uses'], 'uses', KINDS);
  const paths = (key: 'storedData' | 'generated') => strings(root[key], key).map((p) => p.replace(/\/+$/, ''));
  return { modules, storedData: paths('storedData'), generated: paths('generated'), uses: Object.fromEntries(KINDS.map((k) => [k, strings(uses[k], `uses.${k}`)])) as Design['uses'] };
}

export function moduleOf(design: Design, path: string): string | undefined {
  return design.modules.find((m) => m.paths.some((p) => inside(path, p)))?.name;
}

export function mayUse(design: Design, kind: UseKind, name: string): boolean {
  return design.uses[kind].some((u) => (u.endsWith('*') ? name.startsWith(u.slice(0, -1)) : u === name));
}

/** `files` may hold folders: removing a folder touches what lies in it. */
export function touchesStoredData(design: Design, files: string[]): boolean {
  return files.some((f) => design.storedData.some((p) => inside(f, p) || inside(p, f)));
}
