import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pretendBrowser } from './pretend.ts';
import type { Shot } from './stage.ts';

const room = pretendBrowser();
const { hop, moved, noHop, Stage, V } = await import('./stage.ts');
const { makeTable } = await import('./things.ts');
const { makeOrange } = await import('./home.ts');
const { CardSet } = await import('./cards.ts');
const { ladder, SHARPNESS } = await import('./ladder.ts');

const UPRIGHT: Shot = { eye: [0, 46, 40], look: [0, 0, -1.4], width: 22.6, at: 46, minFov: 34 };
/** A table with a few things on it that throw shadows. */
async function table(size: [number, number] = [390, 760], shot: Shot = UPRIGHT) {
  const canvas = room.canvas(...size);
  const stage = new Stage(canvas);
  const cards = new CardSet(8);
  cards.take(3).p.set(0, 1, 0);
  cards.touch();
  const orange = makeOrange(1.5);
  stage.scene.add(makeTable(46, 74), cards.mesh, orange);
  stage.frame(shot);
  stage.start();
  await room.run(300);
  return { canvas, stage, orange, counts: room.counts(canvas) };
}
/** Lets the table come to rest. */
const rest = () => room.run(1500);

// --- Less movement, the same time ---

test('a movement that is cut short is over within a fifth of a second, and takes its time all the same', () => {
  // Without: half way after half the time.
  assert.equal(moved(400, 800, false), 0.5);
  assert.equal(moved(800, 800, false), 1);
  // With less movement asked for: there within 200 ms, and from then on at rest.
  assert.equal(moved(100, 800, true), 0.5);
  assert.equal(moved(200, 800, true), 1);
  assert.equal(moved(700, 800, true), 1);
  // What is shorter than that anyway is as it was.
  assert.equal(moved(60, 120, true), 0.5);
  assert.equal(moved(0, 0, true), 1);
  assert.equal(moved(0, 0, false), 1);
});

for (const calm of [false, true])
  test(`a pause is as long as it says${calm ? ', also for those who have asked for less movement' : ''}`, async () => {
    room.calm = calm;
    const { stage } = await table();
    let over = false;
    void stage.wait(800).then(() => (over = true));
    await room.run(700);
    assert.equal(over, false, 'not over after 700 ms');
    await room.run(150);
    assert.equal(over, true, 'over after 850 ms');
    stage.dispose();
    room.calm = false;
  });

test('for those who have asked for less movement a thing is where it goes at once, and whoever waits for it waits as long as ever', async () => {
  room.calm = true;
  const { stage } = await table();
  let [at, over] = [0, false];
  void stage.tween(800, (t) => (at = t), (t) => t).then(() => (over = true));
  await room.run(260);
  assert.equal(at, 1, 'it has arrived');
  assert.equal(over, false, 'and nobody has been told so yet');
  await room.run(500);
  assert.equal(over, false);
  await room.run(100);
  assert.equal(over, true, 'after the time it would have taken');
  stage.dispose();
  room.calm = false;
});

test('a movement gets the time that has passed as well as how far it has come, cut short or not', async () => {
  for (const calm of [false, true]) {
    room.calm = calm;
    const { stage } = await table();
    const seen: number[] = [];
    void stage.tween(400, (_t, ms) => seen.push(ms));
    await room.run(600);
    assert.ok(Math.abs(seen.at(-1)! - 400) < 1e-6, `its last moment is the whole of its time: ${seen.at(-1)}`);
    assert.ok(seen.every((ms, i) => i === 0 || ms >= seen[i - 1]!), 'and time never runs backwards');
    stage.dispose();
  }
  room.calm = false;
});

test('nothing jumps and nothing shakes for those who have asked for less movement', async () => {
  room.calm = true;
  const it = noHop();
  hop(it, 50);
  assert.deepEqual(it, noHop());
  const { stage } = await table();
  await rest();
  const before = stage.cost.drawn;
  stage.shake(2, 400);
  await room.run(300);
  assert.ok(stage.cost.drawn - before <= 2, 'the table stays at rest');
  stage.dispose();
  room.calm = false;
  hop(it, 50);
  assert.ok(it.v > 0, 'otherwise things do jump');
});

// --- Rest ---

test('a table on which nothing moves is drawn only now and then, and without its shadows', async () => {
  const { stage, counts } = await table();
  stage.wake();
  let [frames, draws] = [stage.cost.drawn, counts.draws];
  await room.run(500);
  const moving = { frames: stage.cost.drawn - frames, each: (counts.draws - draws) / (stage.cost.drawn - frames) };
  assert.ok(moving.frames >= 28, `while something moves every frame is drawn: ${moving.frames} in half a second`);
  await rest();
  [frames, draws] = [stage.cost.drawn, counts.draws];
  await room.run(4000);
  const still = { frames: stage.cost.drawn - frames, each: (counts.draws - draws) / (stage.cost.drawn - frames) };
  assert.ok(still.frames >= 4 && still.frames <= 12, `at rest: ${still.frames} pictures in four seconds`);
  assert.ok(still.each < moving.each, `a picture at rest takes less: ${still.each} things drawn, against ${moving.each} with shadows`);
  stage.dispose();
});

test('what sways by itself is drawn often enough to be seen swaying, and no more', async () => {
  const { stage, counts } = await table();
  stage.frames.add(() => stage.sway());
  await rest();
  const [frames, draws] = [stage.cost.drawn, counts.draws];
  await room.run(2000);
  const drawn = stage.cost.drawn - frames;
  const each = (counts.draws - draws) / drawn;
  assert.ok(drawn >= 36 && drawn <= 50, `${drawn} pictures in two seconds`);
  stage.wake();
  const [frames2, draws2] = [stage.cost.drawn, counts.draws];
  await room.run(200);
  assert.ok(each < (counts.draws - draws2) / (stage.cost.drawn - frames2), 'and without shadows');
  stage.dispose();
});

test('the shadows are drawn again as soon as something moves', async () => {
  const { stage, counts, orange } = await table();
  await rest();
  let [frames, draws] = [stage.cost.drawn, counts.draws];
  await room.run(2000);
  const still = (counts.draws - draws) / (stage.cost.drawn - frames);
  [frames, draws] = [stage.cost.drawn, counts.draws];
  void stage.tween(300, (t) => (orange.position.x = t * 5));
  await room.run(100);
  assert.ok((counts.draws - draws) / (stage.cost.drawn - frames) > still);
  stage.dispose();
});

test('a movement begins with a small step, however long the table has stood still', async () => {
  const { stage } = await table();
  await room.run(3000);
  const steps: number[] = [];
  void stage.tween(300, (_t, ms) => steps.push(ms));
  await room.run(100);
  assert.ok(steps[0]! <= 17, `the first step is ${steps[0]} ms`);
  stage.dispose();
});

test('the picture is given its size once, and again only when the size changes', async () => {
  const { stage, canvas } = await table();
  const before = room.sized(canvas);
  stage.setPad(40, 120);
  await room.run(1000);
  stage.frame({ ...UPRIGHT, eye: [0, 40, 44] });
  await room.run(500);
  assert.equal(room.sized(canvas), before, 'not while the camera moves or the buttons come and go');
  (canvas as unknown as { clientWidth: number }).clientWidth = 844;
  (canvas as unknown as { clientHeight: number }).clientHeight = 390;
  stage.frame({ ...UPRIGHT });
  assert.equal(room.sized(canvas), before + 1, 'but when the phone is turned');
  stage.dispose();
});

// --- The graphics card takes everything away ---

test('when the graphics card takes the picture away and gives it back, the light of the room is made again and everything drawn again', async () => {
  const { stage, canvas, counts } = await table();
  let gone = 0;
  stage.onGone = () => gone++;
  await rest();
  const light = stage.scene.environment;
  room.lose(canvas);
  await room.run(1000);
  room.restore(canvas);
  const [frames, uploads, draws] = [stage.cost.drawn, counts.uploads, counts.draws];
  await room.run(300);
  assert.notEqual(stage.scene.environment, light, 'the light of the room is a new one');
  assert.ok(stage.cost.drawn - frames >= 10, 'the table is drawn again at once');
  assert.ok(counts.uploads > uploads, 'and its pictures are handed over again');
  assert.ok((counts.draws - draws) / (stage.cost.drawn - frames) > 3, 'shadows and all');
  assert.equal(gone, 0);
  stage.dispose();
});

test('if the picture does not come back, the stage says so once, and the game goes on meanwhile', async () => {
  const { stage, canvas } = await table();
  let gone = 0;
  stage.onGone = () => gone++;
  room.lose(canvas);
  let over = false;
  void stage.wait(1000).then(() => (over = true));
  await room.run(2000);
  assert.equal(over, true, 'what was under way comes to its end');
  assert.equal(gone, 0, 'not yet: phones often give it back within a moment');
  await room.run(3000);
  assert.equal(gone, 1);
  await room.run(5000);
  assert.equal(gone, 1, 'once');
  stage.dispose();
});

test('a table that is closed does not say that its picture has gone', async () => {
  const { stage } = await table();
  let gone = 0;
  stage.onGone = () => gone++;
  stage.dispose();
  await room.run(6000);
  assert.equal(gone, 0);
});

// --- The lamp ---

const SHOTS: Record<string, [size: [number, number], shot: Shot]> = {
  'a card table, upright': [[390, 760], { eye: [0, 46, 40], look: [0, 0, -1.4], width: 22.6, at: 46, minFov: 34, table: [46, 74, -8] }],
  'thirteen with the phone on its side': [[844, 390], { eye: [0, 34, 40], look: [0, 0, 0.6], width: 62, at: 44, minFov: 31, table: [90, 64, -6] }],
  'the gate with eight at the table and the phone on its side': [[844, 390], { eye: [0, 25, 86], look: [0, 1.6, 0], width: 104, at: 106, minFov: 20.5, table: [110, 96, -14] }],
  'the gate, upright': [[390, 760], { eye: [0, 18, 54], look: [0, 2.9, -9], width: 24.5, at: 49, minFov: 36, table: [40, 96, -14] }],
  'mahjong on a tablet': [[1180, 820], { eye: [0, 29, 45], look: [0, 0, 4.2], width: 38.8, at: 36.6, minFov: 27.6, table: [84, 60, -6] }],
};
for (const [name, [size, shot]] of Object.entries(SHOTS))
  test(`the lamp throws shadows wherever the table can be seen: ${name}`, async () => {
    const { stage, canvas } = await table(size, shot);
    const [w, d, z] = shot.table!;
    let [seen, dark] = [0, 0];
    for (let ix = 0; ix <= 24; ix++)
      for (let iz = 0; iz <= 24; iz++) {
        const at = V(-w / 2 + (w * ix) / 24, 0, z - d / 2 + (d * iz) / 24);
        const { x, y } = stage.toScreen(at);
        if (x < 0 || y < 0 || x > canvas.clientWidth || y > canvas.clientHeight) continue;
        seen++;
        // Something as tall as a tile that stands there, too.
        if (!stage.lit(at) || !stage.lit(V(at.x, 4, at.z))) dark++;
      }
    assert.ok(seen > 100, `${seen} places of the table are in sight`);
    assert.equal(dark, 0, `${dark} of ${seen} places in sight are out of the lamp's reach`);
    stage.dispose();
  });

// --- The moment a table opens ---

test('what a table needs for its first picture is worked out over two pictures, and nothing of it twice', async () => {
  const canvas = room.canvas();
  const stage = new Stage(canvas);
  const cards = new CardSet(8);
  cards.take(3).p.set(0, 1, 0);
  cards.touch();
  stage.scene.add(makeTable(46, 74), cards.mesh, makeOrange(1.5));
  stage.frame(UPRIGHT);
  stage.start();
  const counts = room.counts(canvas);
  const pictures: { programs: number; draws: number }[] = [];
  for (let i = 0; i < 4; i++) {
    const before = { ...counts };
    await room.run(16, 16);
    pictures.push({ programs: counts.programs - before.programs, draws: counts.draws - before.draws });
  }
  const [first, second, third, fourth] = pictures as [(typeof pictures)[0], (typeof pictures)[0], (typeof pictures)[0], (typeof pictures)[0]];
  assert.ok(first.programs > 0, 'how things are drawn, with the first');
  assert.ok(second.programs > 0, 'how their shadows are drawn, with the second');
  assert.ok(second.draws > first.draws, `the second picture has the shadows: ${second.draws} things drawn, against ${first.draws}`);
  assert.deepEqual([third.programs, fourth.programs], [0, 0], 'and from then on everything is ready');
  assert.equal(counts.twice, 0, 'nothing is worked out a second time');
  stage.dispose();
});

test('a large picture that is handed over ahead goes to the graphics card in a frame of its own, before the picture that first shows it', async () => {
  const open = async (ahead: boolean) => {
    const canvas = room.canvas();
    const stage = new Stage(canvas);
    const table = makeTable(46, 74);
    stage.scene.add(table);
    stage.frame(UPRIGHT);
    const cloth = table.material.map((paint) => (paint as unknown as { map: Parameters<typeof stage.hand>[0] | null }).map).find((map) => map)!;
    if (ahead) stage.hand(cloth);
    stage.start();
    const counts = room.counts(canvas);
    const frames: { uploads: number; programs: number; draws: number }[] = [];
    for (let i = 0; i < 3; i++) {
      const before = { ...counts };
      await room.run(16, 16);
      frames.push({ uploads: counts.uploads - before.uploads, programs: counts.programs - before.programs, draws: counts.draws - before.draws });
    }
    stage.dispose();
    return frames as [(typeof frames)[0], (typeof frames)[0], (typeof frames)[0]];
  };
  const [plain] = await open(false);
  assert.ok(plain.uploads > 0 && plain.programs > 0, 'otherwise the first picture hands its pictures over and works out how to draw, all in one');
  const [first, second] = await open(true);
  assert.deepEqual([first.uploads, first.programs, first.draws], [1, 0, 0], 'the first frame is for the picture that was handed over, and for nothing else');
  assert.ok(second.programs > 0 && second.draws > 0, 'the table is drawn with the next');
  assert.equal(second.uploads, plain.uploads - 1, 'and the picture is not handed over again');
});

test('a picture that is handed over before it has arrived holds nothing up, and takes a frame of its own when it comes', async () => {
  const { picture } = await import('./draw.ts');
  const canvas = room.canvas();
  const stage = new Stage(canvas);
  stage.scene.add(makeTable(46, 74));
  stage.frame(UPRIGHT);
  stage.hand(picture('far-away.webp'));
  stage.start();
  const counts = room.counts(canvas);
  const opened = { ...counts };
  await room.run(16, 16);
  assert.ok(counts.programs > opened.programs && counts.draws > opened.draws, 'the first picture does not wait for it');
  await room.run(300);
  room.arrive();
  stage.wake();
  let before = { ...counts };
  await room.run(16, 16);
  assert.deepEqual([counts.uploads - before.uploads, counts.draws - before.draws], [1, 0], 'the frame after it has come is for handing it over');
  before = { ...counts };
  await room.run(16, 16);
  assert.ok(counts.draws > before.draws && counts.uploads === before.uploads, 'and the next one is a picture again');
  stage.dispose();
});

test('getting things ready never holds up whoever asks for it: nothing is drawn in that moment', async () => {
  const canvas = room.canvas();
  const stage = new Stage(canvas);
  stage.scene.add(makeTable(46, 74));
  stage.frame(UPRIGHT);
  const counts = room.counts(canvas);
  const before = { ...counts };
  let ready = false;
  void stage.prepare([makeOrange(1.5)]).then(() => (ready = true));
  assert.equal(counts.draws, before.draws, 'whoever asks is busy putting up the table');
  // Nobody has started this stage: it gets things ready by itself, a moment later.
  for (let i = 0; i < 50 && !ready; i++) await new Promise((done) => setTimeout(done, 2));
  assert.ok(ready, 'it is told when they are ready');
  assert.ok(counts.programs > before.programs);
  // What was got ready is drawn without anything new, shadows and all.
  const programs = counts.programs;
  stage.scene.add(makeOrange(1.5));
  stage.start();
  await room.run(200);
  assert.equal(counts.programs, programs);
  assert.equal(counts.twice, 0);
  stage.dispose();
});

test('on a stage that is being drawn things are got ready with its pictures, one lot with each', async () => {
  const { stage, counts } = await table();
  await rest();
  const before = { ...counts, drawn: stage.cost.drawn };
  const ready: number[] = [];
  for (let lot = 0; lot < 3; lot++) void stage.prepare([makeOrange(1 + lot)]).then(() => ready.push(stage.cost.drawn - before.drawn));
  assert.equal(counts.draws, before.draws, 'nothing at once');
  await room.run(100);
  assert.deepEqual(ready, [1, 2, 3], 'the table wakes up for it, and each lot goes with a picture of its own');
  stage.dispose();
});

test('things that wait to be got ready are not forgotten when the stage is stopped, and nobody waits for a stage that is closed', async () => {
  const { stage } = await table();
  await rest();
  let ready = 0;
  for (let lot = 0; lot < 3; lot++) void stage.prepare([makeOrange(1 + lot)]).then(() => ready++);
  await room.run(16, 16);
  stage.stop();
  for (let i = 0; i < 50 && ready < 3; i++) await new Promise((done) => setTimeout(done, 2));
  assert.equal(ready, 3, 'the stage goes on with it by itself');
  let told = false;
  void stage.prepare([makeOrange(1)]).then(() => (told = true));
  stage.dispose();
  await new Promise((done) => setTimeout(done, 5));
  assert.ok(told);
  let late = false;
  void stage.prepare([makeOrange(1)]).then(() => (late = true));
  await new Promise((done) => setTimeout(done, 5));
  assert.ok(late, 'nor for one that was closed before');
});

test('a stage that is stopped and started again draws once for every frame, not twice', async () => {
  const { stage } = await table();
  stage.stop();
  stage.start();
  stage.stop();
  stage.start();
  stage.frames.add(() => stage.wake());
  await room.run(100);
  const before = stage.cost.drawn;
  await room.run(1000);
  const drawn = stage.cost.drawn - before;
  assert.ok(drawn >= 58 && drawn <= 61, `${drawn} pictures in a second`);
  stage.dispose();
});

// --- Sharp or smooth. Last: what is learnt here stays for the whole page. ---

test('a phone that cannot keep up gets a picture with fewer pixels, and the next table begins with that', async () => {
  const { stage } = await table();
  assert.equal(stage.cost.ratio, 2);
  await rest();
  const before = ladder.step;
  stage.frames.add(() => stage.wake());
  // Every picture takes two frames of the screen.
  await room.run(2000, 33.4);
  assert.equal(ladder.step, before + 1);
  assert.equal(stage.cost.ratio, SHARPNESS[before + 1]);
  stage.dispose();
  const next = await table();
  assert.equal(next.stage.cost.ratio, SHARPNESS[before + 1]);
  next.stage.dispose();
});
