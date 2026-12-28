import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pretendBrowser } from './pretend.ts';

pretendBrowser();
const THREE = await import('three');
const { V } = await import('./stage.ts');
const { CardThing, clothsKept, makeTable, NumberThing, printsKept, Seeds } = await import('./things.ts');
const { letGo, sharedThings } = await import('./shared.ts');

/** Where the first seed of a set lies. */
function placeOf(seeds: InstanceType<typeof Seeds>): { x: number; y: number; z: number } {
  const { array } = seeds.mesh.instanceMatrix as unknown as { array: Float32Array };
  return { x: array[12]!, y: array[13]!, z: array[14]! };
}
/** Sends one seed sliding over the table and says how far it has got when it lies still, and after how long. */
function slide(fps: number): { far: number; seconds: number } {
  const random = Math.random;
  Math.random = () => 0.5;
  try {
    const seeds = new Seeds(4);
    seeds.throw(V(0, 0.14, 0), V(60, 0, 0), { life: 20 });
    let [seconds, far, stillFor] = [0, 0, 0];
    while (seconds < 10 && stillFor < 0.5) {
      seeds.step(1 / fps);
      seconds += 1 / fps;
      const { x } = placeOf(seeds);
      stillFor = Math.abs(x - far) < 1e-4 ? stillFor + 1 / fps : 0;
      far = x;
    }
    return { far, seconds: seconds - stillFor };
  } finally {
    Math.random = random;
  }
}

test('a seed slides as far on a slow phone as on a fast one', () => {
  const [fast, slow, slower] = [slide(120), slide(60), slide(30)];
  assert.ok(slow.far > 1.5, `it gets somewhere: ${slow.far.toFixed(1)} cm`);
  for (const other of [fast, slower]) {
    assert.ok(Math.abs(other.far - slow.far) < slow.far * 0.12, `${other.far.toFixed(1)} cm against ${slow.far.toFixed(1)} cm`);
    assert.ok(Math.abs(other.seconds - slow.seconds) < 0.05, `${other.seconds.toFixed(2)} s against ${slow.seconds.toFixed(2)} s`);
  }
});

test('seeds say when they are under way, and when all of them have come to rest', () => {
  const seeds = new Seeds(8);
  assert.equal(seeds.step(0.016), true, 'once, to put them where they are');
  assert.equal(seeds.step(0.016), false, 'nothing moves');
  seeds.fly(V(0, 1, 0), V(10, 1, 0), { time: 0.5, delay: 0.1, high: 4 });
  let steps = 0;
  while (seeds.step(0.016) && steps < 1000) steps++;
  assert.ok(steps >= 36 && steps <= 40, `under way for ${steps} frames of 0.6 s`);
  assert.equal(seeds.step(0.016), false);
});

test('the cloth on the table, the one before it and one more are kept, and no more than that', () => {
  const cloths = ['felt', 'news', 'plastic', 'tiles', 'marble'];
  const tables = cloths.map((cloth) => makeTable(46, 74, cloth));
  assert.deepEqual(clothsKept(), ['plastic.46.74', 'tiles.46.74', 'marble.46.74']);
  // One that is asked for again is the last to go.
  makeTable(46, 74, 'plastic');
  makeTable(90, 64, 'felt');
  assert.deepEqual(clothsKept(), ['marble.46.74', 'plastic.46.74', 'felt.90.64']);
  // What has been put away is not kept for other tables any more; a table that still wears it keeps it for itself.
  const [top] = (tables[0]!.material as InstanceType<typeof THREE.Material>[]).slice(2, 3);
  assert.equal(sharedThings().includes(top!), false);
  const kept = (makeTable(46, 74, 'plastic').material as InstanceType<typeof THREE.Material>[])[2]!;
  assert.equal(sharedThings().includes(kept), true);
});

test('of the cards a table has shown, the prints of the last sixteen are kept, and none once it has closed', () => {
  for (let card = 0; card < 30; card++) new CardThing(card);
  // Each with the plain back behind it, which is asked for every time and so never goes.
  assert.equal(printsKept().length, 16);
  assert.deepEqual(printsKept().slice(-2), [29, 'nyonya']);
  assert.equal(printsKept().includes(3), false, 'the first ones have gone');
  new NumberThing('7', 3, 2.8);
  const before = sharedThings().length;
  letGo();
  assert.deepEqual(printsKept(), []);
  assert.equal(sharedThings().length, before - 16 * 2 - 1, 'and with them their pictures, and the number of the gate');
  assert.equal(clothsKept().length, 3, 'the cloths stay for the next table');
});
