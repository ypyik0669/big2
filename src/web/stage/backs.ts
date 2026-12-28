/** What cards and mahjong tiles look like from behind. One design serves both: see `ITEMS` in `src/shared/shop.ts`. */
import { canvas, CARD_PX, dot, IVORY, onCard, PINK, YELLOW, type Pen } from './paint.ts';

interface Back {
  /** Fills a field 400 across and `h` down. `tile`: for a mahjong tile, which is held in the hand and looked at closely. */
  paint(g: Pen, h: number, tile: boolean): void;
  /** What a tile looks like from the side: colours from its back to where the ivory begins. */
  side: readonly string[];
}
const W = CARD_PX[0];

/** The same every time, on every phone. */
export function dice(seed: number): () => number {
  let at = seed;
  return () => (at = (at * 48271) % 2147483647) / 2147483647;
}
const fill = (g: Pen, h: number, colour: string) => {
  g.fillStyle = colour;
  g.fillRect(0, 0, W, h);
};
/** A closed line through these points, as smooth as a brush would draw it. */
function blob(g: Pen, points: readonly (readonly [number, number])[]) {
  const mid = (i: number) => {
    const [a, b] = [points[i % points.length]!, points[(i + 1) % points.length]!];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const;
  };
  g.beginPath();
  g.moveTo(...mid(points.length - 1));
  points.forEach((point, i) => g.quadraticCurveTo(...point, ...mid(i)));
  g.closePath();
}
/** One stroke of a brush: thick in the middle, and gone at both ends. */
function stroke(g: Pen, from: readonly [number, number], by: readonly [number, number], to: readonly [number, number], wide: number) {
  const along = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
  const [nx, ny] = [(-(to[1] - from[1]) / along) * wide, ((to[0] - from[0]) / along) * wide];
  g.beginPath();
  g.moveTo(...from);
  g.quadraticCurveTo(by[0] + nx, by[1] + ny, ...to);
  g.quadraticCurveTo(by[0] - nx, by[1] - ny, ...from);
  g.fill();
}

// --- The Nyonya tiles of the game ---
function nyonyaBack(g: Pen, h: number, tile: boolean) {
  fill(g, h, tile ? '#0f6e68' : '#17706c');
  const s = tile ? W / 3 : 176;
  const down = tile ? h / 4 : s;
  for (let y = tile ? 0 : 16; y <= h + s; y += down)
    for (let x = tile ? 0 : 24; x <= W + s; x += s) {
      dot(g, x, y, s * (tile ? 0.293 : 0.34), PINK);
      if (!tile) dot(g, x, y, s * 0.2, '#f07f9f');
      dot(g, x + s / 2, y + down / 2, s * (tile ? 0.106 : 0.13), YELLOW);
    }
}

// --- A mat of screwpine leaves, with some of them dyed ---
function matBack(g: Pen, h: number) {
  const s = 40;
  const random = dice(77);
  const across = Array.from({ length: Math.ceil(h / s) }, (_, i) => (i % 7 === 3 ? '#1f7f74' : i % 7 === 5 ? '#c23a68' : '#dcb673'));
  const down = Array.from({ length: Math.ceil(W / s) }, (_, i) => (i % 5 === 2 ? '#c23a68' : '#d3aa63'));
  across.forEach((lying, y) =>
    down.forEach((standing, x) => {
      // Over two and under two, one further in every row.
      const over = (x + y) % 4 < 2;
      g.fillStyle = over ? lying : standing;
      g.fillRect(x * s, y * s, s, s);
      g.fillStyle = `rgb(${random() < 0.5 ? '255 240 205' : '92 52 14'} / ${(random() * 0.16).toFixed(3)})`;
      g.fillRect(x * s, y * s, s, s);
      // It dips where it goes under the next.
      const dip = over ? g.createLinearGradient(x * s, 0, (x + 1) * s, 0) : g.createLinearGradient(0, y * s, 0, (y + 1) * s);
      const first = (over ? x + y : x + y + 2) % 4 === 0;
      dip.addColorStop(first ? 0 : 1, 'rgb(70 36 8 / 0.42)');
      dip.addColorStop(first ? 0.28 : 0.72, 'rgb(70 36 8 / 0)');
      g.fillStyle = dip;
      g.fillRect(x * s, y * s, s, s);
      g.strokeStyle = 'rgb(84 46 12 / 0.34)';
      g.lineWidth = 2;
      for (const k of [0.32, 0.66]) {
        g.beginPath();
        if (over) g.rect(x * s, (y + k) * s, s, 0.1);
        else g.rect((x + k) * s, y * s, 0.1, s);
        g.stroke();
      }
    }),
  );
}

// --- Cut out of red paper: the goat of the year 2027 ---
const PAPER = '#fff3df';
const CUT = '#c3202a';
function plum(g: Pen, x: number, y: number, r: number, ink = PAPER, ground = CUT) {
  for (let i = 0; i < 5; i++) {
    const a = (i * 2 * Math.PI) / 5 - Math.PI / 2;
    dot(g, x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62, r * 0.46, ink);
  }
  dot(g, x, y, r * 0.4, ink);
  for (let i = 0; i < 5; i++) {
    const a = (i * 2 * Math.PI) / 5 - Math.PI / 2;
    dot(g, x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62, r * 0.13, ground);
  }
  dot(g, x, y, r * 0.17, ground);
}
function goatBack(g: Pen, h: number) {
  fill(g, h, CUT);
  const [cx, cy] = [W / 2, h / 2 + 6];
  // Round the face a border of teeth, as scissors leave them.
  g.fillStyle = PAPER;
  for (let i = 0; i < 44; i++) {
    const a = (i * 2 * Math.PI) / 44;
    g.beginPath();
    g.moveTo(cx + Math.cos(a - 0.05) * 172, cy + Math.sin(a - 0.05) * 172);
    g.lineTo(cx + Math.cos(a) * 154, cy + Math.sin(a) * 154);
    g.lineTo(cx + Math.cos(a + 0.05) * 172, cy + Math.sin(a + 0.05) * 172);
    g.fill();
  }
  g.strokeStyle = PAPER;
  g.lineWidth = 7;
  g.beginPath();
  g.arc(cx, cy, 175, 0, 7);
  g.stroke();
  for (const [x, y] of [[62, 62], [W - 62, 62], [62, h - 62], [W - 62, h - 62]] as const) plum(g, x, y, 42);

  g.save();
  g.translate(cx, cy + 4);
  g.lineCap = 'round';
  for (const side of [-1, 1]) {
    g.save();
    g.scale(side, 1);
    // The horn rolls up beside the face, thinner and thinner.
    const turns = 26;
    const at = (i: number) => {
      const t = i / turns;
      const a = -1.9 + t * 6.5;
      const r = 62 * (1 - t) + 9;
      return { x: 78 + Math.cos(a) * r, y: -24 + Math.sin(a) * r * 1.06, w: 42 * (1 - t) ** 0.7 + 5 };
    };
    g.strokeStyle = PAPER;
    for (let i = 0; i < turns; i++) {
      const [from, to] = [at(i), at(i + 1)];
      g.lineWidth = from.w;
      g.beginPath();
      g.moveTo(from.x, from.y);
      g.lineTo(to.x, to.y);
      g.stroke();
    }
    g.strokeStyle = CUT;
    for (let i = 2; i < turns - 8; i += 2) {
      const [now, next] = [at(i), at(i + 1)];
      const [dx, dy] = [next.x - now.x, next.y - now.y];
      const far = Math.hypot(dx, dy);
      const reach = now.w * 0.3;
      g.lineWidth = 4.4;
      g.beginPath();
      g.moveTo(now.x - (dy / far) * reach, now.y + (dx / far) * reach);
      g.lineTo(now.x + (dy / far) * reach, now.y - (dx / far) * reach);
      g.stroke();
    }
    // An ear under it.
    g.fillStyle = PAPER;
    stroke(g, [40, 16], [100, 40], [122, 78], 26);
    g.fillStyle = CUT;
    stroke(g, [62, 34], [94, 50], [108, 68], 8);
    g.restore();
  }
  // The face, long and narrow at the foot, with a tuft on top and a beard below.
  g.fillStyle = PAPER;
  blob(g, [[-30, -78], [0, -92], [30, -78], [58, -34], [52, 20], [34, 78], [26, 104], [0, 116], [-26, 104], [-34, 78], [-52, 20], [-58, -34]]);
  g.fill();
  for (const [x, wide, down] of [[0, 15, 156], [-15, 10, 142], [15, 10, 142]] as const) stroke(g, [x * 0.7, 100], [x * 1.4, 128], [x * 0.9, down], wide);
  g.fillStyle = CUT;
  plum(g, 0, -40, 25, CUT, PAPER);
  for (const side of [-1, 1]) {
    // Eyes that laugh.
    g.strokeStyle = CUT;
    g.lineWidth = 7;
    g.beginPath();
    g.arc(side * 27, 10, 14, Math.PI + 0.25, 2 * Math.PI - 0.25);
    g.stroke();
    g.fillStyle = CUT;
    stroke(g, [side * 6, 84], [side * 15, 74], [side * 21, 82], 6);
    dot(g, side * 34, 40, 5, CUT);
    dot(g, side * 27, 56, 4, CUT);
  }
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(0, 88);
  g.lineTo(0, 98);
  g.moveTo(-13, 102);
  g.quadraticCurveTo(0, 110, 13, 102);
  g.stroke();
  g.restore();
}

// --- The bowl with the rooster, out of which everybody here has eaten rice ---
function roosterBack(g: Pen, h: number, tile: boolean) {
  fill(g, h, '#f6efe0');
  const edge = tile ? 16 : 12;
  g.strokeStyle = '#2f8f86';
  g.lineWidth = edge;
  g.strokeRect(edge / 2, edge / 2, W - edge, h - edge);
  g.lineWidth = 3;
  g.strokeRect(edge * 2, edge * 2, W - edge * 4, h - edge * 4);
  g.save();
  g.translate(W / 2 + 12, h / 2 + 4);
  g.scale(0.94, 0.94);
  // A leaf of the banana tree on his left.
  g.fillStyle = '#2f8f57';
  stroke(g, [-112, 158], [-206, 20], [-132, -96], 58);
  g.strokeStyle = '#bfe0b0';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(-114, 150);
  g.quadraticCurveTo(-166, 28, -133, -88);
  g.stroke();
  g.lineWidth = 2.6;
  for (let i = 0; i < 9; i++) {
    const [x, y] = [-128 - Math.sin(i * 0.38) * 22, 118 - i * 22];
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x - 24, y - 14);
    g.moveTo(x, y);
    g.lineTo(x + 18, y - 17);
    g.stroke();
  }
  // The peony on his right.
  for (const [x, y, r, colour] of [[106, 104, 38, '#e26a8f'], [134, 78, 32, '#ee8fab'], [82, 80, 28, '#ee8fab'], [110, 66, 32, '#d94f7b'], [108, 88, 22, '#f8c3d0']] as const) dot(g, x, y, r, colour);
  dot(g, 108, 84, 9, '#f2b83a');
  g.fillStyle = '#2f8f57';
  stroke(g, [96, 146], [142, 128], [158, 148], 13);
  stroke(g, [104, 140], [70, 128], [58, 146], 12);
  // Grass under his feet.
  for (let i = 0; i < 13; i++) stroke(g, [-86 + i * 15, 172], [-84 + i * 15 + (i % 2 ? 9 : -7), 158], [-80 + i * 15 + (i % 2 ? 15 : -12), 142 - (i % 3) * 7], 4);
  g.strokeStyle = '#dd9a24';
  g.lineWidth = 7;
  g.lineCap = 'round';
  for (const x of [-22, 16]) {
    g.beginPath();
    g.moveTo(x, 84);
    g.lineTo(x - 4, 154);
    for (const toe of [-20, -2, 15]) {
      g.moveTo(x - 4, 152);
      g.lineTo(x - 4 + toe, 165);
    }
    g.stroke();
  }
  // His tail, black and blue-green, up and over.
  for (const [bx, by, tx, ty, wide, colour] of [
    [92, -170, 158, -56, 34, '#15292c'], [66, -200, 142, -122, 30, '#1c5a5a'], [36, -196, 104, -168, 28, '#15292c'],
    [96, -120, 146, -8, 28, '#1c5a5a'], [82, -74, 118, 24, 22, '#15292c'],
  ] as const) {
    g.fillStyle = colour;
    stroke(g, [32, 40], [bx, by], [tx, ty], wide);
  }
  g.fillStyle = '#d2442c';
  blob(g, [[-66, 8], [-30, -12], [24, 4], [60, 28], [46, 74], [2, 100], [-46, 86], [-74, 48]]);
  g.fill();
  // The feathers of his neck.
  g.fillStyle = '#e8702f';
  blob(g, [[-84, -112], [-58, -108], [-36, -58], [-12, 0], [-34, 34], [-66, 36], [-88, 6], [-90, -60]]);
  g.fill();
  g.fillStyle = '#f7b03c';
  for (const [x, y, tx, ty] of [[-74, -88, -80, 20], [-64, -86, -56, 24], [-56, -76, -34, 18], [-70, -60, -68, 34]] as const) stroke(g, [x, y], [(x + tx) / 2 + 6, (y + ty) / 2], [tx, ty], 6);
  g.fillStyle = '#20403f';
  blob(g, [[-26, 20], [18, 14], [54, 34], [34, 66], [-4, 72], [-30, 52]]);
  g.fill();
  g.fillStyle = '#f2b83a';
  for (const [x, y] of [[2, 58], [18, 52], [34, 44]] as const) stroke(g, [x - 26, y - 22], [x - 8, y - 4], [x, y], 5);
  // Comb, face, beak.
  g.fillStyle = '#d2232a';
  blob(g, [[-104, -126], [-112, -152], [-96, -146], [-90, -168], [-78, -148], [-64, -160], [-60, -136], [-52, -118], [-74, -112]]);
  g.fill();
  dot(g, -80, -114, 24, '#e8702f');
  g.fillStyle = '#d2232a';
  stroke(g, [-94, -104], [-106, -82], [-92, -70], 11);
  g.fillStyle = '#f2b83a';
  g.beginPath();
  g.moveTo(-101, -124);
  g.lineTo(-126, -110);
  g.lineTo(-100, -103);
  g.fill();
  dot(g, -86, -119, 6.4, '#fffbf0');
  dot(g, -87, -119, 3.8, '#17201f');
  g.restore();
}

// --- Indigo cloth, painted with wax ---
function batikBack(g: Pen, h: number) {
  fill(g, h, '#1c3d86');
  const random = dice(4711);
  g.lineCap = g.lineJoin = 'round';
  const flower = (x: number, y: number, r: number, turn: number) => {
    g.save();
    g.translate(x, y);
    g.rotate(turn);
    for (let i = 0; i < 5; i++) {
      g.save();
      g.rotate((i * 2 * Math.PI) / 5);
      blob(g, [[0, 0], [-r * 0.3, -r * 0.35], [-r * 0.52, -r * 0.8], [-r * 0.2, -r * 1.04], [0, -r * 0.92], [r * 0.24, -r * 1.06], [r * 0.52, -r * 0.8], [r * 0.3, -r * 0.35]]);
      g.fillStyle = i % 2 ? '#5f8fdc' : '#7aa6e8';
      g.fill();
      g.strokeStyle = '#f4f8ff';
      g.lineWidth = r * 0.055;
      g.stroke();
      g.lineWidth = r * 0.03;
      for (const lean of [-0.2, 0, 0.2]) {
        g.beginPath();
        g.moveTo(0, -r * 0.3);
        g.quadraticCurveTo(lean * r * 0.6, -r * 0.55, lean * r * 1.3, -r * 0.82);
        g.stroke();
      }
      g.restore();
    }
    dot(g, 0, 0, r * 0.16, '#f4f8ff');
    g.strokeStyle = '#f4f8ff';
    g.lineWidth = r * 0.06;
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(r * 0.2, -r * 0.4, r * 0.5, -r * 0.5);
    g.stroke();
    for (let i = 0; i < 5; i++) dot(g, r * (0.42 + (i % 3) * 0.07), -r * (0.42 + ((i * 2) % 5) * 0.05), r * 0.045, '#f4f8ff');
    g.restore();
  };
  const leaf = (x: number, y: number, r: number, turn: number) => {
    g.save();
    g.translate(x, y);
    g.rotate(turn);
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(r * 0.44, -r * 0.5, 0, -r);
    g.quadraticCurveTo(-r * 0.44, -r * 0.5, 0, 0);
    g.fillStyle = '#2f5cb0';
    g.fill();
    g.strokeStyle = '#dbe8ff';
    g.lineWidth = 4;
    g.stroke();
    g.lineWidth = 2.6;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, -r * 0.86);
    for (let i = 1; i < 5; i++) {
      g.moveTo(0, -r * 0.18 * i);
      g.lineTo(r * 0.15, -r * (0.18 * i + 0.12));
      g.moveTo(0, -r * 0.18 * i);
      g.lineTo(-r * 0.15, -r * (0.18 * i + 0.12));
    }
    g.stroke();
    g.restore();
  };
  // Rows of dots, as the pen with the small spout leaves them.
  for (let y = 14; y < h; y += 27) for (let x = (Math.round(y / 27) % 2) * 14 + 8; x < W; x += 28) dot(g, x, y, 2.6, 'rgb(190 212 255 / 0.55)');
  for (const [x, y, r, turn] of [[150, h * 0.36, 130, 2.5], [150, h * 0.36, 134, 1.35], [262, h * 0.68, 128, -0.5], [262, h * 0.68, 134, -1.9], [262, h * 0.68, 122, 2.2], [150, h * 0.36, 128, -1.2], [340, h * 0.16, 96, 3.6], [60, h * 0.86, 96, 0.5]] as const) leaf(x, y, r * 1.12, turn);
  flower(150, h * 0.36, 104, 0.2);
  flower(262, h * 0.7, 98, 0.9);
  flower(376, h * 0.1, 74, 0.5);
  flower(26, h * 0.94, 78, -0.2);
  flower(396, h * 0.44, 44, 0.1);
  flower(6, h * 0.62, 46, 0.7);
  // Where the wax broke, the dye has run in.
  g.strokeStyle = 'rgb(214 228 255 / 0.3)';
  g.lineWidth = 1.5;
  for (let i = 0; i < 26; i++) {
    let [x, y, a] = [random() * W, random() * h, random() * 6.3];
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 7; k++) {
      a += (random() - 0.5) * 1.3;
      g.lineTo((x += Math.cos(a) * 17), (y += Math.sin(a) * 17));
    }
    g.stroke();
  }
}

// --- Iced gems: small biscuits with a peak of sugar on them ---
const SUGAR = [['#f486a9', '#fbb8cb', '#c94f78'], ['#ffd45e', '#ffe9a3', '#dba21d'], ['#fff8ee', '#ffffff', '#d9c9b4'], ['#8fd3a0', '#c0ecc9', '#4f9c67'], ['#b59be2', '#d8c8f5', '#7f63b5']] as const;
function gemsBack(g: Pen, h: number, tile: boolean) {
  fill(g, h, '#3f9c94');
  const s = tile ? 116 : 104;
  const random = dice(2027);
  let n = 0;
  for (let row = -1; row * s * 0.87 < h + s; row++)
    for (let x = row % 2 ? 0 : -s / 2; x < W + s; x += s) {
      const [cx, cy] = [x, row * s * 0.87 + (tile ? 34 : 46)];
      const [icing, light, dark] = SUGAR[(n = (n + 1 + Math.floor(random() * 4)) % SUGAR.length)]!;
      dot(g, cx + 5, cy + 8, s * 0.43, 'rgb(6 48 46 / 0.4)');
      // The biscuit, with a wavy edge.
      g.beginPath();
      for (let i = 0; i <= 44; i++) {
        const a = (i * 2 * Math.PI) / 44;
        const r = s * (0.425 + 0.014 * Math.cos(a * 16));
        g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      }
      g.fillStyle = '#d99b4e';
      g.fill();
      dot(g, cx - 1, cy - 2, s * 0.375, '#e8b46b');
      // The sugar goes round as it is piped, up to a tip.
      const turn = random() * 6;
      for (const [size, colour, twist] of [[0.34, dark, 0], [0.325, icing, 0], [0.23, light, 0.36], [0.2, icing, 0.36], [0.11, light, 0.72], [0.08, icing, 0.72]] as const) {
        g.beginPath();
        for (let i = 0; i <= 64; i++) {
          const a = (i * 2 * Math.PI) / 64;
          const r = s * size * (0.84 + 0.16 * Math.cos(a * 8));
          const b = a + turn + twist;
          g.lineTo(cx + Math.cos(b) * r, cy + Math.sin(b) * r);
        }
        g.fillStyle = colour;
        g.fill();
      }
      dot(g, cx - s * 0.1, cy - s * 0.12, s * 0.036, 'rgb(255 255 255 / 0.85)');
    }
}

// --- Nine layers of rice cake, steamed one after the other ---
const LAYERS = ['#c8213f', '#ee5a83', '#f7a8bd', '#f07f35', '#f8c545', '#9bc64f', '#2f9f86', '#4d86d4', '#8a62c0'] as const;
function kuihBack(g: Pen, h: number) {
  const tall = h / LAYERS.length;
  const edge = (i: number, x: number) => i * tall + Math.sin(x * 0.016 + i * 1.9) * 5 + Math.sin(x * 0.035 + i) * 2;
  LAYERS.forEach((colour, i) => {
    g.beginPath();
    g.moveTo(0, h);
    for (let x = 0; x <= W; x += 10) g.lineTo(x, i === 0 ? 0 : edge(i, x));
    g.lineTo(W, h);
    g.fillStyle = colour;
    g.fill();
    // Rice cake lets a little light in: bright where a layer begins, deeper below.
    const deep = g.createLinearGradient(0, i * tall, 0, (i + 1) * tall);
    deep.addColorStop(0, 'rgb(255 255 255 / 0.34)');
    deep.addColorStop(0.24, 'rgb(255 255 255 / 0.06)');
    deep.addColorStop(1, 'rgb(60 0 40 / 0.2)');
    g.fillStyle = deep;
    g.fillRect(0, i * tall - 8, W, tall + 16);
  });
  // Oiled, so that it does not stick to the knife.
  const shine = g.createLinearGradient(0, 0, W, h * 0.6);
  shine.addColorStop(0.2, 'rgb(255 255 255 / 0)');
  shine.addColorStop(0.34, 'rgb(255 255 255 / 0.24)');
  shine.addColorStop(0.42, 'rgb(255 255 255 / 0.05)');
  shine.addColorStop(0.47, 'rgb(255 255 255 / 0.17)');
  shine.addColorStop(0.52, 'rgb(255 255 255 / 0)');
  g.fillStyle = shine;
  g.fillRect(0, 0, W, h);
}

export const BACKS: Record<string, Back> = {
  nyonya: { paint: nyonyaBack, side: ['#0f6e68'] },
  mat: { paint: matBack, side: ['#b98544', '#c8965a', '#b17c3c', '#c08c4c', '#b98544'] },
  goat: { paint: goatBack, side: [CUT] },
  rooster: { paint: roosterBack, side: ['#2f8f86'] },
  batik: { paint: batikBack, side: ['#1c3d86'] },
  gems: { paint: gemsBack, side: ['#3f9c94', '#3f9c94', '#f486a9'] },
  kuih: { paint: kuihBack, side: LAYERS },
};
/** In the order in which they stand on the sheets of `cards.ts` and `tiles.ts`. */
export const BACK_IDS = Object.keys(BACKS);
/** The number of a back there. Whatever nobody knows is the plain one. */
export const backNo = (id: string | undefined): number => Math.max(0, BACK_IDS.indexOf(id ?? ''));

/** On a card: with a white edge round it. */
export function paintBack(g: Pen, id: string) {
  const [w, h] = CARD_PX;
  g.fillStyle = IVORY;
  g.fillRect(0, 0, w, h);
  g.save();
  g.beginPath();
  g.roundRect(24, 24, w - 48, h - 48, 18);
  g.clip();
  // What is drawn is not cut off by the edge, but a little smaller. The old tiles always went to the very end.
  if (id !== 'nyonya') {
    g.translate(24, 24);
    g.scale((w - 48) / w, (w - 48) / w);
  }
  BACKS[id]!.paint(g, id === 'nyonya' ? h : ((h - 48) * w) / (w - 48), false);
  g.restore();
}
export const cardBack = (id: string): HTMLCanvasElement => onCard((g) => paintBack(g, id));

/** All backs of tiles beside each other, and under each what is seen of it from the side. */
export const TILE_SHEET = { w: 300, h: 404, side: 20 };
export function tileBacks(): HTMLCanvasElement {
  const { w, h, side } = TILE_SHEET;
  return canvas(w * BACK_IDS.length, h + side, (g) => {
    BACK_IDS.forEach((id, i) => {
      const { paint, side: colours } = BACKS[id]!;
      g.save();
      g.translate(i * w, 0);
      g.beginPath();
      g.rect(0, 0, w, h + side);
      g.clip();
      colours.forEach((colour, k) => {
        g.fillStyle = colour;
        g.fillRect((k * w) / colours.length, h, w / colours.length + 1, side);
      });
      g.beginPath();
      g.rect(0, 0, w, h);
      g.clip();
      g.scale(w / W, w / W);
      paint(g, (h * W) / w, true);
      g.restore();
    });
  });
}
