// What is carved into the mahjong tiles. Everything is drawn here; nothing is taken from anywhere else.
// Only the paint, on nothing: what is painted is also what is carved, and gaps stay smooth ivory.
export const W = 256, H = 344;
const INK = '#17201f', PINK = '#e8527a', YELLOW = '#eeb02c', RED = '#c9252b', GREEN = '#12734f', BLUE = '#1c4a7a', BROWN = '#8a4b2a', GREY = '#5b6670';
export const BRUSH = "'Yuji Boku'";
const DISPLAY = "'Barlow Condensed'";

const dot = (g, x, y, r, fill) => {
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fillStyle = fill;
  g.fill();
};
const oval = (g, x, y, rx, ry, turn, fill) => {
  g.beginPath();
  g.ellipse(x, y, rx, ry, turn, 0, 7);
  g.fillStyle = fill;
  g.fill();
};
const path = (g, d, fill, line, width = 8) => {
  const p = new Path2D(d);
  if (fill) {
    g.fillStyle = fill;
    g.fill(p);
  }
  if (line) {
    g.strokeStyle = line;
    g.lineWidth = width;
    g.lineCap = g.lineJoin = 'round';
    g.stroke(p);
  }
};
/** Leaves these parts uncarved. */
const spare = (g, draw) => {
  g.save();
  g.globalCompositeOperation = 'destination-out';
  draw();
  g.restore();
};
/** Moves, turns and sizes what is drawn inside. */
const at = (g, x, y, turn, size, draw) => {
  g.save();
  g.translate(x, y);
  g.rotate(turn);
  g.scale(size, size);
  draw();
  g.restore();
};

// --- Dots, bamboos, characters, honours ---
function ring(g, x, y, r, colour) {
  dot(g, x, y, r, colour);
  spare(g, () => dot(g, x, y, r * 0.83, INK));
  dot(g, x, y, r * 0.73, colour);
  spare(g, () => {
    for (let i = 0; i < 6; i++) dot(g, x + Math.cos((i * Math.PI) / 3) * r * 0.44, y + Math.sin((i * Math.PI) / 3) * r * 0.44, r * 0.085, INK);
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
const rows = (cols, list) => list.flatMap(([y, xs, colour]) => xs.map((x) => [cols[x], y, colour]));
const DOTS = {
  2: rows([128], [[92, [0], GREEN], [252, [0], BLUE]]),
  3: [[62, 74, BLUE], [128, 172, RED], [194, 270, GREEN]],
  4: rows([74, 182], [[92, [0], BLUE], [92, [1], GREEN], [252, [0], GREEN], [252, [1], BLUE]]),
  5: [...rows([66, 190], [[76, [0], BLUE], [76, [1], GREEN], [268, [0], GREEN], [268, [1], BLUE]]), [128, 172, RED]],
  6: rows([78, 178], [[74, [0, 1], GREEN], [184, [0, 1], RED], [276, [0, 1], RED]]),
  7: [[58, 58, GREEN], [128, 92, GREEN], [198, 126, GREEN], ...rows([82, 174], [[206, [0, 1], RED], [288, [0, 1], RED]])],
  8: rows([82, 174], [58, 134, 210, 286].map((y) => [y, [0, 1], BLUE])),
  9: rows([56, 128, 200], [[70, [0, 1, 2], BLUE], [172, [0, 1, 2], RED], [274, [0, 1, 2], GREEN]]),
};
const STICKS = {
  2: [[128, 96, GREEN], [128, 248, BLUE]],
  3: [[128, 96, BLUE], [74, 248, GREEN], [182, 248, GREEN]],
  4: [[74, 96, GREEN], [182, 96, BLUE], [74, 248, BLUE], [182, 248, GREEN]],
  5: [[56, 96, GREEN], [200, 96, BLUE], [128, 172, RED], [56, 248, BLUE], [200, 248, GREEN]],
  6: rows([56, 128, 200], [[96, [0, 1, 2], GREEN], [248, [0, 1, 2], BLUE]]),
  7: [[128, 62, RED, 78], ...rows([56, 128, 200], [[170, [0, 1, 2], GREEN], [272, [0, 1, 2], BLUE]])],
  8: rows([46, 100, 156, 210], [[96, [0, 1, 2, 3], GREEN], [248, [0, 1, 2, 3], BLUE]]),
  9: rows([56, 128, 200], [[66, [0, 1, 2], RED], [172, [0, 1, 2], BLUE], [278, [0, 1, 2], GREEN]]),
};
const word = (g, text, x, y, size, colour) => {
  g.fillStyle = g.strokeStyle = colour;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `${size}px ${BRUSH}`;
  // Brush strokes are thinner than a carver's chisel: thicken them a little.
  g.lineWidth = size * 0.035;
  g.lineJoin = 'round';
  g.fillText(text, x, y);
  g.strokeText(text, x, y);
};
function rosette(g) {
  // One of dots is the rosette of a Nyonya floor tile.
  dot(g, 128, 172, 104, GREEN);
  spare(g, () => dot(g, 128, 172, 90, INK));
  for (let i = 0; i < 8; i++) at(g, 128, 172, (i * Math.PI) / 4, 1, () => oval(g, 0, -52, 19, 32, 0, i % 2 ? RED : PINK));
  dot(g, 128, 172, 30, GREEN);
  spare(g, () => dot(g, 128, 172, 20, INK));
  dot(g, 128, 172, 12, RED);
}
/** One of bamboos is a bird. Here it is the peacock of a Straits kebaya brooch, looking over its shoulder. */
function peacock(g) {
  // The tail: a fan of feathers with an eye in each.
  for (let i = 0; i < 7; i++) {
    const turn = -1.14 + i * 0.38;
    at(g, 128, 214, turn, 0.86, () => {
      path(g, 'M-7 -30 C-24 -90 -25 -128 0 -160 C25 -128 24 -90 7 -30 Z', i % 2 ? BLUE : GREEN);
      spare(g, () => oval(g, 0, -122, 14.5, 20, 0, INK));
      oval(g, 0, -122, 10, 15, 0, i % 2 ? GREEN : RED);
      spare(g, () => dot(g, 0, -118, 4, INK));
    });
  }
  // The body in front, kept apart from the tail by a line of ivory.
  const body = 'M128 118 C112 118 106 132 110 146 C114 164 92 182 90 216 C88 254 108 282 128 282 C148 282 168 254 166 216 C164 182 142 164 146 146 C150 132 144 118 128 118 Z';
  spare(g, () => path(g, body, INK, INK, 14));
  path(g, body, RED);
  spare(g, () => {
    dot(g, 121, 138, 4.4, INK);
    dot(g, 135, 138, 4.4, INK);
    path(g, 'M108 208 Q118 222 128 208 Q138 222 148 208', null, INK, 5);
    path(g, 'M106 232 Q117 246 128 232 Q139 246 150 232', null, INK, 5);
    path(g, 'M112 256 Q120 266 128 256 Q136 266 144 256', null, INK, 5);
  });
  path(g, 'M122 148 L128 160 L134 148 Z', YELLOW);
  for (const k of [-1, 0, 1]) {
    path(g, `M128 116 L${128 + k * 13} ${98 + Math.abs(k) * 4}`, null, BLUE, 4);
    dot(g, 128 + k * 13, 96 + Math.abs(k) * 4, 5.5, BLUE);
  }
  for (const k of [-1, 1]) path(g, `M${128 + k * 15} 282 L${128 + k * 17} 306 M${128 + k * 6} 308 L${128 + k * 17} 304 L${128 + k * 30} 308`, null, YELLOW, 6);
}

// --- Flowers and seasons: a word, the number of the seat they belong to, and a picture ---
const label = (g, text, n, colour) => {
  word(g, text, 74, 66, 92, colour);
  g.font = `700 104px ${DISPLAY}`;
  g.fillStyle = colour;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(n), 196, 70);
};
const blossom = (g, x, y, size, colour, heart = YELLOW) =>
  at(g, x, y, 0.3, size, () => {
    for (let i = 0; i < 5; i++) at(g, 0, 0, (i * 2 * Math.PI) / 5, 1, () => dot(g, 0, -23, 17, colour));
    dot(g, 0, 0, 18, colour);
    spare(g, () => {
      for (let i = 0; i < 5; i++) at(g, 0, 0, ((i + 0.5) * 2 * Math.PI) / 5, 1, () => path(g, 'M0 -15 L0 -36', null, INK, 3.4));
      dot(g, 0, 0, 12, INK);
    });
    dot(g, 0, 0, 7.5, heart);
  });
const leaf = (g, x, y, turn, size, colour = GREEN) =>
  at(g, x, y, turn, size, () => {
    path(g, 'M0 0 C-17 -22 -14 -52 0 -72 C14 -52 17 -22 0 0 Z', colour);
    spare(g, () => path(g, 'M0 -8 L0 -56', null, INK, 3));
  });

function plum(g) {
  path(g, 'M62 318 C84 280 96 262 128 250 C164 236 178 208 186 158', null, BROWN, 15);
  path(g, 'M128 250 C112 228 96 214 70 206', null, BROWN, 10);
  blossom(g, 76, 196, 1.12, RED);
  blossom(g, 182, 160, 1.2, RED);
  blossom(g, 158, 268, 1.02, RED);
  dot(g, 104, 158, 11, RED);
  dot(g, 214, 224, 10, RED);
}
function orchid(g) {
  for (const [d, w] of [['M128 322 C118 240 84 190 38 178', 13], ['M128 322 C136 236 176 196 222 196', 13], ['M126 322 C112 262 92 238 56 238', 11], ['M130 322 C146 270 176 250 212 254', 11]]) path(g, d, null, GREEN, w);
  path(g, 'M128 320 C126 270 128 230 130 204', null, GREEN, 7);
  at(g, 130, 184, 0, 1.12, () => {
    for (const turn of [0, 1.25, -1.25, 2.35, -2.35]) at(g, 0, 0, turn, 1, () => path(g, 'M0 0 C-14 -16 -13 -38 0 -52 C13 -38 14 -16 0 0 Z', PINK));
    spare(g, () => dot(g, 0, 0, 13, INK));
    dot(g, 0, 1, 8.5, YELLOW);
  });
}
function chrysanthemum(g) {
  path(g, 'M128 326 L128 262', null, GREEN, 9);
  leaf(g, 126, 318, -1.2, 0.95);
  leaf(g, 130, 318, 1.2, 0.95);
  at(g, 128, 208, 0, 1, () => {
    for (let i = 0; i < 14; i++) at(g, 0, 0, (i * Math.PI) / 7, 1, () => oval(g, 0, -52, 10, 24, 0, YELLOW));
    spare(g, () => dot(g, 0, 0, 40, INK));
    for (let i = 0; i < 9; i++) at(g, 0, 0, (i * 2 * Math.PI) / 9, 1, () => oval(g, 0, -25, 8, 13, 0, RED));
    dot(g, 0, 0, 9, RED);
  });
}
function bambooGrove(g) {
  for (const [x, top] of [[92, 150], [150, 134]]) {
    path(g, `M${x} 322 L${x} ${top}`, null, GREEN, 20);
    spare(g, () => {
      for (const y of [180, 226, 272]) g.fillRect(x - 14, y + (x > 100 ? -14 : 0), 28, 5);
    });
  }
  for (const [x, y, turn, size] of [[160, 176, 1.05, 0.98], [160, 180, 1.75, 0.86], [102, 212, -1.0, 0.86], [80, 178, -0.7, 0.8], [160, 254, 1.3, 0.92], [82, 262, -1.5, 0.78], [160, 146, 0.45, 0.8]]) leaf(g, x, y, turn, size);
}
function spring(g) {
  // A swallow comes back over the first leaves.
  path(g, 'M36 324 C90 316 160 322 222 302', null, BROWN, 11);
  for (const [x, y, turn] of [[78, 318, -0.4], [120, 320, 0.25], [168, 316, -0.2], [206, 308, 0.5]]) leaf(g, x, y, turn, 0.74);
  path(g, 'M36 168 C74 158 100 172 120 196 C140 168 176 150 222 158 C190 174 172 192 160 214 C170 226 188 238 214 262 C184 254 164 246 146 236 C132 244 112 242 104 226 C92 206 70 186 36 168 Z', BLUE);
  spare(g, () => {
    dot(g, 119, 214, 4.6, INK);
    path(g, 'M134 214 C146 200 160 186 182 176', null, INK, 4);
  });
  path(g, 'M104 218 L86 224 L106 230 Z', RED);
}
function summer(g) {
  // Lotus.
  path(g, 'M30 300 C60 272 96 270 128 284 C160 270 196 272 226 300 C196 326 160 324 128 312 C96 324 60 326 30 300 Z', GREEN);
  spare(g, () => path(g, 'M128 290 L128 308 M128 300 L78 292 M128 300 L178 292', null, INK, 4));
  at(g, 128, 266, 0, 1, () => {
    for (const turn of [-1.12, 1.12, -0.56, 0.56, 0]) {
      spare(g, () => at(g, 0, 0, turn, 1.1, () => path(g, 'M0 4 C-28 -24 -24 -76 0 -106 C24 -76 28 -24 0 4 Z', INK)));
      at(g, 0, 0, turn, 1, () => path(g, 'M0 0 C-25 -26 -22 -74 0 -102 C22 -74 25 -26 0 0 Z', turn ? PINK : RED));
    }
  });
}
function autumn(g) {
  // A maple leaf.
  at(g, 128, 236, 0.16, 1.16, () => {
    path(g, 'M0 74 L0 30 C-20 40 -38 44 -56 40 C-52 32 -52 26 -56 18 C-68 14 -78 6 -86 -6 C-76 -8 -70 -12 -68 -20 C-74 -30 -76 -42 -72 -54 C-62 -50 -54 -48 -46 -42 C-42 -36 -36 -32 -28 -30 C-32 -44 -32 -56 -26 -68 C-20 -66 -16 -68 -12 -74 C-8 -82 -4 -88 0 -96 C4 -88 8 -82 12 -74 C16 -68 20 -66 26 -68 C32 -56 32 -44 28 -30 C36 -32 42 -36 46 -42 C54 -48 62 -50 72 -54 C76 -42 74 -30 68 -20 C70 -12 76 -8 86 -6 C78 6 68 14 56 18 C52 26 52 32 56 40 C38 44 20 40 0 30 Z', RED);
    path(g, 'M0 76 L0 34', null, RED, 9);
    spare(g, () => path(g, 'M0 34 L0 -62 M0 26 L-46 -26 M0 26 L46 -26 M0 28 L-52 14 M0 28 L52 14', null, INK, 4.4));
  });
}
function winter(g) {
  // Snow, for those of us who have never seen any.
  at(g, 128, 226, 0, 1, () => {
    for (let i = 0; i < 6; i++)
      at(g, 0, 0, (i * Math.PI) / 3, 1, () => {
        path(g, 'M0 0 L0 -88 M0 -38 L-22 -58 M0 -38 L22 -58 M0 -62 L-18 -80 M0 -62 L18 -80', null, i % 2 ? GREEN : BLUE, 11);
      });
    spare(g, () => dot(g, 0, 0, 20, INK));
    dot(g, 0, 0, 12, RED);
  });
}

// --- Animals: whoever has them keeps them ---
function cat(g) {
  path(g, 'M190 300 C236 292 242 232 212 208 C206 202 198 210 202 218 C220 240 212 268 184 272 Z', INK);
  path(g, 'M74 308 C58 250 76 196 128 190 C180 196 198 250 182 308 Z', INK);
  path(g, 'M66 60 L88 96 C112 84 144 84 168 96 L190 60 C202 92 204 122 198 146 C190 186 160 204 128 204 C96 204 66 186 58 146 C52 122 54 92 66 60 Z', INK);
  spare(g, () => {
    path(g, 'M74 80 L80 106 L94 98 Z M182 80 L176 106 L162 98 Z', INK);
    oval(g, 98, 138, 15, 18, 0, INK);
    oval(g, 158, 138, 15, 18, 0, INK);
    path(g, 'M110 176 Q119 186 128 174 Q137 186 146 176', null, INK, 5);
    path(g, 'M40 150 L74 160 M42 176 L76 172 M216 150 L182 160 M214 176 L180 172', null, INK, 5);
    path(g, 'M100 308 L100 270 M156 308 L156 270 M112 222 Q128 236 144 222', null, INK, 5);
  });
  oval(g, 98, 139, 6, 14, 0, GREEN);
  oval(g, 158, 139, 6, 14, 0, GREEN);
  path(g, 'M118 160 L138 160 L128 172 Z', PINK);
  path(g, 'M92 206 Q128 226 164 206 L164 218 Q128 238 92 218 Z', RED);
  spare(g, () => dot(g, 128, 232, 13, INK));
  dot(g, 128, 232, 9.5, YELLOW);
}
function rat(g) {
  path(g, 'M58 268 C24 268 20 312 62 316 C120 322 176 320 214 306', null, PINK, 9);
  path(g, 'M58 262 C52 206 92 168 140 168 C152 168 162 170 172 174 C200 184 222 206 230 226 C234 236 228 244 216 246 C196 250 184 254 178 268 C172 288 146 298 118 298 C84 298 62 286 58 262 Z', GREY);
  dot(g, 158, 150, 31, GREY);
  spare(g, () => {
    dot(g, 158, 150, 19, INK);
    dot(g, 190, 208, 7, INK);
    path(g, 'M92 296 C86 262 104 240 134 246', null, INK, 5);
    path(g, 'M214 220 L182 230 M212 232 L186 240', null, INK, 4);
  });
  dot(g, 158, 150, 14, PINK);
  dot(g, 226, 230, 9, RED);
  path(g, 'M104 300 L96 316 L118 316 Z M154 292 L150 312 L172 310 Z', PINK);
  // It has found the mandarin orange.
  dot(g, 82, 108, 34, YELLOW);
  leaf(g, 86, 76, 0.7, 0.52);
  spare(g, () => path(g, 'M66 96 Q74 84 86 86', null, INK, 5));
}
function rooster(g) {
  for (const [turn, colour] of [[-1.06, GREEN], [-0.72, BLUE], [-0.38, GREEN]]) at(g, 86, 232, turn, 0.92, () => path(g, 'M-12 0 C-30 -56 -26 -108 22 -124 C12 -84 18 -40 14 0 Z', colour));
  const body = 'M62 214 C78 250 112 270 144 266 C186 262 204 226 198 184 C194 156 196 134 190 116 C184 92 152 92 144 116 C138 150 118 182 62 214 Z';
  spare(g, () => path(g, body, INK, INK, 12));
  path(g, body, RED);
  spare(g, () => {
    dot(g, 168, 126, 7, INK);
    path(g, 'M96 218 C118 240 150 238 166 206 M110 206 C126 222 146 220 156 198', null, INK, 5);
  });
  path(g, 'M144 104 C130 74 148 62 156 78 C156 52 178 50 178 74 C192 58 206 74 190 102 C176 92 156 92 144 104 Z', RED);
  path(g, 'M190 122 L222 132 L192 142 Z', YELLOW);
  path(g, 'M184 146 C204 150 204 178 188 176 C178 172 180 156 184 146 Z', RED);
  path(g, 'M126 268 L122 306 M100 312 L122 304 L144 312 M160 264 L164 306 M142 314 L164 304 L188 312', null, YELLOW, 8);
}
function centipede(g) {
  const at2 = (t) => [128 + Math.sin(t * 5.4 + 0.5) * 54, 82 + t * 222];
  const n = 13;
  for (let i = 1; i < n; i++) {
    const [x, y] = at2(i / n);
    const [x2, y2] = at2(i / n + 0.01);
    const turn = Math.atan2(y2 - y, x2 - x) - Math.PI / 2;
    at(g, x, y, turn, 1, () => path(g, 'M-22 0 C-36 -4 -44 4 -50 14 M22 0 C36 -4 44 4 50 14', null, i % 2 ? RED : YELLOW, 6.5));
  }
  for (let i = n; i >= 0; i--) {
    const [x, y] = at2(i / n);
    spare(g, () => dot(g, x, y, i ? 21 : 33, INK));
    dot(g, x, y, i ? 18 - i * 0.35 : 29, i % 2 ? GREEN : BLUE);
  }
  const [x, y] = at2(0);
  spare(g, () => {
    dot(g, x - 11, y - 4, 7, INK);
    dot(g, x + 11, y - 4, 7, INK);
    path(g, `M${x - 9} ${y + 12} Q${x} ${y + 19} ${x + 9} ${y + 12}`, null, INK, 4.5);
  });
  dot(g, x - 11, y - 4, 3.4, RED);
  dot(g, x + 11, y - 4, 3.4, RED);
  path(g, `M${x - 14} ${y - 26} C${x - 20} ${y - 46} ${x - 34} ${y - 50} ${x - 44} ${y - 44} M${x + 14} ${y - 26} C${x + 20} ${y - 46} ${x + 34} ${y - 50} ${x + 44} ${y - 44}`, null, BLUE, 6.5);
}

// --- Faces: the big-headed masks that dance in front of the lion ---
function mask(g, skin, { cap, brows = INK, cheeks = PINK, more, mouth = 'M96 236 Q128 270 160 236 Q128 250 96 236 Z' }) {
  oval(g, 34, 196, 15, 26, 0, skin);
  oval(g, 222, 196, 15, 26, 0, skin);
  oval(g, 128, 190, 92, 104, 0, skin);
  spare(g, () => {
    oval(g, 128, 194, 80, 92, 0, INK);
  });
  dot(g, 72, 214, 17, cheeks);
  dot(g, 184, 214, 17, cheeks);
  path(g, 'M70 162 Q88 148 106 162 M150 162 Q168 148 186 162', null, brows, 9);
  path(g, 'M74 188 Q90 174 106 188 M150 188 Q166 174 182 188', null, INK, 9);
  path(g, 'M118 210 Q128 220 138 210', null, skin, 7);
  path(g, mouth, RED);
  cap?.();
  more?.();
}
function faces(g, n) {
  if (n === 0)
    // The god of fortune.
    mask(g, RED, {
      cap: () => {
        spare(g, () => path(g, 'M24 140 L232 140 L232 34 L24 34 Z', INK));
        path(g, 'M44 132 C44 116 60 108 78 106 C78 62 100 44 128 44 C156 44 178 62 178 106 C196 108 212 116 212 132 Z', RED);
        path(g, 'M44 118 C14 118 4 98 12 82 C30 82 44 96 52 112 Z M212 118 C242 118 252 98 244 82 C226 82 212 96 204 112 Z', BLUE);
        spare(g, () => {
          dot(g, 128, 86, 18, INK);
          path(g, 'M60 122 L196 122', null, INK, 5);
        });
        dot(g, 128, 86, 13, YELLOW);
      },
      more: () => path(g, 'M112 232 C100 226 84 232 78 246 M144 232 C156 226 172 232 178 246 M128 262 L128 312 M112 264 L106 300 M144 264 L150 300', null, INK, 8),
    });
  else if (n === 1)
    // The boy.
    mask(g, BLUE, {
      cap: () => {
        path(g, 'M92 104 C84 70 104 44 128 40 C152 44 172 70 164 104 C142 94 114 94 92 104 Z', INK);
        spare(g, () => path(g, 'M110 92 C110 74 116 62 126 54', null, INK, 5));
        path(g, 'M112 42 C96 26 104 14 128 26 C152 14 160 26 144 42 Z', RED);
      },
    });
  else if (n === 2)
    // The girl.
    mask(g, GREEN, {
      cap: () => {
        dot(g, 54, 92, 32, INK);
        dot(g, 202, 92, 32, INK);
        spare(g, () => {
          dot(g, 54, 92, 17, INK);
          dot(g, 202, 92, 17, INK);
        });
        dot(g, 54, 92, 11, RED);
        dot(g, 202, 92, 11, RED);
        path(g, 'M50 146 C56 104 92 84 128 84 C164 84 200 104 206 146 C182 130 164 132 150 116 C146 128 110 132 50 146 Z', INK);
      },
      mouth: 'M108 238 Q118 230 128 238 Q138 230 148 238 Q128 264 108 238 Z',
    });
  // The monk with the fan, who teases the lion.
  else
    mask(g, '#d8682e', {
      cap: () => {
        path(g, 'M58 134 Q128 98 198 134', null, RED, 11);
        for (const x of [92, 128, 164]) dot(g, x, 104 + Math.abs(x - 128) * 0.12, 7, '#d8682e');
      },
      brows: BROWN,
      mouth: 'M84 230 Q128 286 172 230 Q128 252 84 230 Z',
    });
}

const NUMERALS = '一二三四五六七八九';
/** Every kind there is, in the order of `src/games/mahjong/tiles.ts`. */
export const KINDS = 51;
export function paint(g, kind) {
  const n = (kind % 9) + 1;
  if (kind === 0) rosette(g);
  else if (kind < 9) for (const [x, y, colour] of DOTS[n]) ring(g, x, y, n === 9 ? 34 : n >= 8 ? 33 : n >= 6 ? 38 : n === 5 ? 43 : 50, colour);
  else if (kind === 9) peacock(g);
  else if (kind < 18) for (const [x, y, colour, h] of STICKS[n]) bamboo(g, x, y, colour, h ?? (n === 9 || n === 7 ? 88 : 126), n === 8 ? 24 : 27);
  else if (kind < 27) {
    word(g, NUMERALS[n - 1], 128, 96, 136, BLUE);
    word(g, '萬', 128, 244, 146, RED);
  } else if (kind === 33) {
    g.strokeStyle = BLUE;
    g.lineWidth = 12;
    g.strokeRect(46, 60, 164, 224);
    g.lineWidth = 5;
    g.strokeRect(66, 80, 124, 184);
  } else if (kind < 34) word(g, '東南西北中發'[kind - 27], 128, 176, 214, kind === 31 ? RED : kind === 32 ? GREEN : INK);
  else if (kind === 34) {
    // It can be anything, so it must not look like anything else: a red seal.
    g.fillStyle = RED;
    g.beginPath();
    g.roundRect(26, 40, 204, 264, 26);
    g.fill();
    spare(g, () => {
      word(g, '飛', 128, 176, 168, INK);
      g.lineWidth = 6;
      g.strokeStyle = INK;
      g.beginPath();
      g.roundRect(40, 54, 176, 236, 16);
      g.stroke();
    });
  } else if (kind < 39) {
    label(g, '梅蘭菊竹'[kind - 35], kind - 34, RED);
    [plum, orchid, chrysanthemum, bambooGrove][kind - 35](g);
  } else if (kind < 43) {
    label(g, '春夏秋冬'[kind - 39], kind - 38, BLUE);
    [spring, summer, autumn, winter][kind - 39](g);
  } else if (kind < 47) [cat, rat, rooster, centipede][kind - 43](g);
  else faces(g, kind - 47);
}

// --- Fish, prawn and crab: the six pictures of the dice and the cloth, 300 by 300 ---
export const SIX = ['rooster', 'fish', 'prawn', 'crab', 'gourd', 'coin'];
const PICTURES = {
  rooster(g) {
    at(g, 19, -28, 0, 1.02, () => rooster(g));
  },
  fish(g) {
    // A big round one with a fan for a tail, as on New Year pictures.
    path(g, 'M206 150 C232 104 262 88 282 92 C270 118 266 134 268 150 C266 166 270 182 282 208 C262 212 232 196 206 150 Z', RED);
    const body = 'M24 154 C46 96 104 74 150 82 C188 90 212 122 222 150 C212 180 188 212 150 220 C104 228 46 210 24 154 Z';
    spare(g, () => path(g, body, INK, INK, 12));
    path(g, body, RED);
    path(g, 'M104 80 C122 48 158 42 186 58 C180 74 172 84 166 92 C146 80 124 76 104 80 Z M112 224 C126 250 156 256 176 244 C172 232 164 222 158 214 C142 222 126 226 112 224 Z', YELLOW);
    spare(g, () => {
      path(g, 'M92 96 C112 124 112 180 92 206', null, INK, 7);
      for (const [x, y] of [[126, 122], [126, 154], [126, 186], [158, 112], [158, 144], [158, 176], [188, 132], [188, 164]]) path(g, `M${x} ${y - 13} Q${x + 17} ${y} ${x} ${y + 13}`, null, INK, 6);
      dot(g, 64, 138, 14, INK);
    });
    dot(g, 64, 138, 7.5, INK);
    spare(g, () => path(g, 'M30 160 Q42 170 54 164', null, INK, 5));
  },
  prawn(g) {
    // Curled up, with its long feelers over its back.
    path(g, 'M92 92 C40 56 28 28 34 16 M92 92 C58 44 60 24 74 12 M96 92 C150 26 220 26 262 66', null, RED, 6);
    const rings = [[108, 100, 35], [152, 92, 40], [194, 110, 39], [220, 148, 35], [220, 190, 30], [194, 222, 25], [162, 238, 20]];
    for (const [x, y] of rings.slice(1, 6)) path(g, `M${x} ${y} L${x * 0.62 + 52} ${y * 0.58 + 92}`, null, YELLOW, 9);
    for (const [x, y, r] of [...rings].reverse()) {
      spare(g, () => dot(g, x, y, r + 5, INK));
      dot(g, x, y, r, RED);
    }
    path(g, 'M76 100 C56 92 44 100 30 118 C52 122 70 124 90 122 Z', RED);
    path(g, 'M158 232 C132 222 112 234 98 254 C120 262 146 264 164 252 Z', YELLOW);
    spare(g, () => {
      dot(g, 96, 92, 10, INK);
      for (const [x, y, r] of rings.slice(1, 5)) path(g, `M${x - r * 0.5} ${y - r * 0.42} Q${x + r * 0.1} ${y - r * 0.75} ${x + r * 0.56} ${y - r * 0.2}`, null, INK, 5);
    });
    dot(g, 96, 92, 5.5, INK);
  },
  crab(g) {
    for (const k of [-1, 1]) {
      for (const [a, b, c, d] of [[78, 186, 112, 214], [70, 206, 102, 246], [54, 220, 80, 268]]) path(g, `M${150 + k * a * 0.6} ${b - 6} Q${150 + k * (c + 8)} ${b - 8} ${150 + k * (c + 6)} ${d}`, null, GREEN, 12);
      path(g, `M${150 + k * 76} 142 Q${150 + k * 118} 126 ${150 + k * 108} 92`, null, GREEN, 16);
      path(g, `M${150 + k * 104} 98 C${150 + k * 62} 88 ${150 + k * 62} 34 ${150 + k * 100} 22 C${150 + k * 94} 44 ${150 + k * 102} 54 ${150 + k * 112} 60 C${150 + k * 114} 46 ${150 + k * 122} 34 ${150 + k * 134} 30 C${150 + k * 148} 66 ${150 + k * 134} 96 ${150 + k * 104} 98 Z`, GREEN);
      path(g, `M${150 + k * 26} 122 L${150 + k * 30} 96`, null, GREEN, 8);
      dot(g, 150 + k * 31, 90, 12, GREEN);
      spare(g, () => dot(g, 150 + k * 31, 90, 6, INK));
    }
    spare(g, () => oval(g, 150, 174, 94, 66, 0, INK));
    oval(g, 150, 174, 88, 60, 0, GREEN);
    spare(g, () => {
      path(g, 'M112 188 Q150 216 188 188', null, INK, 7);
      dot(g, 118, 156, 8, INK);
      dot(g, 182, 156, 8, INK);
      dot(g, 150, 146, 9, INK);
    });
  },
  gourd(g) {
    path(g, 'M150 52 C150 32 164 20 184 22', null, BROWN, 11);
    leaf(g, 156, 44, 1.9, 1.05);
    dot(g, 150, 100, 50, YELLOW);
    spare(g, () => dot(g, 150, 198, 82, INK));
    dot(g, 150, 198, 76, YELLOW);
    spare(g, () => {
      path(g, 'M118 90 Q124 70 144 66', null, INK, 8);
      path(g, 'M94 188 Q98 154 128 142', null, INK, 9);
    });
    // A red ribbon round its waist.
    spare(g, () => path(g, 'M98 132 Q150 156 202 132 L206 150 Q150 176 94 150 Z', INK, INK, 8));
    path(g, 'M98 134 Q150 158 202 134 L206 148 Q150 174 94 148 Z', RED);
    path(g, 'M150 160 C124 176 118 196 124 214 L140 200 L150 214 L160 200 L176 214 C182 196 176 176 150 160 Z', RED);
  },
  coin(g) {
    dot(g, 150, 150, 122, BLUE);
    spare(g, () => dot(g, 150, 150, 106, INK));
    dot(g, 150, 150, 97, BLUE);
    spare(g, () => {
      g.fillRect(116, 116, 68, 68);
      // Luck comes from all four sides: a rosette instead of the name of an emperor.
      for (let i = 0; i < 4; i++) at(g, 150, 150, (i * Math.PI) / 2, 1, () => {
        for (const turn of [-0.42, 0, 0.42]) at(g, 0, -50, turn, 1, () => path(g, 'M0 0 C-9 -10 -8 -26 0 -36 C8 -26 9 -10 0 0 Z', INK));
      });
    });
    g.strokeStyle = RED;
    g.lineWidth = 7;
    g.strokeRect(122, 122, 56, 56);
  },
};
export const picture = (g, name) => PICTURES[name](g);
