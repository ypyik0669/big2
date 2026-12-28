import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Ladder, SHARPNESS } from './ladder.ts';

/** Frames come every `gap` ms for this many seconds, all of them drawn while something moves. Returns how far down the ladder has come. */
function busy(ladder: Ladder, gap: number, seconds: number): number {
  for (let at = 0; at < seconds * 1000; at += gap) ladder.frame(gap, true, true);
  return ladder.step;
}
/** The table stands still: frames come, and nothing is drawn. */
function still(ladder: Ladder, gap: number, seconds: number) {
  for (let at = 0; at < seconds * 1000; at += gap) ladder.frame(gap, false, false);
}

test('a phone that keeps up stays as sharp as it is', () => {
  const ladder = new Ladder();
  still(ladder, 16.7, 1);
  assert.equal(busy(ladder, 16.7, 60), 0);
});

test('a phone that takes two frames of its screen for every picture gets one step less sharp, and then another', () => {
  const ladder = new Ladder();
  still(ladder, 16.7, 1);
  assert.equal(busy(ladder, 33.3, 1), 0, 'not after one second');
  assert.equal(busy(ladder, 33.3, 0.6), 1, 'after forty late pictures');
  assert.equal(busy(ladder, 33.3, 1.5), 2);
  assert.equal(busy(ladder, 33.3, 60), SHARPNESS.length - 1, 'and never further than the ladder goes');
});

test('a phone that shows thirty pictures a second by its own choice is not taken for a slow one', () => {
  const ladder = new Ladder();
  // Low Power Mode: the screen itself asks for a picture every thirtieth of a second, drawn or not.
  still(ladder, 33.3, 1);
  assert.equal(busy(ladder, 33.3, 60), 0);
  assert.equal(busy(ladder, 66.7, 3), 1, 'but if it cannot keep up with that either, it is slow');
});

test('a table that moves from the first moment is not judged before the screen is known', () => {
  const ladder = new Ladder();
  // Nothing but drawn frames a thirtieth of a second apart: a slow phone, or a screen that goes no faster. Nobody can tell yet.
  assert.equal(busy(ladder, 33.3, 5), 0);
  // The first quiet moment shows what the screen can do.
  still(ladder, 16.7, 0.5);
  assert.equal(busy(ladder, 33.3, 1.5), 1);
});

test('a screen that slows down later is believed, as soon as the table has stood still for a moment', () => {
  const ladder = new Ladder();
  still(ladder, 16.7, 1);
  busy(ladder, 16.7, 5);
  // The phone goes into Low Power Mode.
  still(ladder, 33.3, 0.5);
  assert.equal(busy(ladder, 33.3, 60), 0);
});

test('a screen that shows 120 pictures a second does not make sixty look slow', () => {
  const ladder = new Ladder();
  still(ladder, 8.3, 1);
  assert.equal(busy(ladder, 16.7, 60), 0);
  assert.equal(busy(ladder, 33.3, 2), 1);
});

test('pauses of the page do not count: neither a long gap, nor a late frame after the table stood still', () => {
  const ladder = new Ladder();
  still(ladder, 16.7, 1);
  for (let i = 0; i < 100; i++) ladder.frame(400, true, true);
  assert.equal(ladder.step, 0, 'gaps of more than a fifth of a second are something else');
  for (let i = 0; i < 100; i++) {
    ladder.frame(60, false, true);
    still(ladder, 16.7, 0.1);
  }
  assert.equal(ladder.step, 0, 'what came before was not drawing');
});

test('a few late pictures among many good ones are forgiven', () => {
  const ladder = new Ladder();
  still(ladder, 16.7, 1);
  for (let i = 0; i < 2000; i++) ladder.frame(i % 3 === 0 ? 33.3 : 16.7, true, true);
  assert.equal(ladder.step, 0);
});

test('what one table has learnt is where the next one begins', async () => {
  const { ladder } = await import('./ladder.ts');
  const before = ladder.step;
  still(ladder, 16.7, 1);
  busy(ladder, 33.3, 2);
  assert.equal(ladder.step, before + 1);
  const { ladder: again } = await import('./ladder.ts');
  assert.equal(again.step, before + 1, 'there is one for the whole page');
});

test('by itself the ladder listens to the screen for a moment, so that even a stage that only runs while something moves is judged', async () => {
  const { pretendBrowser } = await import('./pretend.ts');
  const room = pretendBrowser();
  const fresh = new Ladder();
  fresh.listen();
  await room.run(400);
  // Now it knows that the screen shows sixty pictures a second, and two frames for one picture are late.
  assert.equal(busy(fresh, 33.3, 1.5), 1);
  // Listening again asks for nothing.
  const waiting = room.waiting();
  fresh.listen();
  assert.equal(room.waiting(), waiting);
});

test('while a table draws, what the ladder hears by itself does not count', async () => {
  const { pretendBrowser } = await import('./pretend.ts');
  const room = pretendBrowser();
  const fresh = new Ladder();
  fresh.listen();
  // A slow phone that draws from the first frame on: every gap is two frames of its screen, and its own doing.
  for (let i = 0; i < 60; i++) {
    fresh.drew();
    await room.run(33.3, 33.3);
  }
  assert.equal(busy(fresh, 33.3, 5), 0, 'nobody knows yet what the screen can do');
  still(fresh, 16.7, 0.5);
  assert.equal(busy(fresh, 33.3, 1.5), 1, 'until the table has stood still for a moment');
});
