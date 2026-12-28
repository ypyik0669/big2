// Everything printed or carved: playing cards, mahjong tiles, table tops. Drawn on canvases, so there are no picture files.
import * as THREE from 'three';

const TEAL = '#0e5a57', IVORY = '#fffbf0', INK = '#17201f', PINK = '#e8527a', YELLOW = '#f4c542', RED = '#c9252b', GREEN = '#12734f', BLUE = '#1c4a7a';
export const DISPLAY = "'Barlow Condensed', 'Avenir Next Condensed', sans-serif";
export const BRUSH = "'Yuji Boku', 'Songti TC', 'Songti SC', serif";

export const canvas = (w, h, draw) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  return c;
};
/** A blur that also works in Safari, which has no canvas filters: draw it small, then large again. */
export const soften = (c, r) => {
  let from = c;
  for (const k of [1, 0.6]) {
    const small = canvas(Math.max(2, Math.round(c.width / (r * k + 1))), Math.max(2, Math.round(c.height / (r * k + 1))), (g, w, h) => {
      g.imageSmoothingQuality = 'high';
      g.drawImage(from, 0, 0, w, h);
    });
    from = canvas(c.width, c.height, (g, w, h) => {
      g.imageSmoothingQuality = 'high';
      g.drawImage(small, 0, 0, w, h);
    });
  }
  return from;
};
export const texture = (c, { srgb = true, repeat } = {}) => {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
  }
  return t;
};
const dot = (g, x, y, r, fill) => {
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fillStyle = fill;
  g.fill();
};

/** The Nyonya floor tile of the game: pink rosettes between teal circles. */
export function nyonya(g, x0, y0, w, h, size, { ground = TEAL, paper = IVORY } = {}) {
  g.save();
  g.beginPath();
  g.rect(x0, y0, w, h);
  g.clip();
  g.fillStyle = paper;
  g.fillRect(x0, y0, w, h);
  for (let y = y0; y <= y0 + h + size; y += size)
    for (let x = x0; x <= x0 + w + size; x += size) {
      dot(g, x, y, size * 0.36, ground);
      const [cx, cy] = [x + size / 2, y + size / 2];
      dot(g, cx, cy, size * 0.2, PINK);
      dot(g, cx, cy, size * 0.115, paper);
      dot(g, cx, cy, size * 0.075, YELLOW);
    }
  g.restore();
}

// --- Playing cards ---
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS = [
  'M12 2.4l7.2 9.6-7.2 9.6-7.2-9.6z',
  'M12 3a4.3 4.3 0 0 1 3.6 6.7 4.3 4.3 0 1 1-2.9 7.3c.3 1.9 1.1 3.4 2.5 4.6H8.8c1.4-1.2 2.2-2.7 2.5-4.6A4.3 4.3 0 1 1 8.4 9.7 4.3 4.3 0 0 1 12 3z',
  'M12 21.2C6.2 16.3 3 13.1 3 9.2c0-2.9 2.2-5 4.9-5 1.6 0 3.1.8 4.1 2.1 1-1.3 2.5-2.1 4.1-2.1 2.7 0 4.9 2.1 4.9 5 0 3.9-3.2 7.1-9 12z',
  'M12 2.2C9.2 6 3.2 9.6 3.2 14.3c0 2.5 2 4.4 4.4 4.4 1.4 0 2.6-.6 3.4-1.6-.2 2-1 3.6-2.4 4.7h6.8c-1.4-1.1-2.2-2.7-2.4-4.7.8 1 2 1.6 3.4 1.6 2.4 0 4.4-1.9 4.4-4.4C20.8 9.6 14.8 6 12 2.2z',
].map((d) => new Path2D(d));
const suit = (g, s, x, y, size) => {
  g.save();
  g.translate(x - size / 2, y - size / 2);
  g.scale(size / 24, size / 24);
  g.fill(SUITS[s]);
  g.restore();
};
/** rank 0 = ace … 12 = king; suit 0 ♦ 1 ♣ 2 ♥ 3 ♠. */
export const cardFace = (rank, s) =>
  canvas(400, 560, (g, w, h) => {
    g.fillStyle = IVORY;
    g.fillRect(0, 0, w, h);
    g.fillStyle = s % 2 ? INK : RED;
    g.textAlign = 'center';
    const corner = () => {
      g.font = `700 150px ${DISPLAY}`;
      g.fillText(RANKS[rank], rank === 9 ? 84 : 74, 142);
      suit(g, s, 74, 205, 84);
    };
    corner();
    g.save();
    g.translate(w, h);
    g.rotate(Math.PI);
    corner();
    g.restore();
    suit(g, s, w / 2 + 34, h / 2 + 8, 190);
  });
export const cardBack = () =>
  canvas(400, 560, (g, w, h) => {
    g.fillStyle = IVORY;
    g.fillRect(0, 0, w, h);
    g.save();
    g.beginPath();
    g.roundRect(24, 24, w - 48, h - 48, 18);
    g.clip();
    g.fillStyle = '#17706c';
    g.fillRect(0, 0, w, h);
    const s = 176;
    for (let y = 16; y < h + s; y += s)
      for (let x = 24; x < w + s; x += s) {
        dot(g, x, y, s * 0.34, PINK);
        dot(g, x, y, s * 0.2, '#f07f9f');
        dot(g, x + s / 2, y + s / 2, s * 0.13, YELLOW);
      }
    g.restore();
  });

// --- Mahjong tiles ---
export const TILE_PX = [256, 344];
/** Leaves these parts uncarved. */
const spare = (g, draw) => {
  g.globalCompositeOperation = 'destination-out';
  draw();
  g.globalCompositeOperation = 'source-over';
};
function ring(g, x, y, r, colour) {
  // Few and narrow gaps, so that a tile across the table still has its colour.
  dot(g, x, y, r, colour);
  spare(g, () => dot(g, x, y, r * 0.83, INK));
  dot(g, x, y, r * 0.73, colour);
  spare(g, () => {
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      dot(g, x + Math.cos(a) * r * 0.44, y + Math.sin(a) * r * 0.44, r * 0.085, INK);
    }
    dot(g, x, y, r * 0.15, INK);
  });
}
function bamboo(g, x, y, colour, h = 92, w = 25) {
  g.fillStyle = colour;
  for (const k of [-1, 1]) {
    g.beginPath();
    g.roundRect(x - w / 2, y + (k * h) / 4 - h / 4 + 2, w, h / 2 - 4, w * 0.45);
    g.fill();
  }
  g.fillRect(x - w * 0.66, y - 5, w * 1.32, 10);
  spare(g, () => {
    for (const k of [-1, 1]) {
      g.beginPath();
      g.roundRect(x - 2.5, y + (k * h) / 4 - h / 8, 5, h / 4, 2.5);
      g.fill();
    }
  });
}
const at = (cols, rows) => rows.flatMap(([y, xs, colour]) => xs.map((x) => [cols[x], y, colour]));
const DOTS = {
  2: at([128], [[92, [0], GREEN], [252, [0], BLUE]]),
  3: [[62, 74, BLUE], [128, 172, RED], [194, 270, GREEN]],
  4: at([74, 182], [[92, [0], BLUE], [92, [1], GREEN], [252, [0], GREEN], [252, [1], BLUE]]),
  5: [...at([66, 190], [[76, [0], BLUE], [76, [1], GREEN], [268, [0], GREEN], [268, [1], BLUE]]), [128, 172, RED]],
  6: at([78, 178], [[74, [0, 1], GREEN], [184, [0, 1], RED], [276, [0, 1], RED]]),
  7: [[58, 58, GREEN], [128, 92, GREEN], [198, 126, GREEN], ...at([82, 174], [[206, [0, 1], RED], [288, [0, 1], RED]])],
  8: at([82, 174], [58, 134, 210, 286].map((y) => [y, [0, 1], BLUE])),
  9: at([56, 128, 200], [[70, [0, 1, 2], BLUE], [172, [0, 1, 2], RED], [274, [0, 1, 2], GREEN]]),
};
const STICKS = {
  2: [[128, 96, GREEN], [128, 248, BLUE]],
  3: [[128, 96, BLUE], [74, 248, GREEN], [182, 248, GREEN]],
  4: [[74, 96, GREEN], [182, 96, BLUE], [74, 248, BLUE], [182, 248, GREEN]],
  5: [[56, 96, GREEN], [200, 96, BLUE], [128, 172, RED], [56, 248, BLUE], [200, 248, GREEN]],
  6: at([56, 128, 200], [[96, [0, 1, 2], GREEN], [248, [0, 1, 2], BLUE]]),
  7: [[128, 62, RED, 78], ...at([56, 128, 200], [[170, [0, 1, 2], GREEN], [272, [0, 1, 2], BLUE]])],
  8: at([46, 100, 156, 210], [[96, [0, 1, 2, 3], GREEN], [248, [0, 1, 2, 3], BLUE]]),
  9: at([56, 128, 200], [[66, [0, 1, 2], RED], [172, [0, 1, 2], BLUE], [278, [0, 1, 2], GREEN]]),
};
const NUMERALS = '一二三四五六七八九';
const word = (g, text, y, size, colour) => {
  g.fillStyle = colour;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `${size}px ${BRUSH}`;
  // Brush strokes are thinner than a carver's chisel: thicken them a little.
  g.lineWidth = size * 0.035;
  g.strokeStyle = colour;
  g.lineJoin = 'round';
  g.fillText(text, 128, y);
  g.strokeText(text, 128, y);
};
/** Only the paint, on nothing: what is painted is also what is carved. */
export function tilePaint(kind) {
  return canvas(...TILE_PX, (g) => {
    const n = Number(kind[1]);
    if (kind[0] === 'p' && n === 1) {
      // One of dots is the rosette of a Nyonya floor tile.
      dot(g, 128, 172, 104, GREEN);
      spare(g, () => dot(g, 128, 172, 90, INK));
      for (let i = 0; i < 8; i++) {
        g.save();
        g.translate(128, 172);
        g.rotate((i * Math.PI) / 4);
        g.fillStyle = i % 2 ? RED : PINK;
        g.beginPath();
        g.ellipse(0, -52, 19, 32, 0, 0, 7);
        g.fill();
        g.restore();
      }
      dot(g, 128, 172, 30, GREEN);
      spare(g, () => dot(g, 128, 172, 20, INK));
      dot(g, 128, 172, 12, RED);
    } else if (kind[0] === 'p') {
      const r = n >= 8 ? 33 : n >= 6 ? 38 : n === 5 ? 43 : 50;
      for (const [x, y, colour] of DOTS[n]) ring(g, x, y, n === 9 ? 34 : r, colour);
    } else if (kind[0] === 's' && n > 1) {
      for (const [x, y, colour, h] of STICKS[n]) bamboo(g, x, y, colour, h ?? (n === 9 || n === 7 ? 88 : 126), n === 8 ? 24 : 27);
    } else if (kind[0] === 'm') {
      word(g, NUMERALS[n - 1], 96, 136, BLUE);
      word(g, '萬', 244, 146, RED);
    } else if (kind === 'B') {
      g.strokeStyle = BLUE;
      g.lineWidth = 12;
      g.strokeRect(46, 60, 164, 224);
      g.lineWidth = 5;
      g.strokeRect(66, 80, 124, 184);
    } else {
      const [text, colour] = { E: ['東', INK], S: ['南', INK], W: ['西', INK], N: ['北', INK], C: ['中', RED], F: ['發', GREEN] }[kind] ?? ['飛', RED];
      word(g, text, 176, 214, colour);
    }
  });
}
/** Which way the surface leans at every point, worked out from how deep it is carved. */
export function carved(paint, depth = 2.6) {
  const { width: w, height: h } = paint;
  const soft = soften(paint, 1.6);
  const a = soft.getContext('2d').getImageData(0, 0, w, h).data;
  const out = new ImageData(w, h);
  const deep = (x, y) => a[(Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * 4 + 3] / 255;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const nx = (deep(x + 1, y) - deep(x - 1, y)) * depth;
      const ny = -(deep(x, y + 1) - deep(x, y - 1)) * depth;
      const l = Math.hypot(nx, ny, 1);
      out.data.set([(nx / l) * 127 + 128, (ny / l) * 127 + 128, (1 / l) * 127 + 128, 255], (y * w + x) * 4);
    }
  return canvas(w, h, (g) => g.putImageData(out, 0, 0));
}
export const onIvory = (paint, ground = '#fdf6e4') =>
  canvas(paint.width, paint.height, (g, w, h) => {
    g.fillStyle = ground;
    g.fillRect(0, 0, w, h);
    g.drawImage(paint, 0, 0);
  });

// --- Table tops ---
const speckle = (g, w, h, n, colour, size = 1.2, alpha = 0.06) => {
  g.fillStyle = colour;
  for (let i = 0; i < n; i++) {
    g.globalAlpha = Math.random() * alpha;
    g.fillRect(Math.random() * w, Math.random() * h, size, size);
  }
  g.globalAlpha = 1;
};
export const TABLES = {
  nyonya: {
    name: '娘惹花砖',
    rough: 0.92,
    draw: () =>
      canvas(1400, 1800, (g, w, h) => {
        nyonya(g, 0, 0, w, h, 140);
        g.fillStyle = '#083e3c';
        g.fillRect(140, 140, w - 280, h - 280);
        const felt = g.createRadialGradient(w / 2, h * 0.52, 100, w / 2, h * 0.52, 900);
        felt.addColorStop(0, '#14605c');
        felt.addColorStop(1, '#083f3d');
        g.fillStyle = felt;
        g.fillRect(156, 156, w - 312, h - 312);
        speckle(g, w, h, 60000, '#ffffff', 2, 0.05);
        speckle(g, w, h, 60000, '#000000', 2, 0.08);
      }),
  },
  marble: {
    name: '咖啡店云石',
    rough: 0.16,
    draw: () =>
      canvas(1400, 1800, (g, w, h) => {
        g.fillStyle = '#d5d3cd';
        g.fillRect(0, 0, w, h);
        // Clouds first, then a few long veins that all lean the same way, each with finer ones beside it.
        const clouds = canvas(w, h, (c) => {
          for (let i = 0; i < 60; i++) dot(c, Math.random() * w, Math.random() * h, 60 + Math.random() * 150, `rgb(${i % 3 ? '118 128 136' : '250 248 244'} / 0.16)`);
        });
        g.drawImage(soften(clouds, 44), 0, 0);
        const veins = Array.from({ length: 19 }, () => [Math.random() * w * 1.3 - w * 0.3, Math.random() * h * 1.2]);
        const vein = (c, [fx, fy], line) => {
          let [x, y] = [fx + line * 16 * (Math.random() - 0.5), fy + line * 22 * (Math.random() - 0.5)];
          let a = -0.62 + (Math.random() - 0.5) * 0.3;
          c.beginPath();
          c.moveTo(x, y);
          for (let k = 0; k < 44; k++) {
            a += (Math.random() - 0.5) * 0.5 + (-0.62 - a) * 0.12;
            x += Math.cos(a) * 24;
            y += Math.sin(a) * 24;
            c.lineTo(x, y);
          }
          c.stroke();
        };
        const wide = canvas(w, h, (c) => {
          c.strokeStyle = 'rgb(72 82 90 / 0.42)';
          for (const v of veins) {
            c.lineWidth = 10 + Math.random() * 16;
            vein(c, v, 0);
          }
        });
        g.drawImage(soften(wide, 9), 0, 0);
        g.strokeStyle = 'rgb(58 66 74 / 0.55)';
        for (const v of veins)
          for (let line = 1; line < 4; line++) {
            g.lineWidth = 0.9 + Math.random() * 2;
            vein(g, v, line);
          }
      }),
  },
  plastic: {
    name: '年夜饭红胶布',
    rough: 0.28,
    draw: () =>
      canvas(1400, 1800, (g, w, h) => {
        g.fillStyle = '#d8344f';
        g.fillRect(0, 0, w, h);
        g.globalAlpha = 0.12;
        for (let y = 0; y < h; y += 100)
          for (let x = (y / 100) % 2 ? 50 : 0; x < w; x += 100) {
            g.fillStyle = '#ffd7dc';
            for (let i = 0; i < 5; i++) {
              const a = (i * 2 * Math.PI) / 5;
              dot(g, x + Math.cos(a) * 15, y + Math.sin(a) * 15, 11, '#ffd7dc');
            }
          }
        g.globalAlpha = 1;
        // The folds it had in the packet.
        for (const x of [350, 700, 1050]) {
          const fold = g.createLinearGradient(x - 26, 0, x + 26, 0);
          fold.addColorStop(0, 'rgb(0 0 0 / 0)');
          fold.addColorStop(0.45, 'rgb(90 0 20 / 0.32)');
          fold.addColorStop(0.55, 'rgb(255 220 225 / 0.4)');
          fold.addColorStop(1, 'rgb(255 255 255 / 0)');
          g.fillStyle = fold;
          g.fillRect(x - 26, 0, 52, h);
        }
        for (const y of [450, 900, 1350]) {
          const fold = g.createLinearGradient(0, y - 26, 0, y + 26);
          fold.addColorStop(0, 'rgb(0 0 0 / 0)');
          fold.addColorStop(0.45, 'rgb(90 0 20 / 0.3)');
          fold.addColorStop(0.55, 'rgb(255 220 225 / 0.36)');
          fold.addColorStop(1, 'rgb(255 255 255 / 0)');
          g.fillStyle = fold;
          g.fillRect(0, y - 26, w, 52);
        }
      }),
  },
};
