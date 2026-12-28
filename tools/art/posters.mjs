// node tools/art/posters.mjs [folder] [game …] : draws the lobby's pictures into public/art/. See poster-scenes.js.
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const ALL = ['big2', 'gate', 'my3', 'sg4', 'banluck', 'niuniu', 'sangong', 'thirteen', 'turtle', 'fishprawn', 'pokdeng', 'poker', 'home', 'icon'];
const [folder = join(ROOT, 'public/art'), ...some] = process.argv.slice(2);
const SIZE = 600;
/** Those that are not square, or not that size: the first page's picture, and the one for a phone's home screen. */
const SIZES = { home: [1170, 660], icon: [512, 512] };

const vite = await createServer({ root: ROOT, server: { port: 0, host: '127.0.0.1', hmr: false }, logLevel: 'error' });
await vite.listen();
const { port } = vite.httpServer.address();
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE }, deviceScaleFactor: 2 });
/** The same picture, smaller: it is drawn at twice the size for smooth edges. */
const shrink = async ([png, w, h, type, quality]) => {
  const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
  const small = document.createElement('canvas');
  [small.width, small.height] = [w, h];
  const g = small.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(image, 0, 0, w, h);
  return small.toDataURL(type, quality);
};
/** A picture of one scene, as a PNG in base64. `wide`: from that much further away. */
const draw = async (game, wide = 1) => {
  await page.goto(`http://127.0.0.1:${port}/tools/art/posters.html?game=${game}&wide=${wide}`);
  await page.waitForFunction(() => document.title === 'ready');
  return (await page.screenshot({ type: 'png' })).toString('base64');
};
const save = async (shot, file, w, h, type = 'image/webp', quality = 0.84) => {
  const body = Buffer.from((await page.evaluate(shrink, [shot, w, h, type, quality])).split(',')[1], 'base64');
  await writeFile(file, body);
  console.log(file.slice(ROOT.length), body.length);
};
for (const game of some.length ? some : ALL) {
  const [w, h] = SIZES[game] ?? [SIZE, SIZE];
  await page.setViewportSize({ width: w, height: h });
  const shot = await draw(game);
  if (game === 'icon') {
    // Three sizes of it, beside the page and not among its pictures.
    for (const [name, size] of [['icon-512.png', 512], ['icon-192.png', 192], ['apple-touch-icon.png', 180]]) await save(shot, join(folder, '..', name), size, size, 'image/png');
    // An Android phone cuts its icons into a circle or a rounded square: everything has to lie in the middle four fifths.
    await save(await draw(game, 1.24), join(folder, '..', 'icon-maskable-512.png'), 512, 512, 'image/png');
  } else await save(shot, join(folder, `${game}.webp`), w, h);
}
await browser.close();
await vite.close();
