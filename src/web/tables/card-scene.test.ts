import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCards } from '../../engine/index.ts';
import type { Card } from '../../engine/cards.ts';
import { pretendBrowser } from '../stage/pretend.ts';
import type { CardGame, CardHud } from './card-scene.ts';

const room = pretendBrowser();
const { Stage, V } = await import('../stage/stage.ts');
const { CardScene } = await import('./card-scene.ts');
const { cardLayout } = await import('./card-layout.ts');

interface View {
  hands: (Card | null)[][];
  points: number[];
}
const game: CardGame<View, never> = { lying: ({ hands }) => ({ hands, middle: [] }), points: ({ points }) => points, tags: ({ points }) => points.map(() => null), play: async () => {} };
const [ACE, KING, NINE, FOUR, SEVEN] = parseCards('As Kh 9d 4c 7s') as [Card, Card, Card, Card, Card];
const TWO: View = { hands: [[ACE], [null, null]], points: [100, 100] };

/** A table of two, with the cards dealt and nothing moving. */
async function table(view: View = TWO) {
  const canvas = room.canvas();
  const stage = new Stage(canvas);
  const hud: Partial<CardHud> = {};
  const scene = new CardScene<View, never>(stage, { id: 'banluck', seats: view.hands.length, me: 0 }, game, (change) => Object.assign(hud, change));
  stage.start();
  scene.stand(view);
  await room.run(300);
  return { stage, scene, hud };
}
/** Where the card that is being turned up lies on the screen. */
function peelAt(stage: InstanceType<typeof Stage>, seats: number): { x: number; y: number } {
  const { peel } = cardLayout(seats, false);
  return stage.toScreen(V(peel.x, peel.y, peel.z));
}

test('a card that nobody touches turns over by itself after a moment', async () => {
  const { stage, scene, hud } = await table();
  let over = false;
  void scene.peel(KING).then(() => (over = true));
  await room.run(600);
  assert.equal(hud.peeling, true, 'it lies face down before this player');
  assert.equal(scene.state.peeling, KING);
  await room.run(1700);
  assert.equal(scene.state.peeling, null);
  assert.deepEqual(scene.state.hands[0], [ACE, KING]);
  assert.equal(over, true, 'and the game goes on');
  stage.dispose();
});

test('a card that is held and never let go still turns over, four seconds after it has arrived: the table is not held up', async () => {
  const { stage, scene, hud } = await table();
  let over = false;
  void scene.peel(KING).then(() => (over = true));
  await room.run(450);
  const { x, y } = peelAt(stage, 2);
  assert.equal(scene.down(x + 20, y), true, 'a finger takes hold of it');
  scene.move(x + 14, y);
  await room.run(3000);
  assert.equal(scene.state.peeling, KING, 'after three seconds it is still theirs to turn');
  assert.equal(over, false);
  await room.run(1500);
  assert.equal(scene.state.peeling, null, 'after four and a half it has turned over by itself');
  assert.deepEqual(scene.state.hands[0], [ACE, KING]);
  assert.equal(hud.peeling, false);
  assert.equal(over, true, 'and the game goes on');
  stage.dispose();
});

test('a finger that plays with the card for a long time does not keep it either', async () => {
  const { stage, scene } = await table();
  let over = false;
  void scene.peel(KING).then(() => (over = true));
  await room.run(450);
  const { x, y } = peelAt(stage, 2);
  // Takes hold, lets go, takes hold again: each time the card would wait another while.
  for (let i = 0; i < 12 && !over; i++) {
    scene.down(x + 20, y);
    scene.move(x + 16, y);
    await room.run(300);
    scene.up(false);
    await room.run(200);
  }
  assert.equal(over, true);
  assert.ok(room.now() > 0);
  stage.dispose();
});

test('the first card that is turned up slowly finds everything ready', async () => {
  const canvas = room.canvas();
  const stage = new Stage(canvas);
  const scene = new CardScene<View, never>(stage, { id: 'banluck', seats: 2, me: 0 }, game, () => {});
  stage.start();
  scene.stand(TWO);
  await room.run(300);
  const counts = room.counts(canvas);
  const before = { programs: counts.programs, uploads: counts.uploads };
  void scene.peel(KING);
  await room.run(1000);
  // What is printed on this very card is new; how such a card and its shadow are drawn is not.
  assert.equal(counts.programs, before.programs, 'no way of drawing has to be worked out');
  assert.ok(counts.uploads - before.uploads <= 1, `${counts.uploads - before.uploads} pictures are handed over`);
  stage.dispose();
});

test('a table that is put up anew has no hand lit and none laid apart', async () => {
  const five: View = { hands: [[ACE, KING, NINE, FOUR, SEVEN], [null, null, null, null, null]], points: [100, 100] };
  const { stage, scene } = await table(five);
  const inside = scene as unknown as { lit: Set<number>; apart: boolean };
  scene.light([0, 1]);
  await scene.show(0, five.hands[0] as Card[], { apart: true });
  assert.deepEqual([[...inside.lit], inside.apart], [[0, 1], true]);
  // The connection came back in the middle of it: everything is put where the server says.
  scene.stand(five);
  assert.deepEqual([[...inside.lit], inside.apart], [[], false]);
  stage.dispose();
});

for (const fps of [30, 120])
  test(`cards that are swept up shrink as much at ${fps} pictures a second as at 60`, async () => {
    const sizes: number[] = [];
    for (const rate of [60, fps]) {
      const { stage, scene } = await table({ hands: [[ACE, KING], [null, null]], points: [100, 100] });
      const { cards } = scene as unknown as { cards: { all: { on: boolean; scale: number }[] } };
      const before = cards.all.find(({ on }) => on)!.scale;
      void scene.sweep();
      // Just before the last moment: after it they are gone.
      await room.run(200, 1000 / rate);
      const piece = cards.all.find(({ on }) => on)!;
      sizes.push((before - piece.scale) / (before - 0.3));
      stage.dispose();
    }
    const [at60, other] = sizes as [number, number];
    assert.ok(at60 > 0.2 && at60 < 0.95, `at 60 they have shrunk ${(at60 * 100).toFixed(0)}% of the way by then`);
    assert.ok(Math.abs(other - at60) < 0.05, `${(other * 100).toFixed(0)}% of the way against ${(at60 * 100).toFixed(0)}%`);
  });
