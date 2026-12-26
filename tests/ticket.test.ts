import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseTicket, renderTicket, type Ticket } from '../src/ticket/format.js';

const ticket: Ticket = {
  goal: 'Show totals', module: 'basket', feature: 'totals', uses: [{ kind: 'package', name: '@scope/money' }, { kind: 'table', name: 'orders' }], read: ['src/b.ts'],
  requirements: ['FR-001'], change: ['src/a.ts'], create: ['src/c.ts'], startedBy: ['src/a.ts'], remove: ['old'], divide: ['src/a.ts'],
  scenarios: [{ id: 'S-1', given: 'a list', when: 'opened', then: 'a total shows', examples: [{ input: '[{"price":5}, {"price":2}]', result: 'total: 7.00' }, { input: '[]', result: 'total: 0.00' }] }], severity: 'annoyance', blockedBy: [3],
};

test('S-CORE-003-1 rendered text is unchanged by a parse and render', () => {
  const text = renderTicket(ticket);
  assert.equal(renderTicket(parseTicket(text)), text);
  assert.deepEqual(parseTicket(text), ticket);
  assert.doesNotThrow(() => parseTicket(readFileSync('templates/ticket.md', 'utf8')));
});

test('S-CORE-003-2 a body without scenarios names the section', () => {
  const text = renderTicket(ticket).replace(/## Scenarios\n.*\n/, '');
  assert.throws(() => parseTicket(text), /missing section: Scenarios/);
});

test('S-FMT-001-1 a ticket without a module or feature names the section', () => {
  assert.throws(() => parseTicket(renderTicket(ticket).replace(/## Module\n.*\n/, '')), /missing section: Module/);
  assert.throws(() => parseTicket(renderTicket(ticket).replace(/## Feature\n.*\n/, '')), /missing section: Feature/);
  assert.throws(() => parseTicket(renderTicket({ ...ticket, module: '' })), /missing section: Module/);
  assert.throws(() => parseTicket(renderTicket(ticket).replace('## Module\nbasket', '## Module\nbasket\norders')), /one module/);
});

test('S-FMT-001-2 nothing is lost when a ticket with all sections is written and parsed again', () => {
  assert.deepEqual(parseTicket(renderTicket(ticket)), ticket);
  const bare: Ticket = { ...ticket, uses: [], read: [], blockedBy: [] };
  assert.deepEqual(parseTicket(renderTicket(bare)), bare);
});

test('S-FMT-001-4 a scenario without an example names the scenario', () => {
  assert.throws(() => parseTicket(renderTicket(ticket).replace(/ \| Example .*/, '')), /S-1 has no example/);
  assert.throws(() => parseTicket(renderTicket(ticket).replaceAll(' => ', ' gives ')), /S-1 has an example without a result/);
});

test('a use names its kind', () => {
  assert.throws(() => parseTicket(renderTicket(ticket).replace('- table: orders', '- orders')), /bad use: orders/);
  assert.throws(() => parseTicket(renderTicket(ticket).replace('- table: orders', '- idea: orders')), /bad use: idea: orders/);
});

test('text that would be read back differently is refused when it is written', () => {
  const s = ticket.scenarios[0]!;
  assert.throws(() => renderTicket({ ...ticket, scenarios: [{ ...s, then: 'a | b' }] }), /S-1/);
  assert.throws(() => renderTicket({ ...ticket, scenarios: [{ ...s, examples: [{ input: 'a => b', result: 'c' }] }] }), /S-1/);
});
