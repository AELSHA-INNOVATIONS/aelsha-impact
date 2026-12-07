import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { buildFiles, verifyEnvelope } from '../publish/build.mjs';

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const priv = privateKey.export({ type: 'pkcs8', format: 'pem' });
const pub = publicKey.export({ type: 'spki', format: 'pem' });
const words = (n) => Array.from({ length: n }, () => 'grace').join(' ');
const piece = (id, date, over = {}) => ({
  id, rev: 1, lang: 'en', cadence: 'weekly', date, title: 'Peace that stands guard', verse: 'PHP 4:6-7',
  reflection: words(250), prayer: words(40), thought: 'Worry knocks; peace answers.',
  author: { id: 'a17x', name: 'Pr. A', email: 'secret@example.org', uid: 'firebaseUid' }, ...over,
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
