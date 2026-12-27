import assert from 'node:assert/strict';
import test from 'node:test';
import { switchesFrom } from '../src/control/pause.js';
import { pickNext, type Queued } from '../src/scheduler.js';

const tickets: Queued[] = [{ number: 1, state: 'working', severity: 'none', blockedBy: [], files: [] }, { number: 2, state: 'ready', severity: 'none', blockedBy: [], files: [] }];
const finished: Queued[] = [{ ...tickets[0]!, state: 'live' }, tickets[1]!];

test('S-CTL-001-1 pause leaves the ticket in work and starts no new one', () => {
  const paused = switchesFrom({ LINE_PAUSED: 'true' });
  assert.deepEqual(pickNext(tickets, paused), []);
  assert.deepEqual(pickNext(finished, paused), []);
  assert.equal(tickets[0]!.state, 'working');
});

test('S-CTL-001-2 after resume the scheduler runs', () => {
  assert.deepEqual(pickNext(finished, switchesFrom({ LINE_PAUSED: 'false' })), [2]);
});
