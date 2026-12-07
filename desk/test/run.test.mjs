import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run, publicId, filesSiteConfig, checkSiteId } from '../publish/run.mjs';
import { verifyEnvelope, MAX_BYTES } from '../publish/build.mjs';

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const priv = privateKey.export({ type: 'pkcs8', format: 'pem' });
const pub = publicKey.export({ type: 'spki', format: 'pem' });
const keyBody = priv.split('\n').filter((l) => l && !l.startsWith('-----')).join('');
const words = (n) => Array.from({ length: n }, () => 'grace').join(' ');
const NOW = new Date('2027-01-30T06:00:00Z');

// Firestore REST encoding
const enc = (v) => {
  if (v === null) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (Number.isInteger(v)) return { integerValue: String(v) };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
};
const doc = (coll, id, data) => ({ document: { name: `projects/aelsha-manna/databases/(default)/documents/${coll}/${id}`, fields: enc(data).mapValue.fields }, readTime: '2027-01-30T06:00:00Z' });

const piece = (date, status, over = {}) => ({
  authorUid: 'firebaseUid', author: { id: 'a17x', name: 'Pr. A' }, lang: 'en', cadence: 'daily', date,
  title: 'Peace that stands guard', verse: 'PHP 4:6-7', passage: '', reflection: words(250), prayer: words(40),
  thought: 'Worry knocks; peace answers.', series: '', care: false, status, rev: 1,
  approvals: status === 'approved' ? { editor: 'ed1', doctrine: 'doc1' } : { editor: null, doctrine: null },
  notes: 'private reviewer note', updatedAt: 1, ...over,
});

const DB = {
  pieces: {
    approvedA: piece('2027-01-25', 'approved'),
    approvedTa: piece('2027-01-26', 'approved', { lang: 'ta', reflection: 'அ'.repeat(1500), prayer: 'அ'.repeat(200) }),
    halfApproved: piece('2027-01-27', 'approved', { approvals: { editor: 'ed1', doctrine: null } }),
    sameReviewer: piece('2027-01-28', 'approved', { approvals: { editor: 'ed1', doctrine: 'ed1' } }),
    ownApproval: piece('2027-01-24', 'approved', { approvals: { editor: 'firebaseUid', doctrine: 'doc1' } }),
    submitted: piece('2027-01-29', 'submitted'),
    draft: piece('2027-01-29', 'draft'),
    withdrawnNew: piece('2027-01-20', 'withdrawn'),
    withdrawnOld: piece('2026-10-01', 'withdrawn'),
  },
  audit: {
    a1: { pieceId: 'deletedRecent', from: 'withdrawn', to: 'deleted', by: 'adm', at: NOW.getTime() - 86400000, rev: 1 },
    a2: { pieceId: 'deletedLongAgo', from: 'withdrawn', to: 'deleted', by: 'adm', at: NOW.getTime() - 90 * 86400000, rev: 1 },
    a3: { pieceId: 'deletedTa', from: 'withdrawn', to: 'deleted', by: 'adm', at: NOW.getTime() - 3600000, rev: 2, lang: 'ta', date: '2027-01-21' },
  },
};

const SITE = 'https://leafline-files.web.app';
function fakeFetch(calls, deployed = new Map(), db = DB) {
  return async (url, init) => {
    calls.push({ url, init });
    if (url.startsWith(SITE)) {
      const text = deployed.get(url.slice(SITE.length + 1));
      return text ? { ok: true, status: 200, text: async () => text } : { ok: false, status: 404, text: async () => '' };
    }
    const q = JSON.parse(init.body).structuredQuery;
    const coll = q.from[0].collectionId;
    const { fieldPath } = q.where.fieldFilter.field;
    const want = q.where.fieldFilter.value.stringValue;
    const rows = Object.entries(db[coll]).filter(([, d]) => d[fieldPath] === want).map(([id, d]) => doc(coll, id, d));
    return { ok: true, status: 200, json: async () => [{ readTime: 'x' }, ...rows] };
  };
}

async function publish(extraEnv = {}, { deployed, db, now = NOW } = {}) {
  const outDir = join(await mkdtemp(join(tmpdir(), 'manna-')), 'site');
  const calls = [];
  const logs = [];
  const result = await run({
    env: { GOOGLE_OAUTH_ACCESS_TOKEN: 'tok123', MANNA_SIGNING_KEY: priv, MANNA_FILES_SITE: 'leafline-files', ...extraEnv },
    fetchFn: fakeFetch(calls, deployed, db), outDir, now, log: (m) => logs.push(m),
  });
  return { outDir, calls, logs, result };
}

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...await walk(p)); else out.push(p);
  }
  return out;
}

test('writes signed files that verify, with only fully approved pieces', async () => {
  const { outDir, calls } = await publish();
  assert.ok(calls.every((c) => c.init.headers.Authorization === 'Bearer tok123'));
  assert.ok(calls.every((c) => c.url === 'https://firestore.googleapis.com/v1/projects/aelsha-manna/databases/(default)/documents:runQuery'));
  const en = verifyEnvelope(await readFile(join(outDir, 'public/manna/en/2027-01.json'), 'utf8'), pub);
  assert.deepEqual(en.entries.map((e) => e.id), [publicId('en', 'approvedA')]);
  const ta = verifyEnvelope(await readFile(join(outDir, 'public/manna/ta/2027-01.json'), 'utf8'), pub);
  assert.deepEqual(ta.entries.map((e) => e.id), ['ta-approvedTa']);
  assert.deepEqual(verifyEnvelope(await readFile(join(outDir, 'public/manna/en/index.json'), 'utf8'), pub).months, ['2027-01']);
});

test('withdrawn ids are listed within the cache window; deleted ones in their language (or every language for old entries)', async () => {
  const { outDir, logs } = await publish();
  const idx = verifyEnvelope(await readFile(join(outDir, 'public/manna/en/index.json'), 'utf8'), pub);
  assert.deepEqual(idx.withdrawn, ['en-deletedRecent', 'en-withdrawnNew']);
  const ta = verifyEnvelope(await readFile(join(outDir, 'public/manna/ta/index.json'), 'utf8'), pub);
  assert.deepEqual(ta.withdrawn, ['ta-deletedRecent', 'ta-deletedTa']);
  assert.ok(logs.some((l) => /skipped en-ownApproval: approval: the author cannot approve/.test(l)));
  assert.ok(logs.some((l) => /skipped en-sameReviewer: approval: the two approvals/.test(l)));
  const all = (await Promise.all((await walk(outDir)).map((f) => readFile(f, 'utf8')))).join('\n');
  for (const gone of ['withdrawnOld', 'deletedLongAgo', 'halfApproved', 'sameReviewer', 'ownApproval', 'submitted', 'draft']) {
    assert.ok(!all.includes(gone), `${gone} must not appear`);
  }
});

test('no private field leaves the Desk', async () => {
  const { outDir } = await publish();
  const all = (await Promise.all((await walk(outDir)).map((f) => readFile(f, 'utf8')))).join('\n');
  for (const secret of ['firebaseUid', 'private reviewer note', 'ed1', 'doc1', 'tok123', keyBody.slice(0, 40)]) {
    assert.ok(!all.includes(secret), `${secret} leaked`);
  }
});

test('site layout: blank index.html and the files-site firebase.json', async () => {
  const { outDir, result } = await publish();
  assert.equal(result.files, 4);
  const files = (await walk(outDir)).map((f) => f.slice(outDir.length + 1)).sort();
  assert.deepEqual(files, ['firebase.json', 'public/index.html', 'public/manna/en/2027-01.json', 'public/manna/en/index.json', 'public/manna/ta/2027-01.json', 'public/manna/ta/index.json']);
  assert.ok(!(await readFile(join(outDir, 'public/index.html'), 'utf8')).includes('<body>'));
  const cfg = JSON.parse(await readFile(join(outDir, 'firebase.json'), 'utf8'));
  assert.deepEqual(cfg, filesSiteConfig('leafline-files'));
  assert.equal(cfg.hosting.site, 'leafline-files');
  const h = Object.fromEntries(cfg.hosting.headers.find((x) => x.source === '/manna/**').headers.map((x) => [x.key, x.value]));
  assert.equal(h['Cache-Control'], 'public, max-age=300');
  assert.match(h['Content-Type'], /^application\/json/);
});

test('the key is never printed, even when it is wrong', async () => {
  const seen = [];
  const orig = { log: console.log, error: console.error, warn: console.warn };
  console.log = console.error = console.warn = (...a) => seen.push(a.join(' '));
  try {
    const { logs } = await publish();
    seen.push(...logs);
    const bad = priv.replace('MIG', 'XXX');
    await assert.rejects(publish({ MANNA_SIGNING_KEY: bad }), (e) => { seen.push(e.message, e.stack); return true; });
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
    await assert.rejects(publish({ MANNA_SIGNING_KEY: rsa }), /EC P-256/);
    await assert.rejects(publish({ GOOGLE_OAUTH_ACCESS_TOKEN: '' }), /GOOGLE_OAUTH_ACCESS_TOKEN/);
  } finally {
    Object.assign(console, orig);
  }
  const text = seen.join('\n');
  assert.ok(text.includes('built 4 files'));
  for (let i = 0; i + 24 <= keyBody.length; i += 24) assert.ok(!text.includes(keyBody.slice(i, i + 24)), 'key material printed');
  assert.ok(!text.includes('tok123'));
});

test('a Firestore error stops the run with only the status', async () => {
  const outDir = join(await mkdtemp(join(tmpdir(), 'manna-')), 'site');
  await assert.rejects(run({
    env: { GOOGLE_OAUTH_ACCESS_TOKEN: 'tok123', MANNA_SIGNING_KEY: priv, MANNA_FILES_SITE: 'leafline-files' },
    fetchFn: async () => ({ ok: false, status: 403, json: async () => ({}) }), outDir, now: NOW, log: () => {},
  }), /HTTP 403/);
});

test('the files site must be a neutral Hosting site id', async () => {
  await assert.rejects(publish({ MANNA_FILES_SITE: '' }), /MANNA_FILES_SITE is not set/);
  for (const bad of ['aelsha-manna', 'manna-files', 'bible-files', 'my-church-x', 'Leafline']) assert.throws(() => checkSiteId(bad), /MANNA_FILES_SITE/);
  assert.equal(checkSiteId('leafline-files'), 'leafline-files');
});

test('two runs over the same pieces give identical payloads; with the deployed files, identical bytes', async () => {
  const one = await publish();
  const two = await publish({}, { now: new Date(NOW.getTime() + 12 * 3600000) });
  const files = (await walk(join(one.outDir, 'public/manna'))).map((f) => f.slice(one.outDir.length + 1));
  assert.equal(files.length, 4);
  const deployed = new Map();
  for (const f of files) {
    const a = await readFile(join(one.outDir, f), 'utf8');
    const b = await readFile(join(two.outDir, f), 'utf8');
    assert.equal(JSON.parse(b).payload, JSON.parse(a).payload, f);
    deployed.set(f.slice('public/'.length), a);
  }
  const three = await publish({ MANNA_FILES_BASE_URL: SITE }, { deployed });
  for (const [path, text] of deployed) assert.equal(await readFile(join(three.outDir, 'public', path), 'utf8'), text, path);
  const gets = three.calls.filter((c) => c.url.startsWith(SITE));
  assert.equal(gets.length, 4);
  assert.ok(gets.every((c) => !c.init.headers), 'nothing identifying is sent to the files host');
  assert.ok(three.logs.some((l) => l.startsWith('read 4 deployed files')));
});

test('a month over 256 KB stops the run and names the language and month', async () => {
  const pieces = {};
  for (let d = 1; d <= 31; d++) {
    pieces[`ta${d}`] = piece(`2027-01-${String(d).padStart(2, '0')}`, 'approved', {
      lang: 'ta', title: 'அமைதி காக்கும் தேவன்', reflection: 'அமைதி '.repeat(480), prayer: 'ஜெபம் '.repeat(130) });
  }
  const outDir = join(await mkdtemp(join(tmpdir(), 'manna-')), 'site');
  await assert.rejects(run({
    env: { GOOGLE_OAUTH_ACCESS_TOKEN: 'tok123', MANNA_SIGNING_KEY: priv, MANNA_FILES_SITE: 'leafline-files' },
    fetchFn: fakeFetch([], new Map(), { pieces, audit: {} }), outDir, now: NOW, log: () => {},
  }), (e) => /language ta, 2027-01/.test(e.message) && e.message.includes(String(MAX_BYTES)));
  await assert.rejects(readdir(outDir), /ENOENT/); // nothing written
});
