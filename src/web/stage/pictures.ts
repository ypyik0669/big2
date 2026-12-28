/** Backs and cloths as flat pictures, for the flat table of Big 2. Each is painted once. The small ones of the shop are ready made: `tools/art/looks.mjs`. */
import { cardBack } from './backs.ts';
import { CLOTHS } from './cloths.ts';
import { canvas } from './paint.ts';

const made = new Map<string, string>();
const once = (key: string, draw: () => HTMLCanvasElement): string => {
  let url = made.get(key);
  // As data: the page may show no pictures but those of its own server and such as these.
  if (!url) made.set(key, (url = draw().toDataURL('image/webp', 0.9)));
  return url;
};
/** A card from behind, `h` pixels high. */
export const backPicture = (id: string, h: number): string =>
  once(`${id}.${h}`, () => {
    const from = cardBack(id);
    return canvas(Math.round((h * from.width) / from.height), h, (g, w, h) => {
      g.imageSmoothingQuality = 'high';
      g.drawImage(from, 0, 0, w, h);
    });
  });
/** Part of a table with this cloth, `cm` centimetres across, on `w` by `h` pixels. With another depth it is squeezed, as if one looked along it. */
export const clothPicture = (id: string, w: number, h: number, cm: number, deep = (cm * h) / w): string =>
  once(`${id}.${w}.${h}.${cm}.${deep}`, () => {
    const from = CLOTHS[id]!.paint(46, 74);
    const px = from.width / 46;
    const [fw, fh] = [cm * px, deep * px];
    return canvas(w, h, (g) => {
      g.imageSmoothingQuality = 'high';
      g.drawImage(from, (from.width - fw) / 2, (from.height - fh) / 2, fw, fh, 0, 0, w, h);
    });
  });
