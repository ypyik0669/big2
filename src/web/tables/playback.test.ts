import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { TableView } from '../../shared/protocol.ts';
import { Playback } from './playback.ts';

const table = (seq: number, events: unknown[] = [seq], change: Partial<TableView> = {}): TableView => ({
  game: 'gate', seq, yourSeat: 0, view: { at: seq }, events, ask: null, turn: null, deadline: null, since: null, nextAt: null, ready: [], serverNow: 0, commit: 'a', ...change,
});
/** Writes down what is shown, and lets the test say when an animation has ended. */
function stand() {
  const shown: string[] = [];
  const ends: (() => void)[] = [];
  const playback = new Playback({
    play: ({ seq }) => {
      shown.push(`play ${seq}`);
      return new Promise((done) => ends.push(done));
    },
    stand: ({ seq }) => shown.push(`stand ${seq}`),
    clock: ({ seq, ready }) => shown.push(`clock ${seq}${ready.length ? ` ready ${ready}` : ''}`),
  });
  return {
    playback,
    shown,
    end: async () => {
      ends.shift()!();
      await new Promise((done) => setTimeout(done));
    },
  };
}

test('what happens is shown one after the other, each once the one before has ended', async () => {
  const { playback, shown, end } = stand();
  playback.push(table(1));
  playback.push(table(2));
  assert.deepEqual(shown, ['play 1']);
  await end();
  assert.deepEqual(shown, ['play 1', 'play 2']);
  await end();
  playback.push(table(3));
  assert.deepEqual(shown, ['play 1', 'play 2', 'play 3']);
});

test('a page that has just arrived sees the table as it is', () => {
  const { playback, shown } = stand();
  playback.push(table(40, []));
  assert.deepEqual(shown, ['stand 40']);
});

test('only a clock or somebody’s wish to go on has changed: nothing is played again', async () => {
  const { playback, shown, end } = stand();
  playback.push(table(1));
  playback.push(table(1, [], { ready: [2] }));
  assert.deepEqual(shown, ['play 1']);
  await end();
  assert.deepEqual(shown, ['play 1', 'clock 1 ready 2']);
  playback.push(table(1, [], { ready: [1, 2] }));
  assert.deepEqual(shown.at(-1), 'clock 1 ready 1,2');
});

test('after a gap the table is put as it is now, and what was under way is dropped', async () => {
  const { playback, shown, end } = stand();
  playback.push(table(1));
  playback.push(table(2));
  playback.push(table(9, []));
  assert.deepEqual(shown, ['play 1', 'stand 9']);
  // The one that was dropped ends all the same, and nobody minds.
  await end();
  playback.push(table(10));
  assert.deepEqual(shown, ['play 1', 'stand 9', 'play 10']);
});

test('a table that is too far behind catches up at once', async () => {
  const { playback, shown, end } = stand();
  for (let seq = 1; seq <= 7; seq++) playback.push(table(seq));
  await end();
  assert.deepEqual(shown, ['play 1', 'stand 7']);
  playback.push(table(8));
  assert.equal(shown.at(-1), 'play 8');
});

test('a phone that was put away shows the table as it is now', () => {
  const { playback, shown } = stand();
  playback.push(table(1));
  playback.push(table(2));
  playback.catchUp();
  assert.deepEqual(shown, ['play 1', 'stand 2']);
  playback.catchUp();
  assert.deepEqual(shown, ['play 1', 'stand 2'], 'there is nothing to catch up with');
});

test('a phone that was put away in the middle of the last thing that happened does not stay in it', () => {
  const { playback, shown } = stand();
  playback.push(table(1));
  playback.catchUp();
  assert.deepEqual(shown, ['play 1', 'stand 1']);
});

test('a new session begins from the start, whatever was under way', async () => {
  const { playback, shown, end } = stand();
  playback.push(table(30));
  playback.push(table(31));
  playback.push(table(1, [1], { commit: 'b' }));
  assert.deepEqual(shown, ['play 30', 'stand 31', 'play 1']);
  await end();
  await end();
  assert.deepEqual(shown, ['play 30', 'stand 31', 'play 1']);
});

test('if the end of the last session is still being shown, it is over at once: later it would put its own table back', () => {
  const { playback, shown } = stand();
  playback.push(table(9));
  playback.push(table(1, [1], { commit: 'b' }));
  assert.deepEqual(shown, ['play 9', 'stand 9', 'play 1']);
});

test('after catching up, a change of clocks is only that', () => {
  const { playback, shown } = stand();
  playback.push(table(4, []));
  playback.push(table(9, []));
  playback.push(table(9, [], { ready: [1] }));
  // Another session happens to be at the same number.
  playback.push(table(9, [], { commit: 'b' }));
  assert.deepEqual(shown, ['stand 4', 'stand 9', 'clock 9 ready 1', 'stand 9']);
});

test('it knows whether something is still being shown', async () => {
  const { playback, end } = stand();
  assert.equal(playback.busy, false);
  playback.push(table(1));
  assert.equal(playback.busy, true);
  await end();
  assert.equal(playback.busy, false);
});

test('an animation that breaks leaves the table as it should be', async () => {
  const shown: string[] = [];
  const problems: unknown[] = [];
  const playback = new Playback({
    play: () => Promise.reject(new Error('no such card')),
    stand: ({ seq }) => shown.push(`stand ${seq}`),
    clock: () => {},
    report: (error) => problems.push(error),
  });
  playback.push(table(1));
  await new Promise((done) => setTimeout(done));
  assert.deepEqual([shown, problems.length, playback.busy], [['stand 1'], 1, false]);
});
