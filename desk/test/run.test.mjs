import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run, publicId, FILES_SITE_CONFIG } from '../publish/run.mjs';
import { verifyEnvelope } from '../publish/build.mjs';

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
    submitted: piece('2027-01-29', 'submitted'),
    draft: piece('2027-01-29', 'draft'),
    withdrawnNew: piece('2027-01-20', 'withdrawn'),
    withdrawnOld: piece('2026-10-01', 'withdrawn'),
  },
  audit: {
    a1: { pieceId: 'deletedRecent', from: 'withdrawn', to: 'deleted', by: 'adm', at: NOW.getTime() - 86400000, rev: 1 },
    a2: { pieceId: 'deletedLongAgo', from: 'withdrawn', to: 'deleted', by: 'adm', at: NOW.getTime() - 90 * 86400000, rev: 1 },
  },
};

function fakeFetch(calls) {
  return async (url, init) => {
    calls.push({ url, init });
    const q = JSON.parse(init.body).structuredQuery;
    const coll = q.from[0].collectionId;
    const { fieldPath } = q.where.fieldFilter.field;
    const want = q.where.fieldFilter.value.stringValue;
    const rows = Object.entries(DB[coll]).filter(([, d]) => d[fieldPath] === want).map(([id, d]) => doc(coll, id, d));
    return { ok: true, status: 200, json: async () => [{ readTime: 'x' }, ...rows] };
  };
}

async function publish(extraEnv = {}) {
  const outDir = join(await mkdtemp(join(tmpdir(), 'manna-')), 'site');
  const calls = [];
  const logs = [];
  const result = await run({
    env: { GOOGLE_OAUTH_ACCESS_TOKEN: 'tok123', MANNA_SIGNING_KEY: priv, ...extraEnv },
    fetchFn: fakeFetch(calls), outDir, now: NOW, log: (m) => logs.push(m),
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

test('withdrawn ids are listed within the cache window; deleted ones under every language', async () => {
  const { outDir } = await publish();
  const idx = verifyEnvelope(await readFile(join(outDir, 'public/manna/en/index.json'), 'utf8'), pub);
  assert.deepEqual(idx.withdrawn, ['en-deletedRecent', 'en-withdrawnNew']);
  const ta = verifyEnvelope(await readFile(join(outDir, 'public/manna/ta/index.json'), 'utf8'), pub);
  assert.deepEqual(ta.withdrawn, ['ta-deletedRecent']);
  const all = (await Promise.all((await walk(outDir)).map((f) => readFile(f, 'utf8')))).join('\n');
  for (const gone of ['withdrawnOld', 'deletedLongAgo', 'halfApproved', 'sameReviewer', 'submitted', 'draft']) {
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
  assert.deepEqual(cfg, FILES_SITE_CONFIG);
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
    env: { GOOGLE_OAUTH_ACCESS_TOKEN: 'tok123', MANNA_SIGNING_KEY: priv },
    fetchFn: async () => ({ ok: false, status: 403, json: async () => ({}) }), outDir, now: NOW, log: () => {},
  }), /HTTP 403/);
});
