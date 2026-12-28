// The pictures themselves: one sheet with every mahjong tile, and what is lettered by hand on the In-Between table.
import { BRUSH, H, KINDS, paint, picture, SIX, W } from './tiles.js';

const TEAL = '#0e5a57', IVORY = '#fffbf0', PINK = '#e8527a', YELLOW = '#f4c542', RED = '#c9252b', DARK = '#8f161c';
/** The sheet: ten across, and six down. `src/web/stage/tiles.ts` counts on it. */
export const SHEET = { across: 10, down: 6, w: 204, h: 274 };

const canvas = (w, h, draw) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  draw(g, w, h);
  return c;
};
const dot = (g, x, y, r, fill) => {
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fillStyle = fill;
  g.fill();
};
function nyonya(g, x0, y0, w, h, size, ground = TEAL) {
  g.save();
  g.beginPath();
  g.rect(x0, y0, w, h);
  g.clip();
  g.fillStyle = IVORY;
  g.fillRect(x0, y0, w, h);
  for (let y = y0; y <= y0 + h + size; y += size)
    for (let x = x0; x <= x0 + w + size; x += size) {
      dot(g, x, y, size * 0.36, ground);
      const [cx, cy] = [x + size / 2, y + size / 2];
      dot(g, cx, cy, size * 0.2, PINK);
      dot(g, cx, cy, size * 0.115, IVORY);
      dot(g, cx, cy, size * 0.075, YELLOW);
    }
  g.restore();
}
const brush = (g, text, x, y, size, colour) => {
  g.fillStyle = colour;
  g.font = `${size}px ${BRUSH}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, x, y);
};

const tiles = () =>
  canvas(SHEET.across * SHEET.w, SHEET.down * SHEET.h, (sheet) => {
    // On ivory, the colour of the tiles: without see-through edges it can be drawn at any size.
    sheet.fillStyle = '#fdf6e4';
    sheet.fillRect(0, 0, SHEET.across * SHEET.w, SHEET.down * SHEET.h);
    for (let kind = 0; kind < KINDS; kind++) {
      const one = canvas(W, H, (g) => paint(g, kind));
      sheet.drawImage(one, (kind % SHEET.across) * SHEET.w + 2, Math.floor(kind / SHEET.across) * SHEET.h + 2, SHEET.w - 4, SHEET.h - 4);
    }
  });
/** The red cloth over the dragon gate. */
const banner = () =>
  canvas(1024, 200, (g, w, h) => {
    g.fillStyle = RED;
    g.fillRect(0, 0, w, h);
    nyonya(g, 0, 0, w, 24, 24, DARK);
    nyonya(g, 0, h - 24, w, 24, 24, DARK);
    brush(g, '龍　門', w / 2, h / 2 + 4, 128, YELLOW);
  });
/** What the lion has in its mouth. */
const scroll = () =>
  canvas(200, 800, (g, w, h) => {
    g.fillStyle = RED;
    g.fillRect(0, 0, w, h);
    nyonya(g, 0, 0, w, 25, 25, DARK);
    nyonya(g, 0, h - 25, w, 25, 25, DARK);
    g.strokeStyle = YELLOW;
    g.lineWidth = 5;
    g.strokeRect(13, 38, w - 26, h - 76);
    [...'大吉大利'].forEach((sign, i) => brush(g, sign, w / 2, 134 + i * 178, 150, YELLOW));
  });
/** One side of the biscuit tin that holds the melon seeds. */
const tin = () =>
  canvas(512, 340, (g, w, h) => {
    g.fillStyle = RED;
    g.fillRect(0, 0, w, h);
    nyonya(g, 0, 0, w, 44, 44, DARK);
    nyonya(g, 0, h - 44, w, 44, 44, DARK);
    g.fillStyle = IVORY;
    g.beginPath();
    g.ellipse(w / 2, h / 2, 150, 88, 0, 0, 7);
    g.fill();
    brush(g, '瓜子', w / 2, h / 2 + 4, 128, RED);
  });

/** The six pictures of fish, prawn and crab, three across and two down, on paper. The dice show them and so does the cloth. */
const six = () =>
  canvas(3 * 320, 2 * 320, (g, w, h) => {
    g.fillStyle = '#fdf6e4';
    g.fillRect(0, 0, w, h);
    SIX.forEach((name, i) => {
      const one = canvas(300, 300, (own) => picture(own, name));
      g.drawImage(one, (i % 3) * 320 + 10, Math.floor(i / 3) * 320 + 10);
    });
  });

export const draw = () => ({
  'six.webp': { canvas: six(), type: 'image/webp', quality: 0.9 },
  'tiles.webp': { canvas: tiles(), type: 'image/webp', quality: 0.86 },
  'banner.webp': { canvas: banner(), type: 'image/webp', quality: 0.9 },
  'tin.webp': { canvas: tin(), type: 'image/webp', quality: 0.9 },
  'scroll.webp': { canvas: scroll(), type: 'image/webp', quality: 0.9 },
});
