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
const UPDATED = '2027-01-29T10:00:00.123456Z';
const doc = (coll, id, data) => ({ document: { name: `projects/aelsha-manna/databases/(default)/documents/${coll}/${id}`, fields: enc(data).mapValue.fields, updateTime: UPDATED }, readTime: '2027-01-30T06:00:00Z' });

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
// onCommit(writes) may return a failed response (e.g. a precondition that no longer holds).
function fakeFetch(calls, deployed = new Map(), db = DB, commits = [], onCommit = () => null) {
  return async (url, init) => {
    calls.push({ url, init });
    if (url.startsWith(SITE)) {
      const text = deployed.get(url.slice(SITE.length + 1));
      return text ? { ok: true, status: 200, text: async () => text } : { ok: false, status: 404, text: async () => '' };
    }
    if (url.endsWith(':commit')) {
      const failed = onCommit(JSON.parse(init.body).writes);
      if (failed) return failed;
      commits.push(...JSON.parse(init.body).writes);
      return { ok: true, status: 200, json: async () => ({}) };
    }
    const q = JSON.parse(init.body).structuredQuery;
    const coll = q.from[0].collectionId;
    const fieldPath = q.where?.fieldFilter.field.fieldPath;
    const want = q.where?.fieldFilter.value.stringValue;
    const rows = Object.entries(db[coll] ?? {}).filter(([, d]) => !q.where || d[fieldPath] === want).map(([id, d]) => doc(coll, id, d));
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
  assert.equal(result.files, 12);
  const files = (await walk(outDir)).map((f) => f.slice(outDir.length + 1)).sort();
  const indexes = ['de', 'en', 'es', 'fr', 'ml', 'pt-BR', 'ru', 'ta', 'te', 'zh-Hans'].map((l) => `public/manna/${l}/index.json`);
  assert.deepEqual(files, ['firebase.json', 'public/index.html', 'public/manna/en/2027-01.json', 'public/manna/ta/2027-01.json', ...indexes].sort());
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
  assert.ok(text.includes('built 12 files'));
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
  assert.equal(files.length, 12);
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
  assert.equal(gets.length, 12);
  assert.ok(gets.every((c) => !c.init.headers), 'nothing identifying is sent to the files host');
  assert.ok(three.logs.some((l) => l.startsWith('read 12 deployed files')));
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

// ---- writer profiles (ADR 0051) ----------------------------------------------
const LIVE = { name: 'Anitha Joseph', title: 'sis', role: 'Pastor', ministry: 'Bethel Church', country: 'IN', verse: 'JHN 3:30', bios: { en: 'I came to faith at nineteen.' }, colour: 3 };
const PROFILE_DB = () => ({
  pieces: {
    byLive: piece('2027-01-25', 'approved', { authorUid: 'uidLive', author: { id: 'live1234', name: 'Old Name', place: 'Madurai' } }),
    byGone: piece('2027-01-26', 'approved', { authorUid: 'uidGone', author: { id: 'gone1234', name: 'Gone Writer' } }),
    byAnon: piece('2027-01-27', 'approved', { authorUid: 'uidAnon', author: { id: 'anon1234', name: 'Anon Writer' } }),
    byAnonTa: piece('2027-01-27', 'approved', { lang: 'ta', reflection: 'அ'.repeat(1500), prayer: 'அ'.repeat(200), authorUid: 'uidAnon', author: { id: 'anon1234', name: 'Anon Writer' } }),
  },
  audit: {},
  profiles: {
    uidLive: { authorId: 'live1234', live: LIVE, approved: { by: 'ed1', at: Date.parse('2027-01-02T00:00:00Z') }, consent: { at: 1, policy: '2026-12-08', adult: true } },
    uidGone: { authorId: 'gone1234', live: { ...LIVE, name: 'Gone Writer' }, draft: { ...LIVE, name: 'Gone Writer' }, consent: { at: 1, policy: '2026-12-08', adult: true },
      review: { state: 'none', notes: [], at: 1 }, place: 'Chennai', removal: { at: Date.parse('2027-01-20T00:00:00Z'), by: 'writer' } },
    uidAnon: { authorId: 'anon1234', name: 'Anon Writer', removal: { at: Date.parse('2027-01-21T00:00:00Z'), pieces: 'anon', by: 'writer' } },
    uidDone: { authorId: 'done1234', removal: { at: 1, pieces: 'anon', by: 'writer', done: NOW.getTime() - 86400000 } },
  },
});

async function publishProfiles(db = PROFILE_DB(), onCommit = undefined) {
  const outDir = join(await mkdtemp(join(tmpdir(), 'manna-')), 'site');
  const calls = [];
  const commits = [];
  const logs = [];
  await run({
    env: { GOOGLE_OAUTH_ACCESS_TOKEN: 'tok123', MANNA_SIGNING_KEY: priv, MANNA_FILES_SITE: 'leafline-files' },
    fetchFn: fakeFetch(calls, new Map(), db, commits, onCommit), outDir, now: NOW, log: (m) => logs.push(m),
  });
  return { outDir, calls, commits, logs };
}

test('profiles are read; authors.json lists the live writer; the removed and anonymous ones are withdrawn authors', async () => {
  const { outDir, logs } = await publishProfiles();
  const authors = verifyEnvelope(await readFile(join(outDir, 'public/manna/en/authors.json'), 'utf8'), pub);
  assert.deepEqual(authors.authors.map((a) => a.id), ['live1234']);
  const month = verifyEnvelope(await readFile(join(outDir, 'public/manna/en/2027-01.json'), 'utf8'), pub);
  assert.deepEqual(month.entries.map((e) => [e.id, e.author]), [
    ['en-byLive', { id: 'live1234', name: 'Anitha Joseph', role: 'Pastor', ministry: 'Bethel Church' }],
    ['en-byAnon', { id: 'anon', name: 'A Manna writer' }],
  ]);
  const idx = verifyEnvelope(await readFile(join(outDir, 'public/manna/en/index.json'), 'utf8'), pub);
  assert.equal(idx.authorsRev, authors.generated);
  assert.deepEqual(idx.withdrawnAuthors, ['anon1234', 'done1234', 'gone1234']);
  assert.deepEqual(idx.withdrawn, ['en-byGone']);
  const all = (await Promise.all((await walk(outDir)).map((f) => readFile(f, 'utf8')))).join('\n');
  for (const gone of ['Gone Writer', 'Anon Writer', 'Madurai', 'Chennai', 'uidLive']) assert.ok(!all.includes(gone), gone);
  assert.ok(!logs.join('\n').includes('uid'), 'no uid in the logs');
  assert.ok(logs.includes('removal of gone1234: 1 pieces withdrawn, 0 made anonymous'));
  assert.ok(logs.includes('removal of anon1234: 0 pieces withdrawn, 2 made anonymous'));
});

test('removal: pieces withdrawn or made anonymous, then the profile keeps only authorId and removal.done, with an audit record', async () => {
  const { commits, calls } = await publishProfiles();
  const root = 'projects/aelsha-manna/databases/(default)/documents';
  assert.ok(calls.some((c) => c.url.endsWith('/documents:commit') && c.init.headers.Authorization === 'Bearer tok123'));
  const byName = Object.fromEntries(commits.map((w) => [w.update.name, w]));
  const gonePiece = byName[`${root}/pieces/byGone`];
  assert.deepEqual(gonePiece.updateMask.fieldPaths, ['status', 'updatedAt', 'author']);
  assert.equal(gonePiece.update.fields.status.stringValue, 'withdrawn');
  assert.equal(gonePiece.update.fields.updatedAt.integerValue, String(Date.parse('2027-01-20T00:00:00Z')));
  assert.equal(byName[`${root}/pieces/byAnonTa`].update.fields.author.mapValue.fields.name.stringValue, 'ஒரு மன்னா எழுத்தாளர்');
  assert.deepEqual(byName[`${root}/pieces/byAnon`].updateMask.fieldPaths, ['author']);
  assert.equal(byName[`${root}/pieces/byLive`], undefined);
  const prof = byName[`${root}/profiles/uidGone`];
  assert.deepEqual(prof.updateMask.fieldPaths, ['draft', 'live', 'consent', 'review', 'approved', 'takedown', 'name', 'role', 'ministry', 'place', 'removal.done']);
  assert.deepEqual(prof.currentDocument, { updateTime: UPDATED }, 'erases only the profile as it was read');
  assert.deepEqual(Object.keys(prof.update.fields), ['removal']);
  assert.equal(prof.update.fields.removal.mapValue.fields.done.integerValue, String(NOW.getTime()));
  const audit = commits.find((w) => w.update.name.startsWith(`${root}/profiles/uidGone/audit/`));
  assert.deepEqual(audit.currentDocument, { exists: false });
  assert.deepEqual(audit.update.fields.fields.arrayValue.values.map((v) => v.stringValue), ['draft', 'live', 'consent', 'review', 'place']);
  assert.ok(byName[`${root}/profiles/uidAnon`]);
  assert.equal(byName[`${root}/profiles/uidDone`], undefined, 'a finished removal is not redone');
  assert.equal(byName[`${root}/profiles/uidLive`], undefined);
});

test('the next run after a removal gives the same files and writes nothing', async () => {
  const db = PROFILE_DB();
  const first = await publishProfiles(db);
  // apply the first run's writes to the fake database
  const after = PROFILE_DB();
  after.pieces.byGone = { ...after.pieces.byGone, status: 'withdrawn', updatedAt: Date.parse('2027-01-20T00:00:00Z'), author: { id: 'anon', name: 'A Manna writer' } };
  after.pieces.byAnon.author = { id: 'anon', name: 'A Manna writer' };
  after.pieces.byAnonTa.author = { id: 'anon', name: 'ஒரு மன்னா எழுத்தாளர்' };
  after.profiles.uidGone = { authorId: 'gone1234', removal: { ...after.profiles.uidGone.removal, done: NOW.getTime() } };
  after.profiles.uidAnon = { authorId: 'anon1234', removal: { ...after.profiles.uidAnon.removal, done: NOW.getTime() } };
  const second = await publishProfiles(after);
  assert.equal(second.commits.length, 0);
  for (const f of (await walk(join(first.outDir, 'public/manna'))).map((x) => x.slice(first.outDir.length + 1))) {
    assert.equal(JSON.parse(await readFile(join(second.outDir, f), 'utf8')).payload, JSON.parse(await readFile(join(first.outDir, f), 'utf8')).payload, f);
  }
});

test('a finished removal also deletes a take-down', async () => {
  const db = PROFILE_DB();
  db.profiles.uidGone.takedown = { at: Date.parse('2027-01-19T00:00:00Z'), by: 'adm', reason: 'Asked by the church', pieces: 'keep' };
  const { commits } = await publishProfiles(db);
  const prof = commits.find((w) => w.update.name.endsWith('/profiles/uidGone'));
  assert.ok(prof.updateMask.fieldPaths.includes('takedown'));
  assert.ok(!('takedown' in prof.update.fields));
  const audit = commits.find((w) => w.update.name.includes('/profiles/uidGone/audit/'));
  assert.ok(audit.update.fields.fields.arrayValue.values.some((v) => v.stringValue === 'takedown'));
});

test('a removal cancelled after the read wins: none of that writer\'s writes are committed, others still are', async () => {
  // The writer cancels between the publisher's read and its commit, so the profile's
  // updateTime no longer matches and Firestore refuses the whole commit for that writer.
  const onCommit = (writes) => (writes.some((w) => w.currentDocument?.updateTime && w.update.name.endsWith('/profiles/uidGone'))
    ? { ok: false, status: 400, json: async () => ({ error: { status: 'FAILED_PRECONDITION' } }) } : null);
  const { commits, logs } = await publishProfiles(PROFILE_DB(), onCommit);
  assert.ok(!commits.some((w) => w.update.name.endsWith('/pieces/byGone')), 'the piece is not withdrawn');
  assert.ok(!commits.some((w) => w.update.name.includes('/profiles/uidGone')), 'the profile is not erased');
  assert.ok(commits.some((w) => w.update.name.endsWith('/profiles/uidAnon')), 'other removals finish');
  assert.ok(logs.some((l) => /gone1234.*changed/.test(l)), logs.join('\n'));
});

test('a writer-set removal time is clamped to now when it becomes a piece updatedAt', async () => {
  const db = PROFILE_DB();
  db.profiles.uidGone.removal.at = 9e15; // far future, still a valid integer
  const { commits, outDir } = await publishProfiles(db);
  const w = commits.find((x) => x.update.name.endsWith('/pieces/byGone'));
  assert.ok(Number(w.update.fields.updatedAt.integerValue) <= NOW.getTime());
  const idx = verifyEnvelope(await readFile(join(outDir, 'public/manna/en/index.json'), 'utf8'), pub);
  assert.ok(Date.parse(idx.generated) <= NOW.getTime());
});

test('authorIds claims are read: a profile squatting a claimed id gets no entry and its pieces show anonymously', async () => {
  const db = PROFILE_DB();
  db.authorIds = { live1234: { uid: 'uidLive' } };
  db.profiles.uidSquat = { authorId: 'live1234', live: { ...LIVE, name: 'Impostor' }, approved: { by: 'ed1', at: 1 } };
  db.pieces.bySquat = piece('2027-01-24', 'approved', { authorUid: 'uidSquat', author: { id: 'live1234', name: 'Impostor' } });
  const { outDir } = await publishProfiles(db);
  const authors = verifyEnvelope(await readFile(join(outDir, 'public/manna/en/authors.json'), 'utf8'), pub);
  assert.deepEqual(authors.authors.map((a) => [a.id, a.name]), [['live1234', 'Anitha Joseph']]);
  const month = verifyEnvelope(await readFile(join(outDir, 'public/manna/en/2027-01.json'), 'utf8'), pub);
  assert.deepEqual(month.entries.find((e) => e.id === 'en-bySquat').author, { id: 'anon', name: 'A Manna writer' });
});
