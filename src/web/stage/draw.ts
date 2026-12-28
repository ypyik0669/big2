/** Canvases and pictures as textures for the 3D tables. Lettering done with a brush comes as pictures: see `tools/art/`. */
import * as THREE from 'three';
import { art } from '../art.ts';
import { canvas } from './paint.ts';
import { share } from './shared.ts';

export * from './paint.ts';

export function texture(from: HTMLCanvasElement, srgb = true): THREE.Texture {
  const made = new THREE.CanvasTexture(from);
  if (srgb) made.colorSpace = THREE.SRGBColorSpace;
  made.anisotropy = 8;
  return made;
}
let white: THREE.Texture | null = null;
/**
 * A picture with nothing on it, for things that have none. With it they are drawn in the same way as those that have one,
 * and every other way of drawing costs a phone a fifth of a second when it is needed for the first time.
 */
export const blank = (): THREE.Texture =>
  (white ??= share(
    texture(
      canvas(2, 2, (g, w, h) => {
        g.fillStyle = '#fff';
        g.fillRect(0, 0, w, h);
      }),
    ),
  ));

interface Fetched {
  made: THREE.Texture;
  image: HTMLImageElement | null;
  waiting: ((image: HTMLImageElement) => void)[];
}
const fetched = new Map<string, Fetched>();
/** Asks for it. On its own, so that what waits for the picture is held by nothing once it has been told. */
function fetch(name: string): Fetched {
  const made = share(new THREE.Texture());
  made.colorSpace = THREE.SRGBColorSpace;
  made.anisotropy = 8;
  const here: Fetched = { made, image: null, waiting: [] };
  fetched.set(name, here);
  const image = new Image();
  image.decoding = 'async';
  image.onload = () => {
    made.image = image;
    made.needsUpdate = true;
    here.image = image;
    for (const tell of here.waiting.splice(0)) tell(image);
  };
  // It did not come. Whoever waited goes without, and the next table asks again.
  image.onerror = () => {
    here.waiting.length = 0;
    if (fetched.get(name) === here) fetched.delete(name);
  };
  image.src = art(name);
  return here;
}
/**
 * A picture from `public/art/`. The texture is there at once and fills in when the picture arrives; `onLoad` is told
 * when it has, a moment later if it was there already. Each is fetched and unpacked once for as long as the page is
 * open, and every table gets the same one: nobody may change it, or throw it away.
 */
export function picture(name: string, onLoad?: (image: HTMLImageElement) => void): THREE.Texture {
  const { made, image, waiting } = fetched.get(name) ?? fetch(name);
  if (onLoad) {
    if (image) queueMicrotask(() => onLoad(image));
    else waiting.push(onLoad);
  }
  return made;
}
