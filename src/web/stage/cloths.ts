/** What lies on the table. Cards, tiles and yellow numbers have to be easy to see on all of them, so none is as bright as the real thing. */
import { dice } from './backs.ts';
import { canvas, dot, nyonya, soften, type Pen } from './paint.ts';

interface Cloth {
  /** For a table of this many centimetres. */
  paint(width: number, depth: number): HTMLCanvasElement;
  /** The edge of the table. */
  rim: number;
  rough: number;
  /** The lamp over the table makes everything brighter. This much of it is let through, so that cards and tiles stand out. */
  tone: number;
}

const speckle = (g: Pen, w: number, h: number, n: number, colour: string, alpha: number) => {
  g.fillStyle = colour;
  for (let i = 0; i < n; i++) {
    g.globalAlpha = Math.random() * alpha;
    g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
  g.globalAlpha = 1;
};
/** Pixels for a centimetre: as sharp as it needs to be, and no picture larger than phones like. */
const pxFor = (width: number, depth: number): number => Math.min(24, 1800 / Math.max(width, depth));
const sheet = (width: number, depth: number, draw: (g: Pen, w: number, h: number, cm: number) => void): HTMLCanvasElement => {
  const cm = pxFor(width, depth);
  return canvas(Math.round(width * cm), Math.round(depth * cm), (g, w, h) => draw(g, w, h, cm));
};

/** Teal cloth, with a border of floor tiles and a rosette worked into it. */
function felt(width: number, depth: number): HTMLCanvasElement {
  // Whole tiles, all the way round.
  const across = Math.round(width / 4.6);
  const cell = Math.min(105, Math.floor(1800 / Math.max(across, depth / (width / across))));
  const down = Math.round(depth / (width / across));
  return canvas(across * cell, down * cell, (g, w, h) => {
    nyonya(g, 0, 0, w, h, cell);
    g.fillStyle = '#083e3c';
    g.fillRect(cell, cell, w - cell * 2, h - cell * 2);
    const cloth = g.createRadialGradient(w / 2, h * 0.52, cell * 0.7, w / 2, h * 0.52, Math.max(w, h) * 0.5);
    cloth.addColorStop(0, '#14605c');
    cloth.addColorStop(1, '#083f3d');
    g.fillStyle = cloth;
    const edge = cell * 1.12;
    g.fillRect(edge, edge, w - edge * 2, h - edge * 2);
    // Tone on tone: seen when the lamp falls on it, and never in the way of what lies there.
    g.save();
    g.translate(w / 2, h * 0.52);
    g.globalAlpha = 0.09;
    for (const [petals, near, far, wide, colour] of [[16, 0.27, 0.4, 0.055, '#ffd9a0'], [12, 0.13, 0.25, 0.052, '#e8527a'], [8, 0.03, 0.12, 0.034, '#ffd9a0']] as const)
      for (let i = 0; i < petals; i++) {
        g.save();
        g.rotate((i * 2 * Math.PI) / petals);
        g.beginPath();
        g.moveTo(0, -near * w);
        g.quadraticCurveTo(wide * w * 1.5, -((near + far) / 2) * w, 0, -far * w);
        g.quadraticCurveTo(-wide * w * 1.5, -((near + far) / 2) * w, 0, -near * w);
        g.fillStyle = colour;
        g.fill();
        g.restore();
      }
    g.restore();
    speckle(g, w, h, 26000, '#ffffff', 0.05);
    speckle(g, w, h, 26000, '#000000', 0.08);
  });
}

// --- Old newspapers, spread out so that the table stays clean ---
/** Nothing here is about anybody. */
const NEWS = [
  ['开台日报', '农历正月初二　宜开台　忌讲输'],
  ['阿嬷连赢三圈', '全家不服　明天再来'],
  ['三缺一', '楼下大排档等人　带零食'],
  ['榴莲开季', '老树果肉厚籽小　卖完即止'],
  ['初八才开工', '老板说　慢慢来'],
  ['今日天气', '热　下午有雨　记得收衣'],
  ['饼干桶之谜', '打开一看　全是针线'],
  ['猜灯谜', '答案在第八版'],
] as const;
const SERIF = "'Songti SC', 'STSong', 'Noto Serif CJK SC', 'Noto Serif SC', serif";
function page(g: Pen, w: number, h: number, cm: number, random: () => number, first: number) {
  const paper = g.createLinearGradient(0, 0, w, h);
  paper.addColorStop(0, '#c2b591');
  paper.addColorStop(1, '#b2a47c');
  g.fillStyle = paper;
  g.fillRect(0, 0, w, h);
  const ink = '#2f2b22';
  const edge = cm * 1.1;
  g.textBaseline = 'top';
  g.textAlign = 'left';
  let y = edge;
  const head = (text: string, size: number) => {
    g.fillStyle = ink;
    g.font = `900 ${size}px ${SERIF}`;
    g.fillText(text, edge, y);
  };
  const lines = (x: number, top: number, wide: number, high: number) => {
    // Too small to be read from where one sits: rows of marks as large as the characters would be.
    g.fillStyle = 'rgb(47 43 34 / 0.62)';
    const row = cm * 0.52;
    for (let at = top; at + row < top + high; at += row) {
      const end = random() < 0.12 ? wide * (0.3 + random() * 0.5) : wide;
      for (let a = 0; a + row * 0.6 < end; a += row * 0.7) {
        const [mw, mh] = [row * (0.38 + random() * 0.16), row * (0.4 + random() * 0.14)];
        g.fillRect(x + a, at, mw, mh * 0.34);
        g.fillRect(x + a + mw * random() * 0.5, at, mw * 0.3, mh);
      }
    }
  };
  const picture = (x: number, top: number, wide: number, high: number) => {
    g.fillStyle = '#8d8064';
    g.fillRect(x, top, wide, high);
    // Printed in dots: hills, a sun, and roofs before them.
    g.fillStyle = 'rgb(47 43 34 / 0.75)';
    const s = cm * 0.22;
    for (let py = s; py < high; py += s)
      for (let px = s; px < wide; px += s) {
        const [u, v] = [px / wide, py / high];
        const hill = 0.62 - 0.22 * Math.sin(u * 5.2 + first) - 0.08 * Math.sin(u * 13);
        const sun = Math.hypot((u - 0.72) * (wide / high), v - 0.24) < 0.13;
        const dark = v > hill + 0.16 ? 0.62 : v > hill ? 0.42 : sun ? 0 : 0.14 + v * 0.14;
        if (dark) g.fillRect(x + px, top + py, s * dark * 1.4, s * dark * 1.4);
      }
  };
  for (let n = first; y < h - edge * 2; n++) {
    const [title, more] = NEWS[n % NEWS.length]!;
    const size = cm * (n === first ? 3 : 1.9);
    head(title, Math.min(size, ((w - edge * 2) / title.length) * 0.98));
    y += size * 1.12;
    g.font = `700 ${cm * 0.86}px ${SERIF}`;
    g.fillStyle = 'rgb(47 43 34 / 0.85)';
    g.fillText(more, edge, y);
    y += cm * 1.4;
    g.fillRect(edge, y - cm * 0.24, w - edge * 2, Math.max(1, cm * 0.07));
    const high = Math.min(h - edge - y, cm * (5 + random() * 4));
    const columns = 3;
    const wide = (w - edge * 2 - (columns - 1) * cm * 0.6) / columns;
    const shown = n % 2 === 0 ? Math.floor(random() * 2) : -1;
    for (let c = 0; c < columns; c++) {
      const x = edge + c * (wide + cm * 0.6);
      if (shown >= 0 && c === shown) picture(x, y, wide * 2 + cm * 0.6, high - cm * 0.4);
      else if (shown < 0 || c !== shown + 1) lines(x, y, wide, high);
    }
    y += high + cm * 0.8;
  }
}
function news(width: number, depth: number): HTMLCanvasElement {
  return sheet(width, depth, (g, w, h, cm) => {
    g.fillStyle = '#8c7d5c';
    g.fillRect(0, 0, w, h);
    const random = dice(88);
    const [pw, ph] = [27 * cm, 38 * cm];
    const one = Array.from({ length: 4 }, (_, i) => canvas(Math.round(pw), Math.round(ph), (g, w, h) => page(g, w, h, cm, random, i * 2)));
    let n = 0;
    const places: [number, number, number][] = [];
    for (let y = 0; y < depth + 20; y += 27) for (let x = -4; x < width + 16; x += 21) places.push([x + random() * 5, y - 6 + random() * 6, (random() - 0.5) * 0.36 + (random() < 0.24 ? Math.PI / 2 : 0)]);
    for (const [x, y, turn] of places.sort(() => random() - 0.5)) {
      g.save();
      g.translate(x * cm, y * cm);
      g.rotate(turn);
      g.shadowColor = 'rgb(30 18 0 / 0.55)';
      g.shadowBlur = cm * 0.7;
      g.shadowOffsetY = cm * 0.16;
      const print = one[n++ % one.length]!;
      g.drawImage(print, -pw / 2, -ph / 2);
      g.shadowColor = 'transparent';
      // It was folded for the letter box.
      const fold = g.createLinearGradient(0, -cm * 0.8, 0, cm * 0.8);
      fold.addColorStop(0, 'rgb(60 44 16 / 0)');
      fold.addColorStop(0.48, 'rgb(60 44 16 / 0.34)');
      fold.addColorStop(0.54, 'rgb(255 246 214 / 0.3)');
      fold.addColorStop(1, 'rgb(255 246 214 / 0)');
      g.fillStyle = fold;
      g.fillRect(-pw / 2, -cm * 0.8, pw, cm * 1.6);
      g.restore();
    }
    // Quiet in the middle, where the cards lie.
    const calm = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.62);
    calm.addColorStop(0, 'rgb(158 142 106 / 0.4)');
    calm.addColorStop(0.7, 'rgb(128 108 70 / 0.24)');
    calm.addColorStop(1, 'rgb(74 54 24 / 0.46)');
    g.fillStyle = calm;
    g.fillRect(0, 0, w, h);
  });
}

// --- The red plastic sheet of every reunion dinner ---
const RED = '#bd2b3f';
function plastic(width: number, depth: number): HTMLCanvasElement {
  return sheet(width, depth, (g, w, h, cm) => {
    g.fillStyle = RED;
    g.fillRect(0, 0, w, h);
    const s = 7.2 * cm;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let row = 0; row * s * 0.5 < h + s; row++)
      for (let x = row % 2 ? s / 2 : 0; x < w + s; x += s) {
        const y = row * s * 0.5;
        g.save();
        g.translate(x, y);
        if (row % 4 < 2 === (Math.round(x / s) % 2 === 0)) {
          g.globalAlpha = 0.2;
          for (let i = 0; i < 5; i++) {
            const a = (i * 2 * Math.PI) / 5 - Math.PI / 2;
            dot(g, Math.cos(a) * cm * 0.72, Math.sin(a) * cm * 0.72, cm * 0.5, '#ffc3c9');
          }
          dot(g, 0, 0, cm * 0.3, RED);
        } else {
          g.globalAlpha = 0.22;
          g.fillStyle = g.strokeStyle = '#ffc3c9';
          g.font = `900 ${cm * 1.9}px 'PingFang SC', 'Noto Sans CJK SC', sans-serif`;
          g.fillText('福', 0, cm * 0.08);
          g.lineWidth = cm * 0.16;
          g.rotate(Math.PI / 4);
          g.strokeRect(-cm * 1.36, -cm * 1.36, cm * 2.72, cm * 2.72);
        }
        g.restore();
      }
    wrinkles(g, w, h, cm);
    // A hem in gold.
    g.strokeStyle = 'rgb(255 205 110 / 0.75)';
    g.lineWidth = cm * 0.34;
    g.strokeRect(cm * 1.6, cm * 1.6, w - cm * 3.2, h - cm * 3.2);
    g.lineWidth = cm * 0.12;
    g.strokeRect(cm * 2.2, cm * 2.2, w - cm * 4.4, h - cm * 4.4);
    creases(width, depth, (x, y, along, down) => {
      const fold = down ? g.createLinearGradient(x * cm - cm, 0, x * cm + cm, 0) : g.createLinearGradient(0, y * cm - cm, 0, y * cm + cm);
      fold.addColorStop(0, 'rgb(0 0 0 / 0)');
      fold.addColorStop(0.45, 'rgb(80 0 16 / 0.3)');
      fold.addColorStop(0.56, 'rgb(255 214 220 / 0.3)');
      fold.addColorStop(1, 'rgb(255 255 255 / 0)');
      g.fillStyle = fold;
      if (down) g.fillRect(x * cm - cm, 0, cm * 2, along * cm);
      else g.fillRect(0, y * cm - cm, along * cm, cm * 2);
    });
  });
}
/** The folds it had in the packet. */
function creases(width: number, depth: number, draw: (x: number, y: number, along: number, down: boolean) => void) {
  for (let x = width / 2 - Math.floor(width / 24) * 12; x < width; x += 12) if (x > 3 && x < width - 3) draw(x, 0, depth, true);
  for (let y = depth / 2 - Math.floor(depth / 30) * 15; y < depth; y += 15) if (y > 3 && y < depth - 3) draw(0, y, width, false);
}
/** Thin as it is, it never lies quite flat: light and dark beside each other, wherever it is up. */
function wrinkles(g: Pen, w: number, h: number, cm: number) {
  const random = dice(3000);
  const made = canvas(w >> 1, h >> 1, (c, cw, ch) => {
    c.lineCap = 'round';
    for (let i = 0; i < (cw * ch) / 5200; i++) {
      const [x, y, a, far] = [random() * cw, random() * ch, random() * Math.PI, (1.4 + random() * 4) * cm];
      const [mx, my] = [x + Math.cos(a + 0.3) * far * 0.5, y + Math.sin(a + 0.3) * far * 0.5];
      const [tx, ty] = [x + Math.cos(a) * far, y + Math.sin(a) * far];
      c.lineWidth = (0.05 + random() * 0.14) * cm;
      for (const [by, colour] of [[0.1 * cm, 'rgb(70 0 14 / 0.3)'], [-0.02 * cm, 'rgb(255 196 204 / 0.32)']] as const) {
        c.strokeStyle = colour;
        c.beginPath();
        c.moveTo(x + by, y + by);
        c.quadraticCurveTo(mx + by, my + by, tx + by, ty + by);
        c.stroke();
      }
    }
  });
  g.imageSmoothingQuality = 'high';
  g.drawImage(soften(made, 0.8), 0, 0, w, h);
}

// --- Cement tiles, as they lie in the hall of an old shophouse ---
function tiles(width: number, depth: number): HTMLCanvasElement {
  // A border of one tile, and flowers of four tiles each inside it.
  const across = Math.max(6, Math.round(width / 5.8 / 2) * 2);
  const cell = Math.floor(Math.min(180, 1800 / Math.max(across, (depth * across) / width)));
  const down = Math.round((depth * across) / width / 2) * 2;
  const random = dice(1920);
  const [GREEN, ROSE, SAND, GOLD, SAGE] = ['#2b5a54', '#86343d', '#c3ab78', '#c08a34', '#6f8f80'];
  /** A quarter of the pattern, with the middle of the flower in its first corner. */
  const quarter = canvas(cell, cell, (g, s) => {
    g.fillStyle = SAGE;
    g.fillRect(0, 0, s, s);
    const ring = (r: number, colour: string) => {
      g.beginPath();
      g.moveTo(0, 0);
      g.arc(0, 0, r * s, 0, Math.PI / 2);
      g.closePath();
      g.fillStyle = colour;
      g.fill();
    };
    ring(0.95, ROSE);
    ring(0.88, SAND);
    ring(0.82, ROSE);
    // Petals out of the corner. Those along the edges have their other half on the next tile.
    for (const a of [Math.PI / 4, 0, Math.PI / 2]) {
      g.save();
      g.rotate(a);
      for (const [far, wide, colour] of [[0.77, 0.27, SAND], [0.68, 0.18, GREEN], [0.44, 0.1, GOLD]] as const) {
        g.beginPath();
        g.moveTo(s * 0.1, 0);
        g.quadraticCurveTo(s * far * 0.55, -s * wide, s * far, 0);
        g.quadraticCurveTo(s * far * 0.55, s * wide, s * 0.1, 0);
        g.fillStyle = colour;
        g.fill();
      }
      g.restore();
    }
    ring(0.2, GREEN);
    ring(0.13, GOLD);
    // Between the circles: a star, once four corners meet.
    g.translate(s, s);
    for (const [far, near, colour] of [[0.42, 0.17, GREEN], [0.31, 0.12, SAND], [0.16, 0.07, ROSE]] as const) {
      g.beginPath();
      for (let i = 0; i <= 8; i++) {
        const [r, a] = [i % 2 ? near : far, (i * Math.PI) / 4];
        g.lineTo(Math.cos(a) * r * s, Math.sin(a) * r * s);
      }
      g.fillStyle = colour;
      g.fill();
    }
  });
  const plain = canvas(cell, cell, (g, s) => {
    g.fillStyle = GREEN;
    g.fillRect(0, 0, s, s);
    g.fillStyle = SAND;
    for (const y of [0.12, 0.83]) g.fillRect(0, y * s, s, 0.05 * s);
    for (const [r, colour] of [[0.3, ROSE], [0.15, SAND], [0.08, GREEN]] as const) {
      g.beginPath();
      g.moveTo(0.5 * s, (0.5 - r) * s);
      g.lineTo((0.5 + r) * s, 0.5 * s);
      g.lineTo(0.5 * s, (0.5 + r) * s);
      g.lineTo((0.5 - r) * s, 0.5 * s);
      g.fillStyle = colour;
      g.fill();
    }
    g.fillStyle = ROSE;
    for (const x of [0, 1]) {
      g.beginPath();
      g.moveTo(x * s, 0.3 * s);
      g.lineTo((x ? 0.86 : 0.14) * s, 0.5 * s);
      g.lineTo(x * s, 0.7 * s);
      g.fill();
    }
  });
  /** How each of four tiles is turned, so that their first corners meet: by row, then by column. */
  const TURNS = [[2, 3], [1, 0]] as const;
  return canvas(across * cell, down * cell, (g, w, h) => {
    for (let y = 0; y < down; y++)
      for (let x = 0; x < across; x++) {
        const side = x === 0 || x === across - 1;
        const end = y === 0 || y === down - 1;
        g.save();
        g.translate((x + 0.5) * cell, (y + 0.5) * cell);
        if (side || end) {
          g.rotate(side && !end ? Math.PI / 2 : 0);
          g.drawImage(plain, -cell / 2, -cell / 2);
        } else {
          g.rotate((TURNS[(y - 1) % 2]![(x - 1) % 2]! * Math.PI) / 2);
          g.drawImage(quarter, -cell / 2, -cell / 2);
        }
        // Each came out of the press a little differently, and a hundred years of feet went over them.
        g.fillStyle = `rgb(${random() < 0.5 ? '20 14 8' : '255 240 210'} / ${(random() * 0.12).toFixed(3)})`;
        g.fillRect(-cell / 2, -cell / 2, cell, cell);
        g.strokeStyle = 'rgb(24 22 18 / 0.75)';
        g.lineWidth = Math.max(2, cell * 0.016);
        g.strokeRect(-cell / 2, -cell / 2, cell, cell);
        g.restore();
      }
    const worn = canvas(w >> 2, h >> 2, (c, cw, ch) => {
      for (let i = 0; i < 46; i++) dot(c, random() * cw, random() * ch, 14 + random() * 60, `rgb(${i % 2 ? '14 10 6' : '255 244 220'} / 0.08)`);
    });
    g.imageSmoothingQuality = 'high';
    g.drawImage(soften(worn, 10), 0, 0, w, h);
    speckle(g, w, h, 16000, '#000000', 0.16);
  });
}

// --- The marble tables of a kopitiam ---
/**
 * Smooth chance over a plane, from 0 to 1: the same everywhere for the same seed. The stone asks for it twenty times for
 * every one of its pixels, so it is written out plainly, with nothing made along the way: on a phone the difference is
 * whether the page stands still while a marble table is laid.
 */
const GRID = 64;
const WRAP = GRID - 1;
function grid(seed: number): Float32Array {
  const random = dice(seed);
  return Float32Array.from({ length: GRID * GRID }, () => random());
}
function chance(at: Float32Array, x: number, y: number): number {
  const fx = Math.floor(x);
  const fy = Math.floor(y);
  const tx = x - fx;
  const ty = y - fy;
  const u = tx * tx * (3 - 2 * tx);
  const v = ty * ty * (3 - 2 * ty);
  const x0 = fx & WRAP;
  const x1 = (fx + 1) & WRAP;
  const y0 = (fy & WRAP) * GRID;
  const y1 = ((fy + 1) & WRAP) * GRID;
  return (at[y0 + x0]! * (1 - u) + at[y0 + x1]! * u) * (1 - v) + (at[y1 + x0]! * (1 - u) + at[y1 + x1]! * u) * v;
}
/** Large clouds, and smaller and smaller ones in them. */
const layers = (at: Float32Array, x: number, y: number): number => chance(at, x, y) * 0.52 + chance(at, x * 2.1 + 7, y * 2.1) * 0.27 + chance(at, x * 4.3, y * 4.3 + 11) * 0.14 + chance(at, x * 9, y * 9) * 0.07;
/** Where two currents met: a line that comes and goes. */
const vein = (at: Float32Array, x: number, y: number, sharp: number): number => (1 - Math.min(1, Math.abs(layers(at, x, y) - 0.5) * sharp)) ** 2;
let stone: Float32Array | null = null;
/**
 * The stone of a marble table, `small` pixels to the centimetre: red, green, blue and 255 for each pixel of the rows
 * `from` to `to`, for a picture `w` wide.
 */
export function marbleStone(w: number, h: number, small: number, from = 0, to = h): Uint8ClampedArray {
  const at = (stone ??= grid(1955));
  const data = new Uint8ClampedArray(w * (to - from) * 4);
  let i = 0;
  for (let py = from; py < to; py++) {
    const cy = py / small / 11;
    for (let px = 0; px < w; px++) {
      // Leaning, as it lay in the mountain.
      const cx = px / small / 11;
      const x = cx * 0.8 + cy * 0.6;
      const y = (cy * 0.8 - cx * 0.6) * 1.9;
      const bx = layers(at, x + 3, y + 1) - 0.5;
      const by = layers(at, x + 9, y + 5) - 0.5;
      const soft = layers(at, x + bx * 2.6, y + by * 2.6);
      // Where the stone has no strength for veins there is no need to look for them.
      const strong = Math.max(0, chance(at, x * 0.9 + 20, y * 0.9) - 0.3) * 1.5;
      const veins = strong > 0 ? vein(at, x * 0.9 + bx * 3.4 + 0, y * 0.9 + by * 3.4, 15) * strong + vein(at, x * 2.1 + bx * 3.4 + 30, y * 2.1 + by * 3.4, 13) * 0.42 * strong : 0;
      const dark = Math.min(1, veins + Math.max(0, soft - 0.5) * 1.1);
      const light = 172 + (soft - 0.5) * -66;
      data[i] = light - dark * 96;
      data[i + 1] = light + 1 - dark * 90;
      data[i + 2] = light - 3 - dark * 78;
      data[i + 3] = 255;
      i += 4;
    }
  }
  return data;
}
function marble(width: number, depth: number): HTMLCanvasElement {
  // The stone itself is soft, so a third of the pixels is enough.
  const small = pxFor(width, depth) / 3;
  const [w, h] = [Math.round(width * small), Math.round(depth * small)];
  const rough = canvas(w, h, (g) => {
    const made = g.createImageData(w, h);
    made.data.set(marbleStone(w, h, small));
    g.putImageData(made, 0, 0);
  });
  return sheet(width, depth, (g, w, h) => {
    g.imageSmoothingQuality = 'high';
    g.drawImage(rough, 0, 0, w, h);
    speckle(g, w, h, 30000, '#ffffff', 0.12);
    speckle(g, w, h, 30000, '#1c262c', 0.1);
  });
}

export const CLOTHS: Record<string, Cloth> = {
  felt: { paint: felt, rim: 0x6d3a20, rough: 0.92, tone: 1 },
  news: { paint: news, rim: 0x4a3823, rough: 0.95, tone: 0.42 },
  plastic: { paint: plastic, rim: 0x7c1526, rough: 0.34, tone: 0.44 },
  tiles: { paint: tiles, rim: 0x213c38, rough: 0.5, tone: 0.5 },
  marble: { paint: marble, rim: 0x3c2215, rough: 0.24, tone: 0.39 },
};
