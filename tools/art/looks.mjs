// node tools/art/looks.mjs [folder] [item …] : small pictures of everything in the shop, for its shelves and for the lobby,
// into public/art/look-<item>.webp. Backs and cloths come from the painters of the tables, and slams and celebrations are
// photographed at their best moment: see looks.html.
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { ITEMS } from '../../src/shared/shop.ts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const [folder = join(ROOT, 'public/art'), ...some] = process.argv.slice(2);
const SIZE = 192;

const vite = await createServer({ root: ROOT, server: { port: 0, host: '127.0.0.1', hmr: false }, logLevel: 'error' });
await vite.listen();
const { port } = vite.httpServer.address();
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 384, height: 384 }, deviceScaleFactor: 2 });
page.on('pageerror', (error) => console.error(error));
for (const { id, kind } of ITEMS.filter(({ id }) => some.length === 0 || some.includes(id))) {
  const flat = kind === 'back' || kind === 'cloth';
  await page.goto(`http://127.0.0.1:${port}/tools/art/looks.html?${flat ? 'flat' : `id=${id}`}`);
  await page.waitForFunction(() => document.title === 'ready');
  const shot = flat ? null : await page.screenshot({ type: 'png' });
  const url = flat
    ? await page.evaluate(([id, kind, size]) => (kind === 'back' ? window.pictures.backPicture(id, size) : window.pictures.clothPicture(id, size, size, 19)), [id, kind, SIZE])
    : await page.evaluate(
    async ([png, size]) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
      const small = document.createElement('canvas');
      small.width = small.height = size;
      const g = small.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(image, 0, 0, size, size);
      return small.toDataURL('image/webp', 0.86);
    },
    [shot.toString('base64'), SIZE],
  );
  const body = Buffer.from(url.split(',')[1], 'base64');
  await writeFile(join(folder, `look-${id}.webp`), body);
  console.log(id, body.length);
}
await browser.close();
await vite.close();
