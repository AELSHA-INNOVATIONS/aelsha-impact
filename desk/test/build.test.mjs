import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { buildFiles, buildPayloads, verifyEnvelope, MAX_BYTES, TooBigError } from '../publish/build.mjs';
import { LANGS } from '../web/js/format.js';

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const priv = privateKey.export({ type: 'pkcs8', format: 'pem' });
const pub = publicKey.export({ type: 'spki', format: 'pem' });
const words = (n) => Array.from({ length: n }, () => 'grace').join(' ');
const piece = (id, date, over = {}) => ({
  id, rev: 1, lang: 'en', cadence: 'daily', date, title: 'Peace that stands guard', verse: 'PHP 4:6-7',
  reflection: words(250), prayer: words(40), thought: 'Worry knocks; peace answers.',
  author: { id: 'a17x', name: 'Pr. A', email: 'secret@example.org', uid: 'firebaseUid' },
  status: 'approved', authorUid: 'writerUid', approvals: { editor: 'edUid', doctrine: 'docUid' }, updatedAt: Date.parse('2027-01-10T08:00:00Z'), ...over,
});
const opts = { now: new Date('2027-01-30T06:00:00Z'), keyId: 'k1', privateKeyPem: priv };

test('files are signed and verify with the public key', () => {
  const { files } = buildFiles([piece('en-2027-01-25-w', '2027-01-25')], opts);
  const month = verifyEnvelope(files.get('manna/en/2027-01.json'), pub);
  assert.equal(month.entries.length, 1);
  assert.deepEqual(verifyEnvelope(files.get('manna/en/index.json'), pub).months, ['2027-01']);
});

test('a tampered payload fails verification', () => {
  const { files } = buildFiles([piece('en-2027-01-25-w', '2027-01-25')], opts);
  const env = JSON.parse(files.get('manna/en/2027-01.json'));
  env.payload = env.payload.replace('Peace', 'Panic');
  assert.equal(verifyEnvelope(JSON.stringify(env), pub), null);
});

test('only up to two days ahead is published', () => {
  const { files } = buildFiles([piece('en-2027-02-01-w', '2027-02-01'), piece('en-2027-02-02-w', '2027-02-02')], opts);
  const feb = verifyEnvelope(files.get('manna/en/2027-02.json'), pub);
  assert.deepEqual(feb.entries.map((e) => e.id), ['en-2027-02-01-w']);
});

test('more verses go out in the writer\'s order; an empty list is left out', () => {
  const { files } = buildFiles([
    piece('en-2027-01-25-w', '2027-01-25', { more: ['ROM 8:28', 'ISA 41:10-11'] }),
    piece('en-2027-01-26-w', '2027-01-26', { more: [] }),
  ], opts);
  const [a, b] = verifyEnvelope(files.get('manna/en/2027-01.json'), pub).entries;
  assert.deepEqual(a.more, ['ROM 8:28', 'ISA 41:10-11']);
  assert.equal('more' in b, false);
});

test('no email or uid ever leaves the Desk', () => {
  const { files } = buildFiles([piece('en-2027-01-25-w', '2027-01-25')], opts);
  const text = files.get('manna/en/2027-01.json');
  assert.ok(!text.includes('secret@example.org'));
  assert.ok(!text.includes('firebaseUid'));
});

test('invalid pieces are skipped and reported; withdrawn ids are listed and left out', () => {
  const { files, skipped } = buildFiles([
    piece('en-2027-01-20-w', '2027-01-20', { reflection: 'too short' }),
    piece('en-2027-01-27-w', '2027-01-27'),
  ], { ...opts, withdrawn: ['en-2027-01-27-w'] });
  assert.equal(skipped[0].id, 'en-2027-01-20-w');
  assert.equal(files.has('manna/en/2027-01.json'), false);
  assert.deepEqual(verifyEnvelope(files.get('manna/en/index.json'), pub).withdrawn, ['en-2027-01-27-w']);
});

const payloadOf = (text) => JSON.parse(text).payload;

test('the publisher itself requires approved status and two different approvers, neither the author', () => {
  const { files, skipped } = buildFiles([
    piece('en-ok', '2027-01-04'),
    piece('en-draft', '2027-01-05', { status: 'submitted' }),
    piece('en-half', '2027-01-06', { approvals: { editor: 'edUid', doctrine: null } }),
    piece('en-same', '2027-01-07', { approvals: { editor: 'edUid', doctrine: 'edUid' } }),
    piece('en-own', '2027-01-08', { approvals: { editor: 'writerUid', doctrine: 'docUid' } }),
    piece('en-own2', '2027-01-09', { approvals: { editor: 'edUid', doctrine: 'writerUid' } }),
    piece('en-noauthor', '2027-01-11', { authorUid: '' }),
  ], opts);
  assert.deepEqual(verifyEnvelope(files.get('manna/en/2027-01.json'), pub).entries.map((e) => e.id), ['en-ok']);
  assert.deepEqual(skipped.map((x) => x.id), ['en-draft', 'en-half', 'en-same', 'en-own', 'en-own2', 'en-noauthor']);
  assert.ok(skipped.every((x) => x.problems[0].startsWith('approval:')));
});

test('withdrawn ids from Firestore auto-ids are listed per language', () => {
  const { files } = buildFiles([piece('en-Ab12', '2027-01-04'), piece('ta-Zz9', '2027-01-04', { lang: 'ta', reflection: 'அமைதி '.repeat(300), prayer: 'ஜெபம் '.repeat(40) })], {
    ...opts, withdrawn: [{ id: 'en-Q1w2E3', lang: 'en', at: 5, month: '2027-01' }, { id: 'ta-Q1w2E3', lang: 'ta', at: 5 }, 'en-legacyId'],
  });
  assert.deepEqual(verifyEnvelope(files.get('manna/en/index.json'), pub).withdrawn, ['en-Q1w2E3', 'en-legacyId']);
  assert.deepEqual(verifyEnvelope(files.get('manna/ta/index.json'), pub).withdrawn, ['ta-Q1w2E3']);
});

test('generated comes from the content, so two runs give identical payloads', () => {
  const pieces = [piece('en-a', '2027-01-04'), piece('en-b', '2027-01-11', { updatedAt: Date.parse('2027-01-12T09:30:00Z') })];
  const one = buildFiles(pieces, opts).files;
  const two = buildFiles(pieces, { ...opts, now: new Date('2027-01-30T18:00:00Z') }).files;
  assert.deepEqual([...one.keys()], [...two.keys()]);
  for (const [path, text] of one) assert.equal(payloadOf(two.get(path)), payloadOf(text), path);
  const month = verifyEnvelope(one.get('manna/en/2027-01.json'), pub);
  assert.equal(month.generated, '2027-01-12T09:30:00.000Z');
  const idx = buildFiles(pieces, { ...opts, withdrawn: [{ id: 'en-c', lang: 'en', at: Date.parse('2027-01-20T00:00:00Z'), month: '2027-02' }] }).files;
  assert.equal(verifyEnvelope(idx.get('manna/en/index.json'), pub).generated, '2027-01-20T00:00:00.000Z');
  assert.equal(verifyEnvelope(idx.get('manna/en/2027-01.json'), pub).generated, '2027-01-12T09:30:00.000Z');
});

test('an unchanged file keeps the deployed bytes, signature included', () => {
  const pieces = [piece('en-a', '2027-01-04')];
  const first = buildFiles(pieces, opts).files;
  const again = buildFiles(pieces, { ...opts, previous: first }).files;
  for (const [path, text] of first) assert.equal(again.get(path), text, path);
  // A file signed with another key, or tampered, is not reused.
  const other = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' });
  const foreign = buildFiles(pieces, { ...opts, privateKeyPem: other }).files;
  const resigned = buildFiles(pieces, { ...opts, previous: foreign }).files;
  assert.notEqual(resigned.get('manna/en/2027-01.json'), foreign.get('manna/en/2027-01.json'));
  assert.ok(verifyEnvelope(resigned.get('manna/en/2027-01.json'), pub));
});

test('a changed file never goes back in time, even when a piece leaves the month', () => {
  const a = piece('en-a', '2027-01-04', { updatedAt: Date.parse('2027-01-02T00:00:00Z') });
  const b = piece('en-b', '2027-01-11', { updatedAt: Date.parse('2027-01-09T00:00:00Z') });
  const before = buildFiles([a, b], opts).files;
  const after = buildFiles([a], { ...opts, previous: before }).files; // b went back for edits
  const m = verifyEnvelope(after.get('manna/en/2027-01.json'), pub);
  assert.deepEqual(m.entries.map((e) => e.id), ['en-a']);
  assert.equal(m.generated, '2027-01-09T00:00:01.000Z');
  // and the next run over the same state is stable
  const next = buildFiles([a], { ...opts, previous: after }).files;
  assert.equal(next.get('manna/en/2027-01.json'), after.get('manna/en/2027-01.json'));
});

test('a month over 256 KB fails the run, naming the language and month', () => {
  const ta = (date, cadence = 'daily') => piece(`ta-${cadence}${date}`, date, {
    lang: 'ta', cadence, title: 'அமைதி காக்கும் தேவன்', reflection: 'அமைதி '.repeat(480), prayer: 'ஜெபம் '.repeat(130),
    thought: 'கவலை தட்டுகிறது; சமாதானம் பதில் சொல்கிறது.', series: 'நம்பிக்கையின் சங்கீதங்கள்',
  });
  const days = Array.from({ length: 31 }, (_, i) => ta(`2027-01-${String(i + 1).padStart(2, '0')}`));
  const weeks = ['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25'].map((d) => ta(d, 'weekly'));
  assert.equal(buildPayloads([...days, ...weeks], opts).skipped.length, 0);
  assert.throws(() => buildFiles([...days, ...weeks], opts), (e) => e instanceof TooBigError
    && e.code === 'MANNA_TOO_BIG' && /language ta, 2027-01/.test(e.message) && e.message.includes(String(MAX_BYTES)));
  // a normal month is well under the limit
  const { files } = buildFiles(weeks, opts);
  assert.ok(Buffer.byteLength(files.get('manna/ta/2027-01.json')) < MAX_BYTES);
});

test('a piece or withdrawal dated in the future never moves generated past now', () => {
  const now = new Date('2027-01-20T00:00:00Z');
  const p = piece('en-2027-01-18-d', '2027-01-18', { updatedAt: Date.parse('2100-01-01T00:00:00Z') });
  const { payloads } = buildPayloads([p], { now, withdrawn: [{ id: 'en-x', lang: 'en', at: 9e15 }] });
  for (const f of payloads.values()) assert.ok(f.stamp <= now.getTime(), `${f.lang} ${f.month} stamp ${f.stamp}`);
});

test('every language has an index, even before its first piece', () => {
  const { payloads } = buildPayloads([], { now: new Date('2027-01-20T00:00:00Z') });
  for (const lang of LANGS) {
    const f = payloads.get(`manna/${lang}/index.json`);
    assert.ok(f, lang);
    assert.deepEqual(f.tail.months, []);
  }
});
