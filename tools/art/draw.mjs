// node tools/art/draw.mjs : draws the pictures the 3D tables use into public/art/.
// The brush lettering is set in Yuji Boku (SIL Open Font License), read from Google Fonts while drawing; the game itself loads only the pictures.
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { extname, join } from 'node:path';
import { chromium } from 'playwright';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const OUT = process.argv[2] ?? fileURLToPath(new URL('../../public/art/', import.meta.url));
await mkdir(OUT, { recursive: true });
const server = createServer(async (req, res) => {
  const file = req.url === '/' ? 'page.html' : req.url.slice(1);
  try {
    res.writeHead(200, { 'content-type': { '.js': 'text/javascript', '.html': 'text/html' }[extname(file)] }).end(await readFile(join(HERE, file)));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage();
page.on('pageerror', (error) => console.error(error));
await page.goto(`http://127.0.0.1:${server.address().port}/`);
const pictures = await page.evaluate(async () => {
  await Promise.all([document.fonts.load('100px "Yuji Boku"', '東發飛萬梅春龍門瓜子大吉利'), document.fonts.load('700 100px "Barlow Condensed"', '1234')]);
  if (!document.fonts.check('100px "Yuji Boku"', '東')) throw new Error('The brush font has not arrived');
  const { draw } = await import('./pictures.js');
  const made = draw();
  return Object.fromEntries(Object.entries(made).map(([name, { canvas, type, quality }]) => [name, canvas.toDataURL(type, quality)]));
});
for (const [name, url] of Object.entries(pictures)) {
  const body = Buffer.from(url.split(',')[1], 'base64');
  await writeFile(join(OUT, name), body);
  console.log(name, body.length);
}
await browser.close();
server.close();
