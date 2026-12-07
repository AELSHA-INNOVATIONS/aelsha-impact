// The Desk is served under /manna/desk/ on the aelsha.in site (and at / on the
// local emulator), so every asset URL in web/ must be relative.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const WEB = new URL('../web/', import.meta.url).pathname;

async function files(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...await files(p));
    else if (/\.(html|js|css)$/.test(e.name)) out.push(p);
  }
  return out;
}

const ROOT_ABSOLUTE = [
  /\b(?:href|src|action)\s*=\s*["']\/(?!\/)/i,   // href="/x", not href="//host"
  /url\(\s*["']?\/(?!\/)/i,                     // CSS url(/x)
  /\bfrom\s+["']\/(?!\/)/,                      // import x from '/x'
  /\bimport\(\s*["'`]\/(?!\/)/,                 // import('/x')
  /\bfetch\(\s*["'`]\/(?!\/)/,                  // fetch('/x')
  /\blocation(?:\.href)?\s*=\s*["'`]\//,         // location = '/x'
  /<base\b/i,                                   // a <base> would pin one path
];

test('web/ uses only relative asset URLs', async () => {
  const list = await files(WEB);
  assert.ok(list.length >= 4);
  for (const f of list) {
    const text = await readFile(f, 'utf8');
    for (const re of ROOT_ABSOLUTE) assert.ok(!re.test(text), `${f.slice(WEB.length)} matches ${re}`);
  }
});

test('index.html loads its stylesheet and script relatively', async () => {
  const html = await readFile(join(WEB, 'index.html'), 'utf8');
  assert.match(html, /href="style\.css"/);
  assert.match(html, /src="js\/app\.js"/);
});
