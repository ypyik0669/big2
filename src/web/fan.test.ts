import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fanLayout, focusFromPointer, focusFromTilt, springStep, type FanMetrics } from './fan.ts';

// A phone: cards a third of the screen wide, the ends of the hand hanging off both sides.
// A 390-point phone: the card is two fifths of the screen wide and the whole hand stays on the screen.
const PHONE: FanMetrics = { width: 390, cardWidth: 156, padding: 5 };
const near = (actual: number, expected: number, tolerance = 0.5) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `expected about ${expected}, got ${actual}`);
const readable = (cards: ReturnType<typeof fanLayout>) => cards.map((card, i) => (card.readable ? i : -1)).filter((i) => i >= 0);

test('a full hand spans the whole width, left to right', () => {
  const cards = fanLayout(13, 6, PHONE);
  assert.equal(cards.length, 13);
  near(cards[0]!.x, PHONE.padding);
  near(cards[12]!.x + PHONE.cardWidth, PHONE.width - PHONE.padding);
  for (let i = 1; i < cards.length; i++) assert.ok(cards[i]!.x > cards[i - 1]!.x);
});

test('five or six cards around the focus are readable and the rest are not', () => {
  for (const focus of [3, 6, 9]) {
    const clear = readable(fanLayout(13, focus, PHONE)).filter((i) => i < 12);
    assert.ok(clear.length >= 5 && clear.length <= 6, `focus ${focus}: ${clear.length} readable`);
    assert.ok(clear.includes(focus));
    assert.equal(clear.at(-1)! - clear[0]!, clear.length - 1, 'readable cards sit together');
  }
});

test('cards far from the focus are squeezed to a sliver', () => {
  const cards = fanLayout(13, 6, PHONE);
  assert.ok(cards[0]!.gap <= 12);
  assert.ok(cards[11]!.gap <= 12);
  assert.ok(cards[6]!.gap >= 36);
});

test('each card shows as much as the distance to the next one; the last card shows whole', () => {
  const cards = fanLayout(13, 6, PHONE);
  near(cards[3]!.gap, cards[4]!.x - cards[3]!.x, 0.001);
  assert.equal(cards[12]!.gap, PHONE.cardWidth);
  assert.equal(cards[12]!.readable, true);
});

test('with the focus at the start, the first cards are clear and the far end is squeezed', () => {
  const cards = fanLayout(13, 0, PHONE);
  assert.deepEqual(readable(cards).slice(0, 3), [0, 1, 2]);
  assert.ok(cards[9]!.gap <= 14);
  assert.ok(cards[0]!.x >= PHONE.padding - 0.5);
  assert.ok(cards[12]!.x + PHONE.cardWidth <= PHONE.width - PHONE.padding + 0.5);
});

test('moving the focus pushes the other cards aside', () => {
  const focusLeft = fanLayout(13, 3, PHONE);
  const focusRight = fanLayout(13, 10, PHONE);
  assert.ok(focusRight[9]!.x < focusLeft[9]!.x - 40, 'cards left of the new focus are pushed left');
  assert.ok(focusRight[4]!.x < focusLeft[4]!.x);
});

test('the focus moves continuously: a small change moves cards a little', () => {
  const a = fanLayout(13, 6, PHONE);
  const b = fanLayout(13, 6.05, PHONE);
  for (let i = 0; i < 13; i++) assert.ok(Math.abs(a[i]!.x - b[i]!.x) < 3);
});

test('a short hand is fully readable and centred', () => {
  const cards = fanLayout(5, 2, PHONE);
  assert.deepEqual(readable(cards), [0, 1, 2, 3, 4]);
  near(cards[0]!.x - PHONE.padding, PHONE.width - PHONE.padding - (cards[4]!.x + PHONE.cardWidth));
  for (const card of cards.slice(0, 4)) assert.ok(card.gap <= PHONE.cardWidth * 0.62 + 0.001);
});

test('one card sits in the middle and no cards give an empty fan', () => {
  near(fanLayout(1, 0, PHONE)[0]!.x, (PHONE.width - PHONE.cardWidth) / 2);
  assert.deepEqual(fanLayout(0, 0, PHONE), []);
});

test('the focused card is the clearest', () => {
  const cards = fanLayout(13, 4, PHONE);
  near(cards[4]!.clarity, 1, 0.001);
  assert.ok(cards[5]!.clarity < 1 && cards[5]!.clarity > cards[7]!.clarity);
  assert.ok(cards[12]!.clarity < 0.05);
});

test('cards fan out on an arc: tilted left on the left, right on the right, lower at the edges', () => {
  const cards = fanLayout(13, 6, PHONE);
  assert.ok(cards[0]!.rotate < -3);
  assert.ok(cards[12]!.rotate > 3);
  assert.ok(Math.abs(cards[6]!.rotate) < 2);
  assert.ok(cards[0]!.y > cards[6]!.y);
  assert.ok(cards[12]!.y > cards[6]!.y);
});

test('a finger at the left edge focuses the first card, at the right edge the last', () => {
  assert.equal(focusFromPointer(0, 13, PHONE), 0);
  assert.equal(focusFromPointer(390, 13, PHONE), 12);
  near(focusFromPointer(390 / 2, 13, PHONE), 6, 0.01);
  assert.equal(focusFromPointer(-50, 13, PHONE), 0);
  assert.equal(focusFromPointer(999, 13, PHONE), 12);
  assert.equal(focusFromPointer(100, 1, PHONE), 0);
});

test('leaning the device moves the focus on from where it is, and stops at the ends', () => {
  assert.equal(focusFromTilt(0, 4, 13), 4);
  assert.ok(focusFromTilt(9, 4, 13) > 6);
  assert.ok(focusFromTilt(-9, 4, 13) < 2);
  assert.equal(focusFromTilt(80, 6, 13), 12);
  assert.equal(focusFromTilt(-80, 6, 13), 0);
});

test('having leaned far past the end of the hand, leaning back turns it straight away', () => {
  const atEnd = focusFromTilt(70, 6, 13);
  assert.ok(focusFromTilt(-4, atEnd, 13) < 10.5);
});

test('the spring settles on its target without overshooting', () => {
  let state = { value: 0, velocity: 0 };
  let highest = 0;
  for (let ms = 0; ms < 700; ms += 16) {
    state = springStep(state.value, state.velocity, 10, 16);
    highest = Math.max(highest, state.value);
  }
  near(state.value, 10, 0.05);
  assert.ok(highest <= 10.05);
});

test('the spring stays stable after a long pause between frames', () => {
  const state = springStep(0, 0, 10, 2000);
  assert.ok(state.value >= 0 && state.value <= 10.5);
  assert.ok(Number.isFinite(state.velocity));
});

// On a phone the hand is wider than the screen: the end away from the focus hangs off the edge.
const HELD: FanMetrics = { ...PHONE, bleed: 78 };

test('the end of the hand away from the focus hangs off the screen, the focused end never does', () => {
  const atStart = fanLayout(13, 0, HELD);
  near(atStart[0]!.x, HELD.padding);
  near(atStart[12]!.x + HELD.cardWidth, HELD.width - HELD.padding + 78);

  const atEnd = fanLayout(13, 12, HELD);
  near(atEnd[0]!.x, HELD.padding - 78);
  near(atEnd[12]!.x + HELD.cardWidth, HELD.width - HELD.padding);
});

test('whichever card is focused lies wholly on the screen, with its neighbours readable', () => {
  for (let focus = 0; focus <= 12; focus++) {
    const cards = fanLayout(13, focus, HELD);
    const card = cards[focus]!;
    assert.ok(card.x >= 0 && card.x + HELD.cardWidth <= HELD.width, `focus ${focus} at ${card.x}`);
    if (focus < 12) assert.ok(card.gap >= HELD.cardWidth * 0.28, `focus ${focus} shows ${card.gap}`);
  }
});

test('a hand small enough to be read whole stays on the screen, in the middle of it', () => {
  for (const count of [1, 2, 3, 4, 5, 6]) {
    for (const focus of [0, (count - 1) / 2, count - 1]) {
      const cards = fanLayout(count, focus, HELD);
      const [left, right] = [cards[0]!.x, HELD.width - cards.at(-1)!.x - HELD.cardWidth];
      const where = `${count} cards, focus ${focus}: ${left.toFixed()} px free on the left, ${right.toFixed()} on the right`;
      assert.ok(left >= HELD.padding - 0.5 && right >= HELD.padding - 0.5 && Math.abs(left - right) < 1, where);
      assert.equal(readable(cards).length, count, where);
    }
  }
});

test('a comfortable lean of twenty degrees runs through the whole hand', () => {
  assert.equal(focusFromTilt(20, 2, 13), 12);
  assert.ok(focusFromTilt(10, 2, 13) < 9, 'half the lean does not reach the end');
});

test('where there is room to read every card, the whole hand lies open wherever the focus is', () => {
  const wide: FanMetrics = { width: 700, cardWidth: 180, padding: 6 };
  for (const focus of [0, 6, 12]) {
    const cards = fanLayout(13, focus, wide);
    assert.equal(readable(cards).length, 13, `focus ${focus}`);
    assert.ok(cards[0]!.x >= wide.padding - 0.5 && cards[12]!.x + wide.cardWidth <= wide.width - wide.padding + 0.5);
  }
});

test('a hand with room to spare still opens widest at the focus and pushes the rest aside', () => {
  const wide: FanMetrics = { width: 1008, cardWidth: 180, padding: 22 };
  const left = fanLayout(13, 2, wide);
  const right = fanLayout(13, 10, wide);
  assert.equal(readable(left).length, 13);
  assert.ok(left[2]!.gap > left[10]!.gap * 1.8, 'the focused card shows much more than a far one');
  assert.ok(right[6]!.x < left[6]!.x - 40, 'moving the focus pushes the middle cards across');
  assert.ok(left[2]!.clarity > left[10]!.clarity);
});
