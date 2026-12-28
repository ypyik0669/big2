// Puts the two scenes on the page: one plays by itself at the top, and either opens over the whole screen to be played.
import { Stage, calm, clamp } from './stage.js';
import { gateGame } from './gate.js';
import { sfx } from './sfx.js';
import { cardFace, onIvory, tilePaint, TABLES } from './faces.js';
import { SLAMS } from './slams.js';
import { tileBacks, wearBack } from './things.js';

const $ = (id) => document.getElementById(id);
await Promise.race([
  Promise.all([document.fonts.load("700 40px 'Barlow Condensed'"), document.fonts.load("40px 'Yuji Boku'", '龍門瓜子一萬東發中')]),
  new Promise((done) => setTimeout(done, 3500)),
]);

const canvas = $('scene');
const stage = new Stage(canvas);
const play = $('play');
let open = null; // 'gate', 'mahjong' or 'shop' while something is being played
let mahjong = null;
/** The show that is running at the top of the page. A new one, or somebody playing, takes its place. */
let acting = null;

// --- In-Between ---
const big = (text, more, tone) => {
  const el = $('big');
  el.innerHTML = '';
  const b = document.createElement('b');
  b.textContent = text;
  el.append(b);
  if (more) {
    const s = document.createElement('span');
    s.textContent = more;
    el.append(s);
  }
  el.dataset.tone = tone;
  el.classList.remove('pop');
  void el.offsetWidth;
  el.classList.add('pop');
};
const gate = gateGame(stage, {
  told(g) {
    if (open !== 'gate' && open !== null) return;
    $('pot').textContent = g.pot;
    $('mine').textContent = g.mine;
    const bubble = $('risk');
    bubble.hidden = !g.risk || g.phase !== 'pulling';
    bubble.textContent = `射 ${g.risk} 颗`;
    if (open !== 'gate') return;
    const n = g.high - g.low - 1;
    $('hint').textContent = {
      dealing: '开门…',
      aim: n <= 2 ? `门很窄，只有 ${n} 个点数能进。射不射？` : `中间 ${n} 个点数都算进。按住牌往下拉`,
      pulling: '',
      flying: '',
      done: g.mine < 2 ? '瓜子快没了，给你添一把' : '',
    }[g.phase] ?? '';
    $('act1').hidden = !['aim', 'done'].includes(g.phase);
    $('act1').textContent = g.phase === 'done' ? '再开一门' : '不射，换一门';
    $('act1').dataset.go = g.phase === 'done' ? '' : 'quiet';
    $('act2').hidden = true;
  },
  result: (text, more, tone) => (open === 'gate' || !open) && open && big(text, more, tone),
  flash() {
    if (calm) return;
    $('flash').animate([{ opacity: 0.75 }, { opacity: 0 }], { duration: 260 });
  },
});
const first = [[2, 11, 6], [5, 8, 8], [3, 9, 7]];
let dealt = 0;
async function nextGate() {
  if (gate.game.mine < 2) gate.game.mine = 30;
  if (gate.game.pot < 6) gate.game.pot += 24;
  await gate.deal(first[dealt++]);
}

// --- Mahjong ---
const mahjongUi = {
  told(g) {
    if (open === 'gate') return;
    const words = {
      ready: '你只差一张五筒。摸一张',
      drawing: '',
      feel: g.felt > 30 ? '摸出来了吗？往上一推，翻开' : '用拇指在牌背上来回摸，刻痕会浮出来',
      turning: '',
      throw: '没用的牌。往上一甩，丢出去',
      thrown: '',
      raise: '就是它！往下狠狠一拍',
      slam: '',
      won: '',
    };
    $('hint').textContent = open === 'shop' ? '' : words[g.phase];
    $('act1').hidden = open === 'shop' || !['ready', 'won'].includes(g.phase);
    $('act1').textContent = g.phase === 'won' ? '再来一次' : '摸牌';
    $('act1').dataset.go = '';
    $('act2').hidden = open === 'shop' || g.phase !== 'won';
    $('act2').textContent = '换个拍法';
  },
  shout: (text) => big(text, '', 'good'),
};
async function loadMahjong() {
  if (mahjong) return mahjong;
  const { mahjongGame } = await import('./mahjong.js');
  mahjong = mahjongGame(stage, mahjongUi);
  mahjong.root.visible = false;
  await mahjong.reset();
  return mahjong;
}

// --- The shop: everything can be tried on the table before anything is bought ---
const worn = { table: 'nyonya', back: 'teal', slam: 'hand' };
const SHELF = [
  ['slam', '拍桌', Object.entries(SLAMS).map(([id, s]) => [id, s.name, { hand: 0, mend: 14.9, slipper: 12.9, durian: 12.9, crackers: 12.9 }[id]])],
  ['table', '桌面', Object.entries(TABLES).map(([id, s]) => [id, s.name, { nyonya: 0, marble: 9.9, plastic: 9.9 }[id]])],
  ['back', '牌背', Object.entries(tileBacks).map(([id, s]) => [id, s.name, { teal: 0, pink: 4.9, bamboo: 4.9 }[id]])],
];
const price = (rm) => (rm ? `RM ${rm.toFixed(2)}` : '免费');
$('shelf').innerHTML = SHELF.map(
  ([kind, title, items]) =>
    `<div class="row"><h4>${title}</h4><div class="scroll">${items.map(([id, name, rm]) => `<button type="button" data-kind="${kind}" data-id="${id}" aria-pressed="${worn[kind] === id}"><b>${name}</b><i>${price(rm)}</i></button>`).join('')}</div></div>`,
).join('');
$('shelf').addEventListener('click', async (event) => {
  const item = event.target.closest('button');
  if (!item) return;
  sfx.wake();
  const { kind, id } = item.dataset;
  worn[kind] = id;
  for (const other of $('shelf').querySelectorAll(`[data-kind=${kind}]`)) other.setAttribute('aria-pressed', other === item);
  if (kind === 'table') mahjong.table.wear(id);
  if (kind === 'back') wearBack(id);
  if (kind !== 'slam') sfx.clack(0.7);
  else await mahjong.trySlam(id);
});

// --- Opening and closing ---
const face = (draw, h) => Object.assign(draw, { className: 'mini', style: `height:${h}px` });
$('wants').append('等', face(onIvory(tilePaint('p5')), 34));

async function start(what) {
  sfx.wake();
  sfx.hush = false;
  acting = null;
  gate.halt();
  open = what;
  play.dataset.what = what === 'gate' ? 'gate' : 'mahjong';
  play.hidden = false;
  document.documentElement.classList.add('playing');
  play.prepend(canvas);
  $('big').classList.remove('pop');
  $('risk').hidden = true;
  $('shelf').hidden = what !== 'shop';
  $('hint').textContent = '';
  if (what === 'gate') {
    mahjong?.leave();
    gate.enter();
    gate.game.pot = 24;
    gate.game.mine = 30;
    dealt = 0;
    stage.start();
    await nextGate();
  } else {
    $('hint').textContent = '摆桌子…';
    await new Promise((done) => setTimeout(done, 30));
    gate.leave();
    await loadMahjong();
    mahjong.enter(what === 'shop');
    if (what === 'mahjong') await mahjong.reset();
    else mahjongUi.told(mahjong.game);
  }
  stage.start();
}
function close() {
  play.hidden = true;
  document.documentElement.classList.remove('playing');
  $('window').prepend(canvas);
  open = null;
  sfx.hush = true;
  mahjong?.leave();
  gate.halt();
  gate.enter();
  $('risk').hidden = true;
  watch();
}

for (const b of document.querySelectorAll('[data-play]')) b.addEventListener('click', () => void start(b.dataset.play));
$('close').addEventListener('click', close);
addEventListener('keydown', (e) => e.key === 'Escape' && open && close());
$('mute').addEventListener('click', () => {
  sfx.on = !sfx.on;
  $('mute').setAttribute('aria-pressed', !sfx.on);
  $('mute').textContent = sfx.on ? '声音开' : '声音关';
});
$('act1').addEventListener('click', () => {
  sfx.wake();
  $('big').classList.remove('pop');
  if (open === 'gate') void nextGate();
  else if (mahjong.game.phase === 'won') void mahjong.reset().then(() => mahjong.draw());
  else if (mahjong.game.phase === 'ready') void mahjong.draw();
});
$('act2').addEventListener('click', async () => {
  $('big').classList.remove('pop');
  await mahjong.reset();
  open = 'shop';
  mahjong.enter(true);
  $('shelf').hidden = false;
  mahjongUi.told(mahjong.game);
});

// --- Fingers ---
const at = (e) => {
  const box = canvas.getBoundingClientRect();
  return [e.clientX - box.left, e.clientY - box.top, e.timeStamp];
};
const scene = () => (open === 'gate' ? gate : open === 'mahjong' ? mahjong : null);
canvas.addEventListener('pointerdown', (e) => {
  if (!scene()) return;
  sfx.wake();
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {}
  scene().down(...at(e));
});
canvas.addEventListener('pointermove', (e) => scene()?.move(...at(e)));
for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, (e) => scene()?.up(...at(e)));
const follow = () => {
  if ($('risk').hidden) return;
  const h = canvas.clientHeight;
  $('risk').style.translate = `-50% ${clamp(h * (0.6 + gate.pull * 0.16), 0, h - 60)}px`;
};
stage.frames.add(follow);

// --- By itself, at the top of the page ---
let seen = true;
async function perform() {
  const mine = (acting = {});
  const story = [[2, 11, 6, 12], [5, 8, 8, 9], [3, 9, 5, 16], [1, 12, 12, 7], [6, 10, 8, 14]];
  for (let i = 0; acting === mine; i++) {
    const [low, high, third, amount] = story[i % story.length];
    gate.game.pot = 24;
    gate.game.mine = 30;
    await gate.deal([low, high, third]);
    await stage.wait(700);
    if (acting !== mine) return;
    await gate.show(amount);
    await stage.wait(500);
  }
}
function watch() {
  if (open) return;
  if (!seen || document.visibilityState !== 'visible') return stage.stop();
  stage.start();
  if (calm) {
    if (!gate.game.posts.length) void gate.deal([2, 11, 6]);
  } else if (!acting) void perform();
}
new IntersectionObserver(([entry]) => {
  seen = entry.isIntersecting;
  watch();
}).observe($('window'));
document.addEventListener('visibilitychange', () => (document.visibilityState === 'visible' ? (open ? stage.start() : watch()) : stage.stop()));

gate.enter();
watch();
document.documentElement.dataset.ready = '';
window.demo = { stage, gate, start, close, get mahjong() { return mahjong; } };
window.ready = true;
$('late').hidden = true;
if (window.earlyTap) {
  window.earlyTap.textContent = window.earlyTap.dataset.name;
  void start(window.earlyTap.dataset.play);
}
