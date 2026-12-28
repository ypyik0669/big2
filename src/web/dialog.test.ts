import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameFrom, keyIn, tabStop } from './dialog.ts';

const stops = ['sound', 'voice', 'done'];

test('Tab goes round inside a sheet and never out of it', () => {
  assert.equal(tabStop(stops, 'done', false), 'sound', 'from the last on to the first');
  assert.equal(tabStop(stops, 'sound', true), 'done', 'and back from the first to the last');
  // In between, the browser knows the way.
  assert.equal(tabStop(stops, 'sound', false), null);
  assert.equal(tabStop(stops, 'voice', true), null);
});

test('from the sheet itself, or from something behind it, Tab goes into the sheet', () => {
  assert.equal(tabStop(stops, null, false), 'sound');
  assert.equal(tabStop(stops, null, true), 'done');
  assert.equal(tabStop(stops, 'play button behind', false), 'sound');
});

test('in a sheet with nothing to press, Tab stays where it is', () => {
  assert.equal(tabStop([], null, false), 'stay');
});

test('Escape closes a sheet that can be closed, and only the one in front', () => {
  const closed: string[] = [];
  const key = (name: string, front: boolean, close: boolean) => keyIn({ key: 'Escape', shiftKey: false }, { front, close: close ? () => closed.push(name) : undefined, stops: () => stops, at: null });
  assert.equal(key('settings', true, true), 'taken');
  assert.deepEqual(closed, ['settings']);
  assert.equal(key('leave warning behind', false, true), 'left');
  assert.equal(key('result, which has buttons of its own', true, false), 'left');
  assert.deepEqual(closed, ['settings']);
});

test('other keys are none of a sheet’s business', () => {
  let focused = '';
  const press = (key: string, shiftKey = false, at: string | null = 'done') => keyIn({ key, shiftKey }, { front: true, close: () => {}, stops: () => stops, at, focus: (stop) => (focused = stop as string) });
  assert.equal(press('Enter'), 'left');
  assert.equal(press('Tab'), 'taken');
  assert.equal(focused, 'sound');
  assert.equal(press('Tab', false, 'sound'), 'left');
});

test('when a sheet has gone, the focus goes back to what was pressed to open it, or to what held it', () => {
  // With keys, the button that had the focus is the one that was pressed.
  assert.equal(cameFrom('settings button', { what: 'settings button', at: 4990 }, 5000), 'settings button');
  // On a phone a tap leaves the focus where it was, or nowhere: the button that was tapped a moment ago.
  assert.equal(cameFrom(null, { what: 'settings button', at: 4960 }, 5000), 'settings button');
  assert.equal(cameFrom('how to play button', { what: 'settings button', at: 4960 }, 5000), 'settings button');
  // A sheet that came by itself, long after anything was pressed: what holds the focus, if anything does.
  assert.equal(cameFrom('a card', { what: 'settings button', at: 1000 }, 5000), 'a card');
  assert.equal(cameFrom(null, { what: 'a card', at: 1000 }, 5000), null);
  assert.equal(cameFrom(null, null, 5000), null);
});
