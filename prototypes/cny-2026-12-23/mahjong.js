// Mahjong on an upright phone. The hand stands on a rack of two tiers, so every tile is big. A drawn tile arrives face down:
// you rub it with your thumb and feel the carving before you see it. The winning tile is slammed onto the table.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ease, lerp, clamp, hop, settleHops } from './stage.js';
import { TILE, makeTable, makeTile } from './things.js';
import { canvas, soften, texture, tilePaint, TILE_PX } from './faces.js';
import { makeHome, makeOrange } from './home.js';
import { SLAMS } from './slams.js';
import { sfx } from './sfx.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const LEAN = 0.62;
const RACK_Z = 16.5;
const HAND = [
  ['p1', 'p2', 'p3', null, 'p4', 'p6', null, 'E', 'E'],
  ['p7', 'p8', 'p9', null, 'F', 'F', 'F'],
];
const DRAWS = ['B', 'p5'];
const POOL = ['N', 'p2', 'C', 's1', 'W', 'p8', 'm4', 'S', 'p1', 's6', 'm9', 'C', 's3', 'N', 'p7', 'm1', 's8'].map((k) => (k === 's1' ? 's2' : k));

/** Where the carving has an edge, as something that can glow. */
function edgesOf(paint) {
  const [w, h] = TILE_PX;
  const soft = soften(paint, 1.6);
  const a = soft.getContext('2d').getImageData(0, 0, w, h).data;
  const out = new ImageData(w, h);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      const slope = Math.hypot(a[i + 7] - a[i - 1], a[i + w * 4 + 3] - a[i - w * 4 + 3]) / 150;
      // Seen through the tile from behind, so left and right are swapped.
      out.data.set([255, 246, 220, Math.min(255, slope * 330)], (y * w + (w - 1 - x)) * 4);
    }
  return canvas(w, h, (g) => g.putImageData(out, 0, 0));
}

export function mahjongGame(stage, ui) {
  const root = new THREE.Group();
  stage.scene.add(root);
  const table = makeTable('nyonya', 46, 74);
  table.position.z = -8;
  root.add(table);
  const home = makeHome();
  home.position.set(0, -16, -4);
  root.add(home);
  const orange = makeOrange(2.3);
  orange.position.set(12.2, 0, -21);
  root.add(orange);

  // The rack: two wooden steps, each with a lip to hold the tiles.
  const wood = new THREE.MeshStandardMaterial({ color: 0x8a4b2a, roughness: 0.5 });
  const step = (w, h, d, y, z) => {
    const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, 0.3), wood);
    m.position.set(0, y, z);
    m.castShadow = m.receiveShadow = true;
    root.add(m);
  };
  step(21.6, 0.9, 5, 0.45, RACK_Z + 0.5);
  step(21.6, 3.6, 3.4, 1.8, RACK_Z - 3.3);
  step(21.6, 1.5, 0.7, 0.75, RACK_Z + 2.7);
  step(21.6, 4.3, 0.6, 2.15, RACK_Z - 1.7);

  const seats = [];
  const slot = (tier, x) => ({ p: V(x, tier ? 3.6 + 1.62 : 0.9 + 1.62, tier ? RACK_Z - 3.5 : RACK_Z + 0.9), r: -LEAN });
  const xs = (row) => {
    const widths = row.map((k) => (k ? TILE.w + 0.05 : 0.42));
    const total = widths.reduce((a, b) => a + b, 0);
    let x = -total / 2;
    return row.map((_, i) => ((x += widths[i]), x - widths[i] / 2));
  };
  const loose = [];
  const stand = (kind, tier, x) => {
    const tile = makeTile(kind);
    const s = slot(tier, x);
    tile.position.copy(s.p);
    tile.rotation.x = s.r;
    root.add(tile);
    seats.push(tile);
    return tile;
  };

  // The others: their tiles stand with their backs to us.
  const rival = (x, z, turn, n, scale = 0.92) => {
    for (let i = 0; i < n; i++) {
      const tile = makeTile('B');
      const along = (i - (n - 1) / 2) * (TILE.w + 0.06) * scale;
      tile.scale.setScalar(scale);
      tile.position.set(x + Math.cos(turn) * along, (TILE.h / 2) * scale + 0.02, z - Math.sin(turn) * along);
      tile.rotation.y = turn;
      root.add(tile);
      loose.push(tile);
    }
  };
  rival(0, -27.5, Math.PI, 13, 0.86);
  rival(-15.6, -11, Math.PI / 2, 13, 0.8);
  rival(15.6, -11, -Math.PI / 2, 10, 0.8);
  for (const [i, k] of ['m7', 'm8', 'm9'].entries()) {
    const tile = makeTile(k);
    tile.scale.setScalar(0.8);
    tile.position.set(12.2, TILE.d * 0.4, -21.5 + 13.2 + i * 2.15);
    tile.rotation.set(-Math.PI / 2, 0, -Math.PI / 2);
    root.add(tile);
    loose.push(tile);
  }

  // The pool: thrown in the middle, the way it is done here, not laid out in rows.
  const spots = [];
  const inPool = (kind) => {
    let best = null;
    for (let tries = 0; tries < 160; tries++) {
      const p = V((Math.random() * 2 - 1) * 9.4, 0, -21 + Math.random() * 25);
      const room = Math.min(9, ...spots.map((s) => s.distanceTo(p)));
      if (!best || room > best.room) best = { p, room };
      if (room > 4.35 && tries > 20) break;
    }
    spots.push(best.p);
    return { p: V(best.p.x, TILE.d * 0.46, best.p.z), turn: (Math.random() - 0.5) * 1.5 };
  };
  const lay = (tile, { p, turn }) => {
    tile.position.copy(p);
    tile.rotation.set(-Math.PI / 2, 0, turn);
  };
  function fillPool() {
    for (const kind of POOL) {
      const tile = makeTile(kind);
      tile.scale.setScalar(0.92);
      lay(tile, inPool(kind));
      root.add(tile);
      loose.push(tile);
    }
  }

  // The echo under the thumb.
  const [pw, ph] = TILE_PX;
  const mask = canvas(pw, ph, () => {});
  const echo = canvas(pw, ph, () => {});
  const echoTexture = texture(echo);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(TILE.w * 0.96, TILE.h * 0.96), new THREE.MeshBasicMaterial({ map: echoTexture, transparent: true, depthWrite: false }));
  glow.position.z = -TILE.d / 2 - 0.02;
  glow.rotation.y = Math.PI;

  const game = { phase: 'idle', turn: 0, drawn: null, slam: 'hand', felt: 0 };
  let edges = null;
  let edgeData = null;
  let finger = null;
  let wasOn = false;
  const FEEL = { p: V(0, 11.6, 29.6), r: V(-0.78, Math.PI, 0) };
  const BIG = 1.85;

  const reach = (p, power) => {
    for (const t of [...loose, ...seats]) {
      if (t === game.drawn || !t.parent) continue;
      const d = Math.hypot(t.position.x - p.x, t.position.z - p.z);
      hop(t, (62 * power) / (1 + d * 0.045));
    }
  };

  async function reset() {
    for (const t of [...seats, game.drawn].filter(Boolean)) root.remove(t);
    for (const t of loose.splice(33)) root.remove(t);
    seats.length = 0;
    spots.length = 0;
    game.drawn = null;
    game.turn = 0;
    game.won = false;
    fillPool();
    HAND.forEach((row, tier) => xs(row).forEach((x, i) => row[i] && stand(row[i], tier, tier ? x - 1.5 : x)));
    game.phase = 'ready';
    ui.told(game);
  }

  async function draw() {
    const kind = DRAWS[Math.min(game.turn, DRAWS.length - 1)];
    game.phase = 'drawing';
    game.felt = 0;
    const tile = (game.drawn = makeTile(kind));
    root.add(tile);
    const from = V(-9, 2, -24);
    const paint = tilePaint(kind);
    edges = edgesOf(paint);
    edgeData = edges.getContext('2d').getImageData(0, 0, pw, ph).data;
    mask.getContext('2d').clearRect(0, 0, pw, ph);
    tile.add(glow);
    ui.told(game);
    sfx.clack(0.5);
    await stage.tween(560, (t) => {
      tile.position.lerpVectors(from, FEEL.p, t);
      tile.position.y += Math.sin(t * Math.PI) * 5;
      tile.rotation.set(lerp(Math.PI / 2, FEEL.r.x, t), lerp(0, FEEL.r.y, t), (1 - t) * 0.7);
      tile.scale.setScalar(lerp(0.92, BIG, t));
    }, ease.out);
    game.phase = 'feel';
    ui.told(game);
  }

  /** Rubs at a place on the tile, given from 0 to 1 across and down. */
  function rub(u, v) {
    const g = mask.getContext('2d');
    const spot = g.createRadialGradient(u * pw, v * ph, 4, u * pw, v * ph, 62);
    spot.addColorStop(0, 'rgb(255 255 255 / 0.95)');
    spot.addColorStop(0.55, 'rgb(255 255 255 / 0.5)');
    spot.addColorStop(1, 'rgb(255 255 255 / 0)');
    g.fillStyle = spot;
    g.fillRect(0, 0, pw, ph);
    const i = (clamp(Math.round(v * ph), 0, ph - 1) * pw + clamp(Math.round(u * pw), 0, pw - 1)) * 4 + 3;
    const on = edgeData[i] > 90;
    if (on && !wasOn) sfx.feel(1);
    wasOn = on;
    game.felt++;
  }

  async function turnOver() {
    stage.dimTo = 0;
    game.phase = 'turning';
    ui.told(game);
    const tile = game.drawn;
    tile.remove(glow);
    sfx.clack(0.8, 0.3);
    await stage.tween(280, (t) => {
      tile.rotation.y = Math.PI * (1 - t);
      tile.position.y = FEEL.p.y + Math.sin(t * Math.PI) * 2.4;
    }, ease.inOut);
    game.won = tile.userData.kind === 'p5';
    game.phase = game.won ? 'raise' : 'throw';
    if (game.won) sfx.goal();
    ui.told(game);
  }

  /** A tile that is no use goes out onto the table. */
  async function discard() {
    game.phase = 'thrown';
    ui.told(game);
    const tile = game.drawn;
    const from = tile.position.clone();
    const to = inPool(tile.userData.kind);
    await stage.tween(360, (t) => {
      tile.position.lerpVectors(from, to.p, t);
      tile.position.y += Math.sin(t * Math.PI) * 3.4;
      tile.rotation.set(lerp(FEEL.r.x, -Math.PI / 2, Math.min(1, t * 1.25)), 0, to.turn * t);
      tile.scale.setScalar(lerp(BIG, 0.92, t));
    }, ease.linear);
    sfx.clack(1);
    lay(tile, to);
    loose.push(tile);
    game.drawn = null;
    reach(to.p, 0.13);
    game.turn++;
    await stage.wait(420);
    await draw();
  }

  /** The winning tile comes down, and the whole table knows. */
  async function win() {
    game.phase = 'slam';
    ui.told(game);
    const tile = game.drawn;
    const from = tile.position.clone();
    const at = V(0, 0, 1);
    await stage.tween(170, (t) => {
      tile.position.y = from.y + t * 3;
      tile.rotation.x = FEEL.r.x + t * 0.5;
    }, ease.out);
    const high = tile.position.clone();
    await stage.tween(120, (t) => {
      tile.position.lerpVectors(high, V(at.x, TILE.d * 0.7, at.z), t);
      tile.rotation.x = lerp(FEEL.r.x + 0.5, -Math.PI / 2, t);
      tile.scale.setScalar(lerp(BIG, 1.5, t));
    }, ease.in);
    ui.shout('自摸！');
    sfx.say('自摸');
    const eye = stage.eye.clone();
    await SLAMS[game.slam].run(stage, at, (power) => reach(at, power));
    stage.eye.copy(eye);
    sfx.win();
    // Everything is shown: the hand is pushed over.
    await stage.wait(200);
    const order = [...seats];
    order.forEach((t, i) => {
      delete t.userData.hop;
      const p = t.position.clone();
      const r = t.rotation.x;
      const row = i < 7 ? 0 : 1;
      stage.tween(300 + i * 26, (k) => {
        const e = clamp(k * 1.5 - i * 0.03, 0, 1);
        t.rotation.x = lerp(r, -Math.PI / 2 + 0.32, e);
        t.position.set(p.x, lerp(p.y, row ? 4.9 : 2.2, e), p.z + e * 0.5);
        t.rotation.z = 0;
      }, ease.out);
      setTimeout(() => sfx.clack(0.4, 0), 40 + i * 26);
    });
    await stage.wait(700);
    game.phase = 'won';
    ui.told(game);
  }

  /** Tries an effect on the table as it is: the shop lets you do this before you buy. */
  async function trySlam(id) {
    if (game.busy) return;
    game.busy = true;
    game.slam = id;
    const at = V(0, 0, -5);
    await SLAMS[id].run(stage, at, (power) => reach(at, power));
    game.busy = false;
  }

  const each = (dt) => {
    home.step(stage.time);
    settleHops([...loose, ...seats], dt);
    if (game.phase === 'feel') {
      const g = mask.getContext('2d');
      g.globalCompositeOperation = 'destination-out';
      g.fillStyle = `rgb(0 0 0 / ${Math.min(1, dt * 2.6)})`;
      g.fillRect(0, 0, pw, ph);
      g.globalCompositeOperation = 'source-over';
      const e = echo.getContext('2d');
      e.globalCompositeOperation = 'copy';
      e.drawImage(edges, 0, 0);
      e.globalCompositeOperation = 'destination-in';
      e.drawImage(mask, 0, 0);
      echoTexture.needsUpdate = true;
      game.drawn.position.y = FEEL.p.y + Math.sin(stage.time * 0.0026) * 0.12;
    } else if (game.phase === 'raise') {
      game.drawn.position.y = FEEL.p.y + Math.sin(stage.time * 0.006) * 0.35;
    }
  };

  /** Which part of the face-down tile is under a point of the screen: across and down, 0 to 1. */
  const overTile = (x, y) => {
    const tile = game.drawn;
    const corner = (sx, sy) => stage.toScreen(tile.localToWorld(V((sx * TILE.w) / 2, (sy * TILE.h) / 2, -TILE.d / 2)));
    const [a, b, c] = [corner(1, 1), corner(-1, 1), corner(1, -1)];
    const [ux, uy, vx, vy] = [b.x - a.x, b.y - a.y, c.x - a.x, c.y - a.y];
    const det = ux * vy - uy * vx;
    const [dx, dy] = [x - a.x, y - a.y];
    return [(dx * vy - dy * vx) / det, (ux * dy - uy * dx) / det];
  };

  return {
    root,
    game,
    table,
    reset,
    draw,
    turnOver,
    discard,
    win,
    trySlam,
    /** In the shop the shelf covers the foot of the screen, so the table moves up. */
    enter(shop = false) {
      root.visible = true;
      stage.viewWidth = 21.4;
      stage.minFov = 45;
      stage.viewAt = 43;
      stage.eye.set(0, 36, 47);
      stage.look.set(0, 1.4, shop ? 9.5 : 1.5);
      stage.size();
      if (!stage.frames.has(each)) stage.frames.add(each);
      stage.onDim = home.dim;
    },
    leave() {
      root.visible = false;
      stage.frames.delete(each);
      stage.dimTo = 0;
    },
    down(x, y, time) {
      finger = { x, y, x0: x, y0: y, t0: time, path: 0, fast: 0 };
      wasOn = false;
      if (game.phase === 'feel') {
        const [u, v] = overTile(x, y);
        if (u > -0.1 && u < 1.1 && v > -0.1 && v < 1.1) {
          stage.dimTo = 0.86;
          rub(u, v);
        }
      }
    },
    move(x, y, time) {
      if (!finger) return;
      const [px, py] = [finger.x, finger.y];
      const speed = (y - py) / Math.max(1, time - (finger.t ?? finger.t0));
      finger.fast = lerp(finger.fast, speed, 0.5);
      Object.assign(finger, { x, y, t: time });
      if (game.phase === 'feel') {
        const steps = Math.max(1, Math.ceil(Math.hypot(x - px, y - py) / 5));
        for (let i = 1; i <= steps; i++) {
          const [u, v] = overTile(lerp(px, x, i / steps), lerp(py, y, i / steps));
          if (u > -0.05 && u < 1.05 && v > -0.05 && v < 1.05) rub(u, v);
        }
        ui.told(game);
      }
    },
    up(x, y, time) {
      if (!finger) return;
      const { x0, y0, t0, fast } = finger;
      finger = null;
      stage.dimTo = 0;
      const tap = Math.hypot(x - x0, y - y0) < 9 && time - t0 < 350;
      const flick = y0 - y > 46 && fast < -0.45;
      const slam = y - y0 > 46 && fast > 0.45;
      if (game.phase === 'feel' && (flick || (tap && game.felt > 24))) void turnOver();
      else if (game.phase === 'throw' && (flick || tap)) void discard();
      else if (game.phase === 'raise' && (slam || tap || flick)) void win();
    },
  };
}
