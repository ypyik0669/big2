// In-Between as a shot at goal. Two cards stand as the posts of the dragon gate, with every winning number laid out between
// them, so the odds are something you see. The third card is shot with a slingshot: the further you pull, the more you risk.
import * as THREE from 'three';
import { ease, lerp, clamp, calm } from './stage.js';
import { CARD, Seeds, makeBand, makeCard, makeDecal, makeSlingshot, makeTable, makeTin, turnUp } from './things.js';
import { makeHome, makeOrange } from './home.js';
import { RANKS, canvas, texture, nyonya, BRUSH } from './faces.js';
import { sfx } from './sfx.js';

const GATE_Z = -9;
/** The card in the sling is drawn smaller than those in the gate, so that it never hides them. */
const SMALL = 0.74;
const SLOT = 1.42;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const pick = (a) => a[Math.floor(Math.random() * a.length)];

export function gateGame(stage, ui) {
  const root = new THREE.Group();
  stage.scene.add(root);
  const table = makeTable('nyonya', 40, 96);
  table.position.z = -14;
  root.add(table);

  const home = makeHome();
  root.add(home);
  for (const [x, z, r, turn] of [[-11.6, -16, 2.7, 0.4], [-14.4, -11.5, 2.4, 2.2], [13.2, -17, 2.7, 4]]) {
    const orange = makeOrange(r);
    orange.position.set(x, 0, z);
    orange.rotation.y = turn;
    root.add(orange);
  }

  const tin = makeTin(9.4, 4.6);
  tin.position.set(0, 0, -19.5);
  root.add(tin);
  const seeds = new Seeds(420);
  root.add(seeds.mesh);

  const sling = makeSlingshot();
  sling.position.set(0, -0.6, 25);
  sling.rotation.x = -0.1;
  root.add(sling);
  const bands = [makeBand(), makeBand()];
  root.add(...bands);
  const forks = [V(-3.85, 4.9, 24.7), V(3.85, 4.9, 24.7)];
  const HOME = V(0, 4.2, 25.6);
  const pouch = HOME.clone();

  // The red banner between the posts: the lintel of the gate.
  const banner = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 2.5, 24, 1),
    new THREE.MeshStandardMaterial({
      side: THREE.DoubleSide,
      roughness: 0.6,
      map: texture(
        canvas(1024, 200, (g, w, h) => {
          g.fillStyle = '#c9252b';
          g.fillRect(0, 0, w, h);
          nyonya(g, 0, 0, w, 24, 24, { ground: '#8f161c' });
          nyonya(g, 0, h - 24, w, 24, 24, { ground: '#8f161c' });
          g.fillStyle = '#f4c542';
          g.font = `128px ${BRUSH}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText('龍　門', w / 2, h / 2 + 4);
        }),
      ),
    }),
  );
  banner.castShadow = true;
  root.add(banner);

  const game = { low: 2, high: 11, pot: 24, mine: 30, phase: 'idle', posts: [], numbers: [], shot: 0 };
  let ball = null;
  let pull = 0;
  let flutter = 0;

  const xOf = (rank) => {
    // Between the posts every number has a place. The posts stand just outside them.
    const n = game.high - game.low - 1;
    return (rank - game.low - (n + 1) / 2) * SLOT;
  };
  const postX = (side) => ((game.high - game.low - 1) / 2) * SLOT * side + side * (CARD.w / 2 + 0.3);

  const heap = (n) => {
    for (let i = 0; i < n; i++) {
      const r = Math.sqrt(Math.random()) * 3.6;
      const a = Math.random() * 7;
      seeds.put(V(Math.cos(a) * r, 0, tin.position.z + Math.sin(a) * r), null, Infinity).p.y = 2.6 + Math.random() * 2.6 * (1 - r / 5);
    }
  };
  heap(110);

  const hang = (t = 0) => {
    const [a, b] = [game.posts[0].position, game.posts[1].position];
    const wide = Math.max(3.2, b.x - a.x - 1.2);
    banner.position.set((a.x + b.x) / 2, CARD.h + 1.1 + t, GATE_Z + 0.3);
    banner.scale.x = wide;
    const p = banner.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) * 2;
      p.setZ(i, Math.sin(stage.time * 0.004 + u * 5) * (0.12 + flutter));
      p.setY(i, (i < p.count / 2 ? 1.25 : -1.25) - (1 - u * u) * 0.5);
    }
    p.needsUpdate = true;
  };

  function clear() {
    for (const o of [...game.posts, ...game.numbers, ball].filter(Boolean)) root.remove(o);
    game.posts = [];
    game.numbers = [];
    ball = null;
  }

  /** Two cards are dealt and stand up as the gate. `fixed`: [low, high, third] for the first shots, which tell the story. */
  async function deal(fixed) {
    clear();
    game.phase = 'dealing';
    if (fixed) [game.low, game.high, game.third] = fixed;
    else {
      do {
        const [a, b] = [Math.floor(Math.random() * 13), Math.floor(Math.random() * 13)];
        [game.low, game.high] = [Math.min(a, b), Math.max(a, b)];
      } while (game.high - game.low < 2);
      game.third = Math.floor(Math.random() * 13);
    }
    banner.visible = true;
    ui.told(game);
    const suits = [pick([0, 2]), pick([1, 3])];
    [game.low, game.high].forEach((rank, i) => {
      const post = makeCard(rank, suits[i]);
      post.position.set(postX(i ? 1 : -1), 0, GATE_Z);
      post.userData.pivot = 1;
      game.posts.push(post);
      root.add(post);
    });
    hang(8);
    sfx.card();
    const rise = game.posts.map((post, i) =>
      stage.tween(420 + i * 160, (t) => {
        const lie = (1 - t) * (Math.PI / 2);
        post.rotation.x = -lie;
        post.position.y = (Math.cos(lie) * CARD.h) / 2 + 0.05;
        post.position.z = GATE_Z + Math.sin(lie) * 3;
      }, ease.back),
    );
    setTimeout(() => sfx.card(0.8), 170);
    await Promise.all(rise);
    for (let r = game.low + 1; r < game.high; r++) {
      const n = makeDecal(RANKS[r], 2.9, '#ffd45e');
      n.position.x = xOf(r);
      n.position.z = GATE_Z + 2.6;
      n.material.opacity = 0;
      game.numbers.push(n);
      root.add(n);
    }
    stage.tween(260, (t) => {
      hang(8 * (1 - t));
      for (const n of game.numbers) n.material.opacity = t;
    }, ease.back);
    game.suit = pick([0, 1, 2, 3]);
    ball = makeCard(game.third, game.suit);
    turnUp(ball);
    ball.scale.setScalar(SMALL);
    root.add(ball);
    place();
    game.phase = 'aim';
    ui.told(game);
  }

  /** The card in the pouch follows the finger; the bands follow the card. */
  function place() {
    pouch.set(HOME.x + (game.dx ?? 0), HOME.y - pull * 2.4, HOME.z + pull * 9.5);
    if (ball && game.phase !== 'flying') {
      ball.position.copy(pouch);
      ball.rotation.set(-0.42 - pull * 0.3, Math.PI, 0);
    }
    const hold = game.phase === 'flying' ? game.rest : pouch;
    bands.forEach((b, i) => b.between(forks[i], V(hold.x + (i ? 1 : -1) * 2.2, hold.y - 0.3, hold.z + 0.1), 0.26 - pull * 0.09));
  }
  place();
  const most = () => Math.min(game.pot, game.mine);
  const risk = () => Math.max(1, Math.round(ease.linear(clamp((pull - 0.12) / 0.88, 0, 1)) * (most() - 1)) + 1);

  async function shoot(amount) {
    game.phase = 'flying';
    const { third, low, high } = game;
    const post = third === low ? 0 : third === high ? 1 : -1;
    const goal = third > low && third < high;
    ui.told(game);
    const from = ball.position.clone();
    const gx = post >= 0 ? game.posts[post].position.x : goal ? xOf(third) : third < low ? postX(-1) - 5.2 - (low - third) * 0.5 : postX(1) + 5.2 + (third - high) * 0.5;
    const at = V(gx, post >= 0 ? 5 : 4.4, GATE_Z);
    sfx.snap();
    stage.shake(0.35, 180);
    game.rest = pouch.clone();
    const start = pouch.clone();
    const kept = pull;
    // The bands spring back and shiver.
    stage.tween(520, (t, ms) => {
      const swing = Math.exp(-ms / 110) * Math.cos(ms * 0.055);
      game.rest.lerpVectors(HOME, start, swing * 0.8);
      pull = kept * Math.max(0, 1 - t * 4);
      place();
    }, ease.linear);

    // The flight: quick out of the sling, then time slows as the card comes to the gate and turns its face.
    const spin = 3 * Math.PI;
    const eye0 = stage.eye.clone();
    const look0 = stage.look.clone();
    let held = false;
    await stage.tween(760, (t) => {
      ball.position.lerpVectors(from, at, t);
      ball.position.y = lerp(from.y, at.y, t) + Math.sin(t * Math.PI) * 4.6;
      const turned = spin * t;
      ball.rotation.set(-0.3 * (1 - t), Math.PI + turned, Math.sin(t * 9) * 0.16 * (1 - t));
      ball.scale.setScalar(lerp(SMALL, 0.72, t));
      // It stays a secret until the last half turn, right in the gate.
      if (turned > 2.5 * Math.PI && !ball.shown) {
        ball.shown = true;
        turnUp(ball, third, game.suit);
      }
      if (t > 0.72 && !held && !calm) {
        held = true;
        stage.speed = 0.17;
        sfx.hold();
      }
      const near = clamp((t - 0.45) / 0.55, 0, 1);
      stage.eye.lerpVectors(eye0, V(gx * 0.4, 9, 17), ease.inOut(near) * 0.6);
      stage.look.lerpVectors(look0, V(gx * 0.7, 7.2, GATE_Z), ease.inOut(near) * 0.9);
    }, (t) => 1 - (1 - t) ** 1.5);
    stage.speed = 1;

    if (goal) {
      sfx.goal();
      flutter = 0.7;
      stage.tween(900, (t) => (flutter = 0.7 * (1 - t)), ease.out);
      game.numbers[third - low - 1]?.scale.setScalar(1.5);
      const into = V(tin.position.x, 4.2, tin.position.z);
      await stage.wait(330);
      await stage.tween(330, (t) => {
        // Tips over flat, slips under the banner and drops into the tin.
        ball.position.lerpVectors(at, into, t);
        ball.position.y = lerp(at.y, into.y, t) + Math.sin(t * Math.PI) * 2.4;
        ball.rotation.set(-Math.min(1, t * 1.8) * 1.45, Math.PI + spin, 0);
        ball.scale.setScalar(lerp(0.72, 0.6, t));
      }, ease.linear);
      root.remove(ball);
      stage.shake(0.5, 260);
      game.pot -= amount;
      game.mine += amount;
      ui.result('进！', `+${amount}`, 'good');
      sfx.seeds(18 + amount, 0.9);
      for (let i = 0; i < 14 + amount * 2; i++) {
        const v = V((Math.random() - 0.5) * 24, 74 + Math.random() * 40, 26 + Math.random() * 38);
        seeds.put(V((Math.random() - 0.5) * 5, 5.2, tin.position.z), v, 4, 0.14, V(0, 0, 34));
      }
    } else if (post >= 0) {
      sfx.post();
      stage.shake(2.3, 620);
      ui.flash();
      const hit = game.posts[post];
      const side = post ? 1 : -1;
      const lost = Math.min(game.mine, amount * 2);
      ui.result('撞柱！', `−${lost}`, 'bad');
      stage.tween(620, (t) => {
        // The post goes over backwards and takes the banner with it.
        hit.rotation.x = -t * (Math.PI / 2) * 0.98;
        hit.rotation.z = side * -0.25 * t;
        hit.position.y = (Math.cos(t * 1.54) * CARD.h) / 2 + 0.08;
        hit.position.z = GATE_Z - Math.sin(t * 1.54) * 4.6;
        banner.position.y = lerp(CARD.h + 1.1, 0.3, t);
        banner.rotation.set(-t * 1.4, 0, side * -0.5 * t);
        banner.position.z = GATE_Z + 0.3 + t * 2.5;
      }, (t) => (t < 0.62 ? (t / 0.62) ** 2 : 1 - Math.sin(((t - 0.62) / 0.38) * Math.PI) * 0.07));
      await stage.tween(560, (t) => {
        ball.position.set(lerp(at.x, at.x + side * 5, t), Math.max(0.1, at.y + Math.sin(t * Math.PI) * 2 - t * t * 5), lerp(at.z, at.z + 9, t));
        ball.rotation.set(t * 4.7, Math.PI + spin + t * 3, side * t * 2);
      }, ease.linear);
      ball.rotation.set(-Math.PI / 2, 0, side * 0.5);
      ball.position.y = 0.1;
      pay(lost);
    } else {
      sfx.wide();
      ui.result('射歪', `−${amount}`, 'bad');
      const side = third < low ? -1 : 1;
      await stage.tween(420, (t) => {
        ball.position.set(at.x + side * 3 * t, lerp(at.y, 0.1, t * t), at.z - 9 * t);
        ball.rotation.set(-t * (Math.PI / 2), Math.PI + spin, side * t * 0.6);
      }, ease.linear);
      sfx.card(0.6);
      pay(amount);
    }
    ui.told(game);
    await stage.wait(1250);
    stage.tween(500, (t) => {
      stage.eye.lerpVectors(stage.eye, eye0, t);
      stage.look.lerpVectors(stage.look, look0, t);
    });
    game.phase = 'done';
    banner.rotation.set(0, 0, 0);
    ui.told(game);
  }
  function pay(n) {
    game.mine -= n;
    game.pot += n;
    sfx.seeds(10 + n, 0.7);
    for (let i = 0; i < 8 + n * 2; i++) {
      const p = V((Math.random() - 0.5) * 8, 3, 20 + Math.random() * 3);
      const s = 0.52 + Math.random() * 0.1;
      seeds.put(p, V(-p.x / s + (Math.random() - 0.5) * 6, 300 * s * 0.5 + 6, (tin.position.z - p.z) / s), 1.6, 0.5);
    }
  }

  const each = (dt) => {
    seeds.step(dt);
    home.step(stage.time);
    if (game.posts.length === 2 && game.phase !== 'dealing' && banner.rotation.x === 0) hang();
  };

  return {
    root,
    game,
    deal,
    shoot,
    /** Stops whatever is in the air. What was waiting for it is never told. */
    halt() {
      stage.tweens.clear();
      stage.speed = 1;
      pull = 0;
      flutter = 0;
      banner.rotation.set(0, 0, 0);
      Object.assign(game, { phase: 'idle', risk: 0, dx: 0 });
      clear();
      banner.visible = false;
      place();
    },
    enter() {
      root.visible = true;
      stage.viewWidth = 24.5;
      stage.minFov = 41;
      stage.viewAt = 49;
      stage.eye.set(0, 18, 54);
      stage.look.set(0, 2.9, -9);
      stage.size();
      stage.frames.add(each);
    },
    leave() {
      root.visible = false;
      stage.frames.delete(each);
    },
    down(x, y) {
      if (game.phase !== 'aim') return;
      game.from = { x, y };
      game.phase = 'pulling';
      ui.told(game);
    },
    move(x, y) {
      if (game.phase !== 'pulling') return;
      const reach = Math.min(230, stage.canvas.clientHeight * 0.26);
      const was = risk();
      pull = clamp((y - game.from.y) / reach, 0, 1);
      game.dx = clamp((x - game.from.x) * 0.02, -2, 2);
      place();
      game.risk = pull > 0.1 ? risk() : 0;
      if (game.risk && risk() !== was) sfx.creak(pull);
      ui.told(game);
    },
    up() {
      if (game.phase !== 'pulling') return;
      const amount = game.risk;
      game.dx = 0;
      if (!amount) {
        game.phase = 'aim';
        const p0 = pull;
        stage.tween(160, (t) => {
          pull = p0 * (1 - t);
          place();
        });
        ui.told(game);
        return;
      }
      void shoot(amount);
    },
    /** Pulls and lets go by itself, to show how it is done. */
    async show(amount) {
      game.phase = 'pulling';
      const to = clamp((amount - 1) / Math.max(1, most() - 1), 0, 1) * 0.88 + 0.12;
      await stage.tween(900, (t) => {
        pull = to * t;
        place();
        game.risk = pull > 0.1 ? risk() : 0;
        ui.told(game);
      });
      await stage.wait(260);
      game.risk = amount;
      await shoot(amount);
    },
    get pull() {
      return pull;
    },
  };
}
