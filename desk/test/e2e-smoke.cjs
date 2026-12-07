// End-to-end smoke of the Desk on the Firebase emulators (writer -> two reviewers -> admin
// withdraw and delete). Needs Playwright with Chromium (not a dependency here):
//   npx firebase emulators:start --config firebase.local.json --only auth,firestore,hosting --project demo-manna
//   node test/e2e-smoke.cjs /tmp/out
// The Firebase SDK is served from node_modules in place of Google's CDN.
const { chromium } = require('playwright');
const fs = require('fs');
const NM = require('path').join(__dirname, '..', 'node_modules', 'firebase') + '/';
const OUT = process.argv[2];
const FS = 'http://127.0.0.1:8080/v1/projects/demo-manna/databases/(default)/documents';
const H = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const arr = (xs) => ({ arrayValue: { values: xs.map((x) => ({ stringValue: x })) } });
const rolesV = (r) => ({ mapValue: { fields: { author: { booleanValue: !!r.author }, doctrine: { booleanValue: !!r.doctrine }, admin: { booleanValue: !!r.admin }, editor: arr(r.editor || []) } } });
async function invite(email, r) {
  const res = await fetch(`${FS}/invites/${email}`, { method: 'PATCH', headers: H, body: JSON.stringify({ fields: { roles: rolesV(r) } }) });
  if (!res.ok) throw new Error(await res.text());
}
async function piecesStatus() {
  const r = await (await fetch(`${FS}/pieces`, { headers: H })).json();
  return (r.documents || []).map((d) => d.fields.status.stringValue);
}
async function asUser(browser, email, name, fn) {
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, bypassCSP: true });
  await ctx.route('https://www.gstatic.com/firebasejs/13.4.0/*', (route) => {
    const f = route.request().url().split('/').pop();
    route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(NM + f, 'utf8') });
  });
  await ctx.route('https://apis.google.com/**', (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text()); });
  page.on('dialog', (d) => d.accept()); 
  await page.goto('http://localhost:5000/');
  await page.waitForFunction(() => !!window.deskTestSignIn);
  await page.evaluate((e) => window.deskTestSignIn(e), email);
  await fn(page);
  await ctx.close();
}
(async () => {
  await invite('writer@example.org', { author: true });
  await invite('ed@example.org', { editor: ['en'] });
  await invite('doc@example.org', { doctrine: true });
  await invite('admin@example.org', { admin: true });
  const browser = await chromium.launch();
  const words = (n) => Array.from({ length: n }, (_, i) => (i % 12 === 11 ? 'grace.\n\n' : 'grace')).join(' ');
  await asUser(browser, 'writer@example.org', 'Anitha', async (page) => {
    await page.waitForSelector('text=How readers will see your name');
    const inputs = page.locator('main input');
    await inputs.nth(0).fill('Pr. Anitha Joseph'); await inputs.nth(1).fill('Pastor'); await inputs.nth(2).fill('Bethel Church'); await inputs.nth(3).fill('Madurai, India');
    await page.click('text=Save'); await page.waitForSelector('text=Saved');
    await page.click('nav >> text=My pieces');
    await page.click('text=Write a new piece');
    await page.selectOption('main select >> nth=0', 'en');
    await page.click('text=Next free date');
    await page.waitForFunction(() => document.querySelector('input[type=date]').value !== '');
    const f = page.locator('main input:not([type])');
    await f.nth(0).fill(''); // series
    await f.nth(1).fill('Peace that stands guard');
    await f.nth(2).fill('PHP 4:6-7'); await f.nth(3).fill('PHP 4:4-9');
    await page.locator('textarea').nth(0).fill(words(260));
    await page.locator('textarea').nth(1).fill(words(40).replace(/\n/g, ''));
    await f.nth(4).fill('Worry knocks; peace answers the door.');
    await page.screenshot({ path: OUT + '/1-writer-editor.png', fullPage: true });
    await page.click('text=Send for review');
    await page.waitForSelector('text=Waiting for review');
    await page.screenshot({ path: OUT + '/2-writer-list.png', fullPage: true });
  });
  console.log('after writer', await piecesStatus());
  for (const [email, name] of [['ed@example.org', 'Editor'], ['doc@example.org', 'Doctrine']]) {
    await asUser(browser, email, name, async (page) => {
      await page.waitForSelector('text=Waiting for review');
      await page.waitForSelector('button:has-text("Approve as")');
      for (const c of await page.locator('main .card label input[type=checkbox]').all()) await c.check();
      await page.screenshot({ path: OUT + `/3-review-${name}.png`, fullPage: true });
      await page.click('button:has-text("Approve as")');
      await page.waitForSelector('text=Nothing waiting');
    });
    console.log('after', name, await piecesStatus());
  }
  await asUser(browser, 'admin@example.org', 'Admin', async (page) => {
    await page.click('nav >> text=Admin'); await page.waitForSelector('text=Invite someone');
    await page.selectOption('main select', 'en');
    await page.waitForSelector('button:has-text("Withdraw")');
    await page.screenshot({ path: OUT + '/4-admin.png', fullPage: true });
    await page.click('button:has-text("Withdraw")');
    await page.waitForSelector('.pill.withdrawn');
    console.log('after withdraw', await piecesStatus());
    await page.click('button:has-text("Delete permanently")');
    await page.waitForTimeout(1500);
  });
  console.log('after delete', await piecesStatus());
  await browser.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
