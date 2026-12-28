import { test } from 'node:test';
import assert from 'node:assert/strict';
import { letGo, touchDown, touchMove, wouldThrow, type Touch } from './touch.ts';

/** Moves a finger along straight legs: [sideways, up, ms]. A reading arrives every 8 ms, as on a real screen. */
function finger(legs: [number, number, number][], card: number | null = 5): Touch {
  let touch = touchDown(card, 200, 600, 1000);
  let [x, y, at] = [200, 600, 1000];
  for (const [dx, up, ms] of legs) {
    const steps = Math.max(1, Math.round(ms / 8));
    for (let i = 1; i <= steps; i++) touch = touchMove(touch, x + (dx * i) / steps, y - (up * i) / steps, at + (ms * i) / steps);
    [x, y, at] = [x + dx, y - up, at + ms];
  }
  return touch;
}
const PICKED = { picks: true, onPicked: true };
const NONE_PICKED = { picks: false, onPicked: false };

test('a finger that lands and lifts is a tap, even if it wobbles', () => {
  assert.equal(letGo(finger([]), NONE_PICKED), 'tap');
  assert.equal(letGo(finger([[5, 3, 60], [-4, -6, 60]]), NONE_PICKED), 'tap');
});

test('sliding sideways looks through the hand and never picks or plays', () => {
  const touch = finger([[120, 12, 200]]);
  assert.equal(touch.kind, 'slide');
  assert.equal(letGo(touch, PICKED), 'nothing');
  assert.equal(letGo(touch, NONE_PICKED), 'nothing');
});

test('a thumb swinging round its joint starts upwards and is still a slide', () => {
  const touch = finger([[4, 18, 50], [90, 14, 150]]);
  assert.equal(touch.kind, 'slide');
  assert.equal(letGo(touch, NONE_PICKED), 'nothing');
});

test('picked cards are thrown by a quick flick, however short, or by a pull far enough', () => {
  assert.equal(letGo(finger([[4, 45, 60]]), PICKED), 'throw');
  assert.equal(letGo(finger([[4, 30, 50]]), PICKED), 'throw');
  assert.equal(letGo(finger([[4, 70, 500], [0, 0, 200]]), PICKED), 'throw');
});

test('a slow short pull, or one that is taken back, throws nothing', () => {
  assert.equal(letGo(finger([[4, 40, 400]]), PICKED), 'nothing');
  assert.equal(letGo(finger([[0, 140, 200], [0, -120, 200]]), PICKED), 'nothing');
  assert.equal(letGo(finger([[0, 160, 200], [0, -70, 120]]), PICKED), 'nothing', 'on its way back down when it let go');
});

test('a finger that stops before it lifts is not flicking', () => {
  // A resting finger sends nothing, so the last reading is old by the time it lifts.
  const touch = finger([[0, 42, 60]]);
  assert.equal(letGo(touch, PICKED, 1060), 'throw');
  assert.equal(letGo(touch, PICKED, 1400), 'nothing');
});

test('with nothing picked, pulling a card up a little picks it and pulling it right out plays it', () => {
  assert.equal(letGo(finger([[4, 40, 300]]), NONE_PICKED), 'pick');
  assert.equal(letGo(finger([[4, 110, 500], [0, 0, 200]]), NONE_PICKED), 'throw');
  assert.equal(letGo(finger([[4, 75, 80]]), NONE_PICKED), 'throw');
  // Shorter than with a card already picked: this one was not chosen beforehand.
  assert.equal(letGo(finger([[4, 34, 50]]), NONE_PICKED), 'pick');
});

test('pulling where there is no card does nothing unless cards are picked', () => {
  assert.equal(letGo(finger([[0, 120, 200]], null), NONE_PICKED), 'nothing');
  assert.equal(letGo(finger([[0, 120, 200]], null), { picks: true, onPicked: false }), 'throw');
});

test('pushing a picked card back down puts it back', () => {
  assert.equal(letGo(finger([[2, -30, 150]]), PICKED), 'putBack');
  assert.equal(letGo(finger([[2, -30, 150]]), { picks: true, onPicked: false }), 'nothing');
});

test('one movement can slide to a card and then pull it out', () => {
  const touch = finger([[-110, 6, 250], [2, 100, 160]]);
  assert.equal(touch.kind, 'pull');
  assert.equal(touch.turned, true, 'the card is now the one under the finger, not the one it landed on');
  assert.ok(touch.startY - touch.y > 60 && touch.startY - touch.y <= 104, `pulled ${touch.startY - touch.y}`);
  assert.equal(letGo(touch, NONE_PICKED), 'throw');
});

test('the hand says beforehand that letting go will throw', () => {
  assert.equal(wouldThrow(finger([[0, 30, 200]]), PICKED), false);
  assert.equal(wouldThrow(finger([[0, 60, 200]]), PICKED), true);
  assert.equal(wouldThrow(finger([[0, 60, 200]]), NONE_PICKED), false);
  assert.equal(wouldThrow(finger([[0, 95, 200]]), NONE_PICKED), true);
  assert.equal(wouldThrow(finger([[95, 0, 200]]), PICKED), false);
});
