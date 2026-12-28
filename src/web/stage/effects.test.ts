import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pretendBrowser } from './pretend.ts';

const room = pretendBrowser();
const { Stage } = await import('./stage.ts');
const { makeTable } = await import('./things.ts');
const { Effects } = await import('./effects.ts');
const { prepareSlam, SLAMS } = await import('./slams.ts');
const { PARTIES, prepareParty } = await import('./parties.ts');

type Show = (fx: InstanceType<typeof Effects>) => Promise<void>;
const SHOWS: Record<string, Show> = {
  ...Object.fromEntries(Object.entries(SLAMS).map(([id, slam]) => [`slam ${id}`, (fx) => slam({ fx, at: { x: 0, z: 0 }, k: 1, full: true, side: 1, hit() {} })] as const)),
  ...Object.fromEntries(Object.entries(PARTIES).map(([id, party]) => [`party ${id}`, (fx) => party({ fx, k: 1, full: true })] as const)),
};
const prepare = (stage: InstanceType<typeof Stage>, name: string) => (name.startsWith('slam') ? prepareSlam : prepareParty)(stage, name.split(' ')[1]!);

/** An empty table, with the camera over it. */
async function table() {
  const canvas = room.canvas();
  const stage = new Stage(canvas);
  stage.scene.add(makeTable(46, 74));
  stage.frame({ eye: [0, 40, 41], look: [0, 0, -2], width: 23, at: 45, minFov: 23 });
  stage.start();
  await room.run(200, 50);
  return { canvas, stage, fx: new Effects(stage), counts: room.counts(canvas) };
}
/** Until it is over, and all that goes on beside it. */
async function see(show: Promise<void>, more = 6000) {
  let over = false;
  void show.then(() => (over = true));
  for (let i = 0; i < 80 && !over; i++) {
    await room.run(250, 50);
    room.arrive();
  }
  assert.ok(over, 'it comes to an end');
  await room.run(more, 50);
}

for (const [name, show] of Object.entries(SHOWS))
  test(`${name}: what it was drawn with is given back when it has been cleared away`, async () => {
    const { stage, fx, counts } = await table();
    // Once without counting: what every table keeps (a blank picture, pictures from files) is there after that.
    await see(show(fx));
    fx.clear();
    await room.run(200, 50);
    const before = { textures: counts.textures, buffers: counts.buffers };
    await see(show(fx));
    fx.clear();
    await room.run(200, 50);
    assert.deepEqual({ textures: counts.textures, buffers: counts.buffers }, before);
    stage.dispose();
  });

for (const [name, show] of Object.entries(SHOWS))
  test(`${name}: once it has been rehearsed, nothing has to be got ready when it comes for real`, async () => {
    const { stage, fx, counts } = await table();
    // It is got ready with the pictures that are drawn meanwhile.
    let ready = false;
    void prepare(stage, name).then(() => (ready = true));
    for (let i = 0; i < 40 && !ready; i++) await room.run(100, 50);
    assert.ok(ready, 'the rehearsal comes to an end');
    room.arrive();
    await room.run(200, 50);
    const before = { programs: counts.programs, uploads: counts.uploads };
    await see(show(fx));
    assert.deepEqual({ programs: counts.programs, uploads: counts.uploads }, before);
    stage.dispose();
  });

test('the lights of the rockets take turns with four pictures, and none is handed over twice', async () => {
  const { stage, fx, counts } = await table();
  const before = counts.uploads;
  await see(PARTIES.rockets!({ fx, k: 1, full: true }));
  assert.ok(counts.uploads - before <= 4, `${counts.uploads - before} pictures were handed over`);
  stage.dispose();
});

for (const [name, show] of Object.entries(SHOWS))
  test(`${name}: when it is over and nothing moves any more, the table is left in peace`, async () => {
    const { stage, fx } = await table();
    await see(show(fx), 5000);
    const before = stage.cost.drawn;
    await room.run(2000);
    const drawn = stage.cost.drawn - before;
    assert.ok(drawn <= 8, `${drawn} pictures were drawn in two seconds`);
    stage.dispose();
  });

for (const [name, show] of Object.entries(SHOWS))
  test(`${name}: takes as long for those who have asked for less movement as for everybody else`, async () => {
    const took: number[] = [];
    for (const calm of [false, true]) {
      room.calm = calm;
      const { stage, fx } = await table();
      const from = room.now();
      let over = false;
      void show(fx).then(() => (over = true));
      for (let i = 0; i < 1200 && !over; i++) {
        await room.run(16, 16);
        room.arrive();
      }
      assert.ok(over, 'it comes to an end');
      took.push(room.now() - from);
      stage.dispose();
    }
    room.calm = false;
    // Whatever is one pause instead of several steps is over a few frames earlier: every step ends with the frame it ends in.
    assert.ok(Math.abs(took[0]! - took[1]!) <= 150, `${took[0]} ms with all the movement, ${took[1]} ms without`);
  });
