// node montage.mjs out.png file1 file2 ...   (side-by-side sheet, labelled)
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
const [out, ...files] = process.argv.slice(2);
const cols = Math.min(files.length, Number(process.env.COLS ?? 5));
const w = Number(process.env.W ?? 300);
const html = `<body style="margin:0;background:#222;display:grid;grid-template-columns:repeat(${cols},${w}px);gap:6px;padding:6px;font:12px sans-serif;color:#fff">${files
  .map((f) => `<div><div>${basename(f)}</div><img style="width:${w}px;display:block" src="data:image/png;base64,${readFileSync(f).toString('base64')}"></div>`)
  .join('')}</body>`;
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage({ viewport: { width: cols * (w + 6) + 6, height: 100 } });
await p.setContent(html);
await p.screenshot({ path: out, fullPage: true });
await b.close();
