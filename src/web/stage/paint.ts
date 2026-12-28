/** Painting on canvases: cards, tiles of the floor, and what they are made of. Nothing here needs the 3D library. */
export const TEAL = '#0e5a57';
export const IVORY = '#fffbf0';
export const INK = '#17201f';
export const PINK = '#e8527a';
export const YELLOW = '#f4c542';
export const RED = '#c9252b';
export const DISPLAY = "'Barlow Condensed', 'Avenir Next Condensed', sans-serif";

export type Pen = CanvasRenderingContext2D;
export function canvas(w: number, h: number, draw: (g: Pen, w: number, h: number) => void): HTMLCanvasElement {
  const made = document.createElement('canvas');
  made.width = w;
  made.height = h;
  draw(made.getContext('2d')!, w, h);
  return made;
}
/** A blur that also works in Safari, which has no canvas filters: draw it small, then large again. */
export function soften(from: HTMLCanvasElement, r: number): HTMLCanvasElement {
  let now = from;
  for (const k of [1, 0.6]) {
    const small = canvas(Math.max(2, Math.round(from.width / (r * k + 1))), Math.max(2, Math.round(from.height / (r * k + 1))), (g, w, h) => {
      g.imageSmoothingQuality = 'high';
      g.drawImage(now, 0, 0, w, h);
    });
    now = canvas(from.width, from.height, (g, w, h) => {
      g.imageSmoothingQuality = 'high';
      g.drawImage(small, 0, 0, w, h);
    });
  }
  return now;
}
export function dot(g: Pen, x: number, y: number, r: number, fill: string) {
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fillStyle = fill;
  g.fill();
}

/** The Nyonya floor tile of the game: pink rosettes between teal circles. */
export function nyonya(g: Pen, x0: number, y0: number, w: number, h: number, size: number, ground = TEAL) {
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

// --- Playing cards ---
/** By number, ace first. */
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const;
const SUITS = [
  'M12 2.4l7.2 9.6-7.2 9.6-7.2-9.6z',
  'M12 3a4.3 4.3 0 0 1 3.6 6.7 4.3 4.3 0 1 1-2.9 7.3c.3 1.9 1.1 3.4 2.5 4.6H8.8c1.4-1.2 2.2-2.7 2.5-4.6A4.3 4.3 0 1 1 8.4 9.7 4.3 4.3 0 0 1 12 3z',
  'M12 21.2C6.2 16.3 3 13.1 3 9.2c0-2.9 2.2-5 4.9-5 1.6 0 3.1.8 4.1 2.1 1-1.3 2.5-2.1 4.1-2.1 2.7 0 4.9 2.1 4.9 5 0 3.9-3.2 7.1-9 12z',
  'M12 2.2C9.2 6 3.2 9.6 3.2 14.3c0 2.5 2 4.4 4.4 4.4 1.4 0 2.6-.6 3.4-1.6-.2 2-1 3.6-2.4 4.7h6.8c-1.4-1.1-2.2-2.7-2.4-4.7.8 1 2 1.6 3.4 1.6 2.4 0 4.4-1.9 4.4-4.4C20.8 9.6 14.8 6 12 2.2z',
];
export const suit = (g: Pen, s: number, x: number, y: number, size: number) => {
  g.save();
  g.translate(x - size / 2, y - size / 2);
  g.scale(size / 24, size / 24);
  g.fill(new Path2D(SUITS[s]!));
  g.restore();
};
/** A card is drawn 400 wide and 560 high, whatever size it is wanted in. */
export const CARD_PX = [400, 560] as const;
const [CW, CH] = CARD_PX;
/** rank 0 = ace … 12 = king; suit 0 ♦ 1 ♣ 2 ♥ 3 ♠. */
export function paintFace(g: Pen, rank: number, s: number) {
  g.fillStyle = IVORY;
  g.fillRect(0, 0, CW, CH);
  g.fillStyle = s % 2 ? INK : RED;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  const corner = () => {
    g.font = `700 150px ${DISPLAY}`;
    g.fillText(RANKS[rank]!, rank === 9 ? 84 : 74, 142);
    suit(g, s, 74, 205, 84);
  };
  corner();
  g.save();
  g.translate(CW, CH);
  g.rotate(Math.PI);
  corner();
  g.restore();
  suit(g, s, CW / 2 + 34, CH / 2 + 8, 190);
}
/** Where the marks of a card stand, by how many there are: across from 0 to 2, and down from 0 to 1. */
const MARKS: Record<number, readonly (readonly [number, number])[]> = {
  1: [[1, 0.5]],
  2: [[1, 0], [1, 1]],
  3: [[1, 0], [1, 0.5], [1, 1]],
  4: [[0, 0], [2, 0], [0, 1], [2, 1]],
  5: [[0, 0], [2, 0], [1, 0.5], [0, 1], [2, 1]],
  6: [[0, 0], [2, 0], [0, 0.5], [2, 0.5], [0, 1], [2, 1]],
  7: [[0, 0], [2, 0], [1, 0.25], [0, 0.5], [2, 0.5], [0, 1], [2, 1]],
  8: [[0, 0], [2, 0], [1, 0.25], [0, 0.5], [2, 0.5], [1, 0.75], [0, 1], [2, 1]],
  9: [[0, 0], [2, 0], [0, 0.333], [2, 0.333], [1, 0.5], [0, 0.667], [2, 0.667], [0, 1], [2, 1]],
  10: [[0, 0], [2, 0], [1, 0.167], [0, 0.333], [2, 0.333], [0, 0.667], [2, 0.667], [1, 0.833], [0, 1], [2, 1]],
};
/**
 * The same card for somebody who turns it up slowly: no number in the corner, only the marks along the edges, as on the
 * cards this was invented with. Two marks on the long side are a 4 or a 5, three are a 6, a 7 or an 8, and a line is a picture.
 */
export function paintMarks(g: Pen, rank: number, s: number) {
  g.fillStyle = IVORY;
  g.fillRect(0, 0, CW, CH);
  g.fillStyle = g.strokeStyle = s % 2 ? INK : RED;
  if (rank >= 10) {
    g.lineWidth = 7;
    g.strokeRect(46, 40, CW - 92, CH - 80);
    g.lineWidth = 3;
    g.strokeRect(58, 52, CW - 116, CH - 104);
    suit(g, s, 104, 104, 72);
    g.save();
    g.translate(CW, CH);
    g.rotate(Math.PI);
    suit(g, s, 104, 104, 72);
    g.restore();
    // A crown for all three of them. Which one it is, the number says in the end.
    g.beginPath();
    g.moveTo(CW / 2 - 92, CH / 2 + 62);
    for (const [x, y] of [[-104, -44], [-52, 4], [0, -82], [52, 4], [104, -44], [92, 62]] as const) g.lineTo(CW / 2 + x, CH / 2 + y);
    g.closePath();
    g.fill();
    dot(g, CW / 2, CH / 2 - 96, 16, YELLOW);
    return;
  }
  for (const [x, y] of MARKS[rank + 1]!) {
    g.save();
    g.translate(86 + x * 114, 84 + y * (CH - 168));
    if (y > 0.5) g.rotate(Math.PI);
    suit(g, s, 0, 0, rank === 0 ? 170 : 84);
    g.restore();
  }
}
/** The card without a partner. */
export function paintTurtle(g: Pen) {
  g.fillStyle = IVORY;
  g.fillRect(0, 0, CW, CH);
  g.save();
  g.translate(CW / 2, CH / 2 + 10);
  const [shell, skin] = ['#12734f', '#6fae4e'];
  for (const [x, y, turn] of [[-104, -92, -0.7], [104, -92, 0.7], [-108, 96, -2.4], [108, 96, 2.4]] as const) {
    g.save();
    g.translate(x, y);
    g.rotate(turn);
    g.beginPath();
    g.ellipse(0, 0, 34, 60, 0, 0, 7);
    g.fillStyle = skin;
    g.fill();
    g.restore();
  }
  g.beginPath();
  g.ellipse(0, -168, 50, 62, 0, 0, 7);
  g.fillStyle = skin;
  g.fill();
  dot(g, -20, -186, 9, INK);
  dot(g, 20, -186, 9, INK);
  g.beginPath();
  g.arc(0, -168, 20, 0.35, Math.PI - 0.35);
  g.strokeStyle = INK;
  g.lineWidth = 6;
  g.lineCap = 'round';
  g.stroke();
  dot(g, -32, -158, 10, PINK);
  dot(g, 32, -158, 10, PINK);
  g.beginPath();
  g.ellipse(0, 8, 126, 142, 0, 0, 7);
  g.fillStyle = shell;
  g.fill();
  g.strokeStyle = IVORY;
  g.lineWidth = 9;
  g.beginPath();
  for (let i = 0; i <= 6; i++) g.lineTo(Math.cos((i * Math.PI) / 3) * 58, 8 + Math.sin((i * Math.PI) / 3) * 62);
  for (let i = 0; i < 6; i++) {
    g.moveTo(Math.cos((i * Math.PI) / 3) * 58, 8 + Math.sin((i * Math.PI) / 3) * 62);
    g.lineTo(Math.cos((i * Math.PI) / 3) * 126, 8 + Math.sin((i * Math.PI) / 3) * 142);
  }
  g.stroke();
  dot(g, 0, 8, 26, YELLOW);
  g.restore();
}
/** By itself, with round corners and nothing beyond them. */
export const onCard = (paint: (g: Pen) => void) =>
  canvas(CW, CH, (g) => {
    g.beginPath();
    g.roundRect(0, 0, CW, CH, 32);
    g.clip();
    paint(g);
  });
export const cardFace = (rank: number, s: number) => onCard((g) => paintFace(g, rank, s));
export const cardMarks = (rank: number, s: number) => onCard((g) => paintMarks(g, rank, s));
