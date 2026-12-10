// End-to-end smoke of the Desk on the Firebase emulators at 360 px: writer About me (consent,
// form, send) -> editor approves the page and a piece -> doctrine approves -> admin take-down,
// lift, writer removal and cancel -> admin withdraw and delete. Needs Playwright with Chromium (not a dependency here):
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
const rolesV = (r) => ({ mapValue: { fields: { author: { booleanValue: !!r.author }, doctrine: arr(r.doctrine || []), admin: { booleanValue: !!r.admin }, editor: arr(r.editor || []) } } });
async function invite(email, r) {
  const res = await fetch(`${FS}/invites/${email}`, { method: 'PATCH', headers: H, body: JSON.stringify({ fields: { roles: rolesV(r) } }) });
  if (!res.ok) throw new Error(await res.text());
}
async function profileState() {
  const r = await (await fetch(`${FS}/profiles`, { headers: H })).json();
  return (r.documents || []).map((d) => Object.keys(d.fields).sort().join(',') + ' review=' + (d.fields.review?.mapValue.fields.state.stringValue ?? '-'));
}
async function piecesStatus() {
  const r = await (await fetch(`${FS}/pieces`, { headers: H })).json();
  return (r.documents || []).map((d) => d.fields.status.stringValue);
}
async function asUser(browser, email, name, fn) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, bypassCSP: true });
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
  await invite('doc@example.org', { doctrine: ['en'] });
  await invite('admin@example.org', { admin: true });
  const browser = await chromium.launch();
  const words = (n) => Array.from({ length: n }, (_, i) => (i % 12 === 11 ? 'grace.\n\n' : 'grace')).join(' ');
  await asUser(browser, 'writer@example.org', 'Anitha', async (page) => {
    await page.waitForSelector('text=Tick both to continue');
    await page.screenshot({ path: OUT + '/about-1-consent.png', fullPage: true });
    await page.check('#pf-agree'); await page.check('#pf-adult');
    await page.click('button:has-text("Continue")');
    await page.waitForSelector('#pf-name');
    await page.fill('#pf-name', 'Anitha J.');
    await page.selectOption('#pf-title', 'sis');
    await page.fill('#pf-role', 'Bible teacher');
    await page.selectOption('#pf-country', 'IN');
    await page.selectOption('#pf-book', 'JHN'); await page.fill('#pf-chapter', '3'); await page.fill('#pf-from', '30');
    await page.fill('#pf-bio-en', 'Call me on 98765 43210');
    await page.locator('#pf-role').focus(); // blur shows the kind check
    await page.waitForSelector('text=This looks like a phone or payment number');
    await page.fill('#pf-bio-en', 'I came to Christ through a neighbour\'s prayer.\nI teach a small Bible study on Sundays, and I would like readers to know that God\'s Word is enough for today.');
    await page.click('.swatch.c3');
    if (await page.locator('.swatches input:checked').getAttribute('value') !== '3') throw new Error('colour not picked');
    await page.screenshot({ path: OUT + '/about-2-form.png', fullPage: true });
    await page.click('button:has-text("Send for review")');
    await page.waitForSelector('text=Sent for review');
    await page.screenshot({ path: OUT + '/about-3-waiting.png', fullPage: true });
    await page.click('nav >> text=My pieces');
    await page.click('text=Write a new piece');
    await page.selectOption('main select >> nth=0', 'en');
    await page.click('text=Next free date');
    await page.waitForFunction(() => document.querySelector('input[type=date]').value !== '');
    const f = page.locator('main input:not([type])');
    await f.nth(0).fill(''); // series
    await f.nth(1).fill('Peace that stands guard');
    // Verse pickers: lists only (book, chapter, verses), then one "More verses" entry.
    const sel = (label, v) => page.selectOption(`select[aria-label="${label}"]`, String(v));
    await sel('Key verse: book', 'PHP'); await sel('Key verse: chapter', 4); await sel('Key verse: first verse', 6); await sel('Key verse: how many verses', 2);
    await sel('Passage: book', 'PHP'); await sel('Passage: chapter', 4); await sel('Passage: from', 4); await sel('Passage: to verse', 9);
    await page.click('text=+ Add a verse');
    await sel('More verse 1: book', 'ROM'); await sel('More verse 1: chapter', 8); await sel('More verse 1: first verse', 28);
    await page.locator('textarea').nth(0).fill(words(260));
    await page.locator('textarea').nth(1).fill(words(40).replace(/\n/g, ''));
    await f.nth(2).fill('Worry knocks; peace answers the door.');
    await page.screenshot({ path: OUT + '/1-writer-editor.png', fullPage: true });
    await page.click('text=Send for review');
    await page.waitForSelector('text=Waiting for review');
    await page.screenshot({ path: OUT + '/2-writer-list.png', fullPage: true });
  });
  const verses = await (await fetch(`${FS}/pieces`, { headers: H })).json();
  const pf = verses.documents[0].fields;
  const got = [pf.verse.stringValue, pf.passage.stringValue, (pf.more.arrayValue.values || []).map((v) => v.stringValue).join()].join(' | ');
  if (got !== 'PHP 4:6-7 | PHP 4:4-9 | ROM 8:28') throw new Error('verse pickers saved ' + got);
  console.log('after writer', await piecesStatus(), await profileState());
  for (const [email, name] of [['ed@example.org', 'Editor'], ['doc@example.org', 'Doctrine']]) {
    await asUser(browser, email, name, async (page) => {
      await page.waitForSelector('text=Waiting for review');
      if (name === 'Editor') {
        await page.waitForSelector('text=Profile review');
        const card = page.locator('.profile-review');
        await card.locator('button:has-text("Show unchanged")').click();
        await page.screenshot({ path: OUT + '/review-1-profile-card.png', fullPage: true });
        await card.locator('button.primary').click();
        await page.waitForSelector('text=Please tick every check first');
        for (const c of await card.locator('input[type=checkbox]').all()) await c.check();
        await card.locator('textarea').fill('Thank you.');
        await card.locator('button.primary').click();
        await page.waitForFunction(() => !document.querySelector('.profile-review'));
        console.log('after profile approval', await profileState());
      }
      await page.waitForSelector('button:has-text("Approve as")');
      for (const c of await page.locator('main .card label input[type=checkbox]').all()) await c.check();
      await page.screenshot({ path: OUT + `/3-review-${name}.png`, fullPage: true });
      await page.click('button:has-text("Approve as")');
      await page.waitForSelector('text=Nothing waiting');
    });
    console.log('after', name, await piecesStatus());
  }
  await asUser(browser, 'writer@example.org', 'Anitha', async (page) => {
    await page.click('nav >> text=About me'); await page.waitForSelector('text=Live ·');
    await page.screenshot({ path: OUT + '/about-4-live.png', fullPage: true });
  });
  await asUser(browser, 'admin@example.org', 'Admin', async (page) => {
    await page.click('nav >> text=Admin'); await page.waitForSelector('text=Take this page down');
    await page.click('summary:has-text("Take this page down")');
    await page.fill('.admin-profile textarea', 'Your church asked us to take the page down while they speak with you.');
    await page.check('.admin-profile input[value=keep]');
    await page.click('button:has-text("Take down")');
    await page.waitForSelector('text=Lift the take-down');
    await page.screenshot({ path: OUT + '/admin-1-takedown.png', fullPage: true });
  });
  await asUser(browser, 'writer@example.org', 'Anitha', async (page) => {
    await page.click('nav >> text=About me'); await page.waitForSelector('text=Reason:');
    await page.screenshot({ path: OUT + '/about-5-takedown.png', fullPage: true });
  });
  await asUser(browser, 'admin@example.org', 'Admin', async (page) => {
    await page.click('nav >> text=Admin'); await page.click('button:has-text("Lift the take-down")');
    await page.waitForSelector('text=Take this page down');
  });
  await asUser(browser, 'writer@example.org', 'Anitha', async (page) => {
    await page.click('nav >> text=About me'); await page.click('button:has-text("Remove my profile")');
    await page.waitForSelector('text=What should happen to your pieces?');
    const go = page.locator('main .equal button').first();
    if (!(await go.isDisabled())) throw new Error('Remove must stay disabled until a choice is made');
    await page.screenshot({ path: OUT + '/about-6-remove.png', fullPage: true });
    await page.check('input[value=anon]'); await go.click();
    await page.waitForSelector('text=Thank you for every word you shared');
    await page.screenshot({ path: OUT + '/about-7-removal-pending.png', fullPage: true });
    await page.click('button:has-text("Cancel removal")');
    await page.waitForSelector('text=Live ·');
  });
  console.log('after take-down, removal and cancel', await profileState());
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
