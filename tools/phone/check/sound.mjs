// Nobody can listen to every sound on every phone. So each one is made into a buffer instead of the loudspeaker and
// measured: is it loud enough to be heard from the small loudspeaker of a phone, among the others, and is none so loud
// that the game has to bend it over? The page that measures is tools/look/sounds.html, and it says what it wants.
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { launchChrome, report } from './browser.mjs';

const WHY = { quiet: 'too quiet', loud: 'too loud', bent: 'so loud that it is bent over for too long' };

export async function checkSound() {
  const problems = [];
  // The sounds are part of the game's code and not a file of their own, so the page takes them from the source.
  const server = await createServer({ root: fileURLToPath(new URL('../../../', import.meta.url)), logLevel: 'error', server: { port: 5310, host: '127.0.0.1' } });
  await server.listen();
  const browser = await launchChrome();
  try {
    const page = await browser.newPage();
    page.on('pageerror', (error) => problems.push(error.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tools/look/sounds.html`);
    await page.waitForFunction(() => document.title === 'ready', null, { timeout: 90_000 });
    const sounds = await page.evaluate(() => window.results);
    if (sounds.length < 50) problems.push(`only ${sounds.length} sounds were measured`);
    for (const { name, wrong, phoneDb, from, to, cutMs } of sounds) if (wrong) problems.push(`${name} is ${WHY[wrong]}: ${phoneDb} dB from a phone, wanted ${from} to ${to}; bent for ${cutMs} ms`);
  } catch (error) {
    problems.push(error.message.split('\n')[0]);
  }
  report('sound, every one of them as a phone plays it', problems);
  await browser.close();
  await server.close();
}
