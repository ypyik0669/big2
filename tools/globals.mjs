/**
 * A second type check, without the loose names a browser hangs on every page: `event`, `name`, `status`, `top`, `self`,
 * `closed` and their like. With them, a variable that was renamed or forgotten is still "known" to the type check
 * (`event` is whatever the browser handled last) and the mistake only shows on a phone, or never. Without them it is an
 * error like any other: "Cannot find name 'event'".
 *
 * Run by `npm run typecheck`, after the ordinary one.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const require = createRequire(import.meta.url);
/** What a page should never use without saying `window.` first. */
const LOOSE = [
  ...['event', 'name', 'status', 'length', 'top', 'parent', 'self', 'closed', 'origin', 'frames', 'opener', 'external', 'orientation'],
  ...['find', 'stop', 'close', 'focus', 'blur', 'print', 'scroll', 'scrollTo', 'scrollBy', 'moveTo', 'moveBy', 'resizeTo', 'resizeBy', 'postMessage'],
  ...['scrollX', 'scrollY', 'screenX', 'screenY', 'innerWidth', 'innerHeight', 'outerWidth', 'outerHeight', 'alert', 'confirm', 'prompt'],
];

/** The compiler's own description of a browser, wherever this computer keeps it. */
function libs() {
  const tsc = dirname(require.resolve('typescript/package.json'));
  const { optionalDependencies = {} } = JSON.parse(readFileSync(join(tsc, 'package.json'), 'utf8'));
  for (const name of [...Object.keys(optionalDependencies), 'typescript']) {
    try {
      const lib = join(dirname(createRequire(join(tsc, 'package.json')).resolve(`${name}/package.json`)), 'lib');
      readFileSync(join(lib, 'lib.dom.d.ts'));
      return lib;
    } catch {
      // Not the one for this computer.
    }
  }
  throw new Error('Cannot find lib.dom.d.ts of the installed TypeScript');
}

const lib = libs();
const out = join(root, 'node_modules', '.cache', 'big2-globals');
mkdirSync(out, { recursive: true });
const own = (text) => text.replace('/// <reference no-default-lib="true"/>', '');
let dom = own(readFileSync(join(lib, 'lib.dom.d.ts'), 'utf8'));
let taken = 0;
for (const name of LOOSE) {
  dom = dom.replace(new RegExp(`^declare (?:var|const|let) ${name}:.*$|^declare function ${name}\\(.*$`, 'gm'), () => (taken++, ''));
}
if (taken < LOOSE.length) throw new Error(`Only ${taken} of ${LOOSE.length} loose names were found in lib.dom.d.ts: has it changed?`);
writeFileSync(join(out, 'dom.d.ts'), dom);
writeFileSync(join(out, 'dom.iterable.d.ts'), own(readFileSync(join(lib, 'lib.dom.iterable.d.ts'), 'utf8')));
const { compilerOptions, include } = JSON.parse(readFileSync(join(root, 'tsconfig.json'), 'utf8'));
writeFileSync(
  join(out, 'tsconfig.json'),
  JSON.stringify({
    compilerOptions: {
      ...compilerOptions,
      lib: compilerOptions.lib.filter((one) => !one.startsWith('DOM')),
      typeRoots: [join(root, 'node_modules', '@types')],
      types: compilerOptions.types.map((one) => (one.includes('/') ? join(root, 'node_modules', one) : one)),
    },
    include: [...include.map((one) => join(root, one)), './dom.d.ts', './dom.iterable.d.ts'],
  }),
);
const tsc = join(dirname(require.resolve('typescript/package.json')), 'bin', 'tsc');
const { status } = spawnSync(process.execPath, [tsc, '--noEmit', '-p', join(out, 'tsconfig.json')], { cwd: root, stdio: 'inherit' });
process.exit(status ?? 1);
