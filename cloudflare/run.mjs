#!/usr/bin/env node
// The command: node run.mjs --config <settings> [--live] [--check] [--after --branch <name>]. See cloudflare/README.md.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { messages, setup } from './setup.mjs';

try {
  const { values } = parseArgs({
    options: { config: { type: 'string' }, live: { type: 'boolean' }, check: { type: 'boolean' }, after: { type: 'boolean' }, branch: { type: 'string' } },
  });
  if (!values.config) throw new Error('--config names the settings of the product');
  const settings = (await import(pathToFileURL(resolve(values.config)).href)).default;
  await setup(settings, values);
} catch (error) {
  messages(new Set(), console.log, !!process.env.GITHUB_ACTIONS).error('cloudflare', error.message);
  process.exitCode = 1;
}
