import assert from 'node:assert/strict';
import test from 'node:test';
import { pickNext, type Queued } from '../src/scheduler.js';

const on = { paused: false, stopped: false };
const q = (number: number, over: Partial<Queued> = {}): Queued => ({ number, state: 'ready', severity: 'cosmetic', blockedBy: [], files: [], ...over });

test('S-RUN-001-1 data loss is taken before cosmetic', () => {
  assert.deepEqual(pickNext([q(1), q(2, { severity: 'data-loss' })], on), [2]);
});

test("S-RUN-001-2 the owner's priority comes first", () => {
  assert.deepEqual(pickNext([q(1, { severity: 'data-loss' }), q(2, { priority: 1 })], on), [2]);
});

test('S-RUN-001-3 nothing starts while every place is taken', () => {
  assert.deepEqual(pickNext([q(1, { state: 'working' }), q(2)], on), []);
});

test('S-RUN-001-4 a ticket behind a stuck one is skipped', () => {
  assert.deepEqual(pickNext([q(1, { state: 'for-architect' }), q(2, { blockedBy: [1] }), q(3)], on), [3]);
});

test('S-RUN-001-5 an independent ticket is taken while one waits for the owner', () => {
  assert.deepEqual(pickNext([q(1, { state: 'waiting-owner' }), q(2)], on), [2]);
});

test('S-FMT-002-2 a ticket whose blocker is merged may start', () => {
  assert.deepEqual(pickNext([q(1, { state: 'merged' }), q(2, { blockedBy: [1] })], on), [2]);
  assert.deepEqual(pickNext([q(1, { state: 'live' }), q(2, { blockedBy: [1] })], on), [2]);
  assert.deepEqual(pickNext([q(1, { state: 'waiting-owner' }), q(2, { blockedBy: [1] })], on), []);
});

test('several tickets start at once, up to the number of places', () => {
  const all = [q(1), q(2), q(3), q(4, { state: 'working' })];
  assert.deepEqual(pickNext(all, on, 3), [1, 2]);
  assert.deepEqual(pickNext(all, on, 10), [1, 2, 3]);
  assert.deepEqual(pickNext(all, { paused: true, stopped: false }, 10), []);
});

test('two tickets that change the same file never run together', () => {
  assert.deepEqual(pickNext([q(1, { files: ['a', 'b'] }), q(2, { files: ['b'] }), q(3, { files: ['c'] })], on, 10), [1, 3]);
  for (const state of ['working', 'waiting-owner', 'waiting-quota', 'merged'] as const) {
    assert.deepEqual(pickNext([q(1, { state, files: ['a'] }), q(2, { files: ['a'] }), q(3)], on, 10), [3], state);
  }
  assert.deepEqual(pickNext([q(1, { state: 'live', files: ['a'] }), q(2, { files: ['a'] })], on, 10), [2]);
});

test('the ticket with the longest row behind it starts first', () => {
  assert.deepEqual(pickNext([q(1), q(2), q(3, { blockedBy: [2] }), q(4, { blockedBy: [3] }), q(5), q(6, { blockedBy: [5] })], on, 2), [2, 5]);
});
