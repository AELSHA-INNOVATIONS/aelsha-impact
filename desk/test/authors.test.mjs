// authors.json, author snapshots, removal and take-down in the signed files (ADR 0051).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { buildFiles, authorStates, verifyEnvelope, TooBigError, MAX_BYTES } from '../publish/build.mjs';
import { ANON_NAME, validateAuthorEntry } from '../web/js/format.js';

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const priv = privateKey.export({ type: 'pkcs8', format: 'pem' });
const pub = publicKey.export({ type: 'spki', format: 'pem' });
const NOW = new Date('2027-01-30T06:00:00Z');
const opts = { now: NOW, keyId: 'k1', privateKeyPem: priv };
const T = (iso) => Date.parse(iso);
const words = (n) => Array.from({ length: n }, () => 'grace').join(' ');
const TA = { reflection: 'அமைதி '.repeat(300), prayer: 'ஜெபம் '.repeat(40) };

const piece = (id, date, authorUid, over = {}) => ({
  id, rev: 1, lang: 'en', cadence: 'daily', date, title: 'Peace that stands guard', verse: 'PHP 4:6-7',
  reflection: words(250), prayer: words(40), thought: 'Worry knocks; peace answers.',
  author: { id: 'stale0', name: 'Old Snapshot', place: 'Madurai, India' },
  status: 'approved', authorUid, approvals: { editor: 'edUid', doctrine: 'docUid' }, updatedAt: T('2027-01-10T08:00:00Z'), ...over,
});
const live = (over = {}) => ({
  name: 'Anitha Joseph', title: 'sis', role: 'Pastor', ministry: 'Bethel Church', country: 'IN', verse: 'JHN 3:30',
  bios: { en: 'I came to faith at nineteen.', ta: 'நான் பத்தொன்பது வயதில் விசுவாசத்திற்கு வந்தேன்.' }, colour: 3, ...over,
});
const profile = (uid, authorId, over = {}) => ({
  uid, authorId, live: live(), approved: { by: 'edUid', at: T('2027-01-05T00:00:00Z') },
  consent: { at: 1, policy: '2026-12-08', adult: true }, ...over,
});
const read = (files, path) => verifyEnvelope(files.get(path), pub);

const PIECES = [
  piece('en-1', '2027-01-04', 'uA'),
  piece('ta-1', '2027-01-05', 'uA', { lang: 'ta', ...TA }),
  piece('en-2', '2027-01-06', 'uB'),
];
const PROFILES = [
  profile('uA', 'zeta1234'),
  profile('uB', 'alpha123', { live: live({ name: 'Ravi K', title: null, role: '', ministry: null, country: null, verse: null, bios: {}, colour: 0 }) }),
];

test('authors.json per language: signed, sorted by id, bio in that language only, empty fields left out', () => {
  const { files } = buildFiles(PIECES, { ...opts, profiles: PROFILES });
  const en = read(files, 'manna/en/authors.json');
  assert.deepEqual(Object.keys(en), ['format', 'lang', 'generated', 'authors']);
  assert.equal(en.lang, 'en');
  assert.deepEqual(en.authors, [
    { id: 'alpha123', name: 'Ravi K', colour: 0, writesIn: ['en'] },
    { id: 'zeta1234', name: 'Anitha Joseph', title: 'sis', role: 'Pastor', ministry: 'Bethel Church', country: 'IN', verse: 'JHN 3:30', bio: 'I came to faith at nineteen.', colour: 3, writesIn: ['en', 'ta'] },
  ]);
  for (const e of en.authors) assert.deepEqual(validateAuthorEntry(e, 'en'), []);
  const ta = read(files, 'manna/ta/authors.json');
  assert.deepEqual(ta.authors.map((a) => [a.id, a.bio, a.writesIn]), [['zeta1234', 'நான் பத்தொன்பது வயதில் விசுவாசத்திற்கு வந்தேன்.', ['en', 'ta']]]);
  // index.json points at it; generated is the newest change the file reflects
  assert.equal(read(files, 'manna/en/index.json').authorsRev, en.generated);
  assert.equal(read(files, 'manna/ta/index.json').authorsRev, ta.generated);
  assert.deepEqual(read(files, 'manna/en/index.json').withdrawnAuthors, []);
  assert.equal(en.generated, '2027-01-10T08:00:00.000Z');
});

test('the author line is rebuilt from the live profile: id, name, role, ministry; never title, country or place', () => {
  const { files } = buildFiles(PIECES, { ...opts, profiles: PROFILES });
  const month = read(files, 'manna/en/2027-01.json');
  assert.deepEqual(month.entries.map((e) => e.author), [
    { id: 'zeta1234', name: 'Anitha Joseph', role: 'Pastor', ministry: 'Bethel Church' },
    { id: 'alpha123', name: 'Ravi K' },
  ]);
  assert.ok(!files.get('manna/en/2027-01.json').includes('Madurai'));
});

test('a legacy flat profile gives the snapshot but no authors.json entry; no profile keeps the stored line without place', () => {
  const { files } = buildFiles([
    piece('en-1', '2027-01-04', 'uLegacy'),
    piece('en-2', '2027-01-05', 'uNone', { author: { id: 'none1234', name: 'Pr. N', place: 'Chennai' } }),
  ], { ...opts, profiles: [{ uid: 'uLegacy', authorId: 'legacy12', name: 'Pr. L', role: 'Pastor', place: 'Madurai' }] });
  assert.deepEqual(read(files, 'manna/en/2027-01.json').entries.map((e) => e.author), [
    { id: 'legacy12', name: 'Pr. L', role: 'Pastor' }, { id: 'none1234', name: 'Pr. N' }]);
  assert.equal(files.has('manna/en/authors.json'), false);
  const idx = read(files, 'manna/en/index.json');
  assert.equal('authorsRev' in idx, false);
});

test('an invalid live profile, a duplicate id or a reserved id gets no entry and is reported', () => {
  const { files, authorProblems } = buildFiles([
    piece('en-1', '2027-01-04', 'uBad'), piece('en-2', '2027-01-05', 'uD1'), piece('en-3', '2027-01-06', 'uD2'),
    piece('en-4', '2027-01-07', 'uTeam'), piece('en-5', '2027-01-08', 'uOk'),
  ], { ...opts, profiles: [
    profile('uBad', 'bad12345', { live: live({ ministry: 'see www.bethel.org' }), name: 'Legacy Name' }),
    profile('uD1', 'dupe1234'), profile('uD2', 'dupe1234'), profile('uTeam', 'aelsha'), profile('uOk', 'okay1234'),
  ] });
  assert.deepEqual(read(files, 'manna/en/authors.json').authors.map((a) => a.id), ['okay1234']);
  assert.ok(authorProblems.some((p) => p.id === 'bad12345' && /live\.ministry: no web/.test(p.problems.join())));
  assert.ok(authorProblems.some((p) => p.id === 'dupe1234'));
  assert.ok(!JSON.stringify(authorProblems).includes('uBad'), 'never the uid');
  const authors = read(files, 'manna/en/2027-01.json').entries.map((e) => e.author.name);
  assert.equal(authors[0], 'Legacy Name'); // falls back to the legacy line
});

test('writesIn counts only published pieces (not ones held back or invalid)', () => {
  const { files } = buildFiles([
    piece('en-1', '2027-01-04', 'uA'),
    piece('ta-late', '2027-02-20', 'uA', { lang: 'ta', ...TA }),
    piece('es-bad', '2027-01-04', 'uA', { lang: 'es', reflection: 'short' }),
  ], { ...opts, profiles: [profile('uA', 'zeta1234')] });
  assert.deepEqual(read(files, 'manna/en/authors.json').authors[0].writesIn, ['en']);
  assert.equal(files.has('manna/ta/authors.json'), false);
});

test('unchanged authors keep the deployed bytes; two runs give the same payload', () => {
  const one = buildFiles(PIECES, { ...opts, profiles: PROFILES }).files;
  const two = buildFiles(PIECES, { ...opts, now: new Date('2027-01-30T18:00:00Z'), profiles: PROFILES }).files;
  assert.equal(JSON.parse(two.get('manna/en/authors.json')).payload, JSON.parse(one.get('manna/en/authors.json')).payload);
  const again = buildFiles(PIECES, { ...opts, profiles: PROFILES, previous: one }).files;
  for (const [path, text] of one) assert.equal(again.get(path), text, path);
});

test('a changed entry always gets a newer generated, and authorsRev follows it', () => {
  const one = buildFiles(PIECES, { ...opts, profiles: PROFILES }).files;
  // a writesIn change with no newer approval
  const fewer = buildFiles(PIECES.filter((p) => p.id !== 'ta-1'), { ...opts, profiles: PROFILES, previous: one }).files;
  const a = read(fewer, 'manna/en/authors.json');
  assert.deepEqual(a.authors[1].writesIn, ['en']);
  assert.equal(a.generated, '2027-01-10T08:00:01.000Z');
  assert.equal(read(fewer, 'manna/en/index.json').authorsRev, a.generated);
  assert.ok(Date.parse(read(fewer, 'manna/en/index.json').generated) >= Date.parse(a.generated));
});

test('removal with withdraw: pieces leave the months, the writer leaves authors.json and is listed as withdrawn', () => {
  const before = buildFiles(PIECES, { ...opts, profiles: PROFILES }).files;
  const removed = [{ ...PROFILES[0], removal: { at: T('2027-01-20T00:00:00Z'), pieces: 'withdraw', by: 'writer' } }, PROFILES[1]];
  const { files } = buildFiles(PIECES, { ...opts, profiles: removed, previous: before });
  const en = read(files, 'manna/en/2027-01.json');
  assert.deepEqual(en.entries.map((e) => e.id), ['en-2']);
  assert.equal(en.generated, '2027-01-20T00:00:00.000Z');
  assert.equal(files.has('manna/ta/2027-01.json'), false);
  assert.deepEqual(read(files, 'manna/en/authors.json').authors.map((a) => a.id), ['alpha123']);
  const idx = read(files, 'manna/en/index.json');
  assert.deepEqual(idx.withdrawn, ['en-1']);
  assert.deepEqual(idx.withdrawnAuthors, ['zeta1234']);
  const taIdx = read(files, 'manna/ta/index.json');
  assert.deepEqual(taIdx.withdrawn, ['ta-1']);
  assert.deepEqual(taIdx.withdrawnAuthors, ['zeta1234']);
  assert.equal('authorsRev' in taIdx, false); // no writer left in Tamil: phones delete the cache
  assert.equal(files.has('manna/ta/authors.json'), false);
  for (const [, text] of files) assert.ok(!text.includes('Anitha'));
});

test('a missing or unknown removal choice means withdraw', () => {
  for (const pieces of [undefined, 'keep', 'later']) {
    const p = [{ ...PROFILES[0], removal: { at: T('2027-01-20T00:00:00Z'), by: 'admin', ...(pieces && { pieces }) } }];
    const { files } = buildFiles([PIECES[0]], { ...opts, profiles: p });
    assert.equal(files.has('manna/en/2027-01.json'), false, String(pieces));
    assert.deepEqual(read(files, 'manna/en/index.json').withdrawn, ['en-1']);
  }
});

test('removal with anon: snapshots become anonymous in each language, re-signed newer', () => {
  const before = buildFiles(PIECES, { ...opts, profiles: PROFILES }).files;
  const removed = [{ ...PROFILES[0], removal: { at: T('2027-01-21T00:00:00Z'), pieces: 'anon', by: 'writer', done: T('2027-01-22T00:00:00Z') } }];
  const { files } = buildFiles(PIECES.slice(0, 2), { ...opts, profiles: removed, previous: before });
  const en = read(files, 'manna/en/2027-01.json');
  assert.deepEqual(en.entries[0].author, { id: 'anon', name: ANON_NAME.en });
  assert.equal(en.generated, '2027-01-21T00:00:00.000Z');
  assert.deepEqual(read(files, 'manna/ta/2027-01.json').entries[0].author, { id: 'anon', name: 'ஒரு மன்னா எழுத்தாளர்' });
  assert.equal(files.has('manna/en/authors.json'), false);
  assert.deepEqual(read(files, 'manna/en/index.json').withdrawnAuthors, ['zeta1234']);
  // after processing the profile keeps only authorId and removal: still anonymous
  const done = [{ uid: 'uA', authorId: 'zeta1234', removal: removed[0].removal }];
  const later = buildFiles(PIECES.slice(0, 2), { ...opts, profiles: done, previous: files }).files;
  for (const [path, text] of files) assert.equal(later.get(path), text, path);
});

test('take-down: keep leaves the name line, withdraw removes the pieces; both leave authors.json', () => {
  const keep = [{ ...PROFILES[0], takedown: { at: T('2027-01-25T00:00:00Z'), by: 'adm', reason: 'Asked by the writer\'s church', pieces: 'keep' } }];
  const k = buildFiles(PIECES.slice(0, 1), { ...opts, profiles: keep }).files;
  assert.deepEqual(read(k, 'manna/en/2027-01.json').entries[0].author, { id: 'zeta1234', name: 'Anitha Joseph', role: 'Pastor', ministry: 'Bethel Church' });
  assert.equal(k.has('manna/en/authors.json'), false);
  assert.deepEqual(read(k, 'manna/en/index.json').withdrawnAuthors, ['zeta1234']);
  const w = buildFiles(PIECES.slice(0, 1), { ...opts, profiles: [{ ...keep[0], takedown: { ...keep[0].takedown, pieces: 'withdraw' } }] }).files;
  assert.equal(w.has('manna/en/2027-01.json'), false);
  assert.deepEqual(read(w, 'manna/en/index.json').withdrawn, ['en-1']);
});

test('withdrawnAuthors keeps a finished removal for 90 days', () => {
  const at = (days) => NOW.getTime() - days * 86400000;
  const states = authorStates([
    { uid: 'a', authorId: 'recent12', removal: { at: at(100), done: at(80), pieces: 'anon' } },
    { uid: 'b', authorId: 'oldone12', removal: { at: at(130), done: at(100), pieces: 'anon' } },
    { uid: 'c', authorId: 'pending1', removal: { at: 0, pieces: 'withdraw' } },
    { uid: 'd', authorId: 'takedown', takedown: { at: at(400), pieces: 'keep', reason: 'x', by: 'adm' } },
  ], { now: NOW });
  assert.deepEqual(states.withdrawnAuthors.map((w) => w.id), ['pending1', 'recent12', 'takedown']);
});

test('an authors.json over 256 KB fails the run, naming the language', () => {
  const pieces = [];
  const profiles = [];
  for (let i = 0; i < 130; i++) {
    const uid = `u${i}`;
    const d = new Date(Date.UTC(2026, 8, 1) + i * 86400000).toISOString().slice(0, 10);
    pieces.push(piece(`ta-${i}`, d, uid, { lang: 'ta', ...TA }));
    profiles.push(profile(uid, `writer${String(i).padStart(4, '0')}`, { live: live({ bios: { ta: 'த'.repeat(250).concat('\n', 'ம'.repeat(250), '\n', 'ப'.repeat(248)) } }) }));
  }
  assert.throws(() => buildFiles(pieces, { ...opts, profiles }), (e) => e instanceof TooBigError
    && /manna\/ta\/authors\.json \(language ta, authors\)/.test(e.message) && e.message.includes(String(MAX_BYTES)) && /bios/.test(e.message));
});

// ---- review findings: timestamps, unreviewed lines, authorId claims ----------------------
const generatedOk = (files) => {
  for (const [path, text] of files) {
    const g = Date.parse(verifyEnvelope(text, pub).generated);
    assert.ok(Number.isFinite(g) && g <= NOW.getTime(), `${path} generated ${g}`);
  }
};

test('writer-controlled profile times never throw and never push generated past now', () => {
  for (const bad of [1e300, Number.MAX_VALUE, -5, NaN, Infinity, '9999-12-31T00:00:00Z', 'garbage', T('2027-06-01T00:00:00Z')]) {
    const removal = [{ ...PROFILES[0], removal: { at: bad, pieces: 'anon', by: 'writer' } }, PROFILES[1]];
    generatedOk(buildFiles(PIECES, { ...opts, profiles: removal }).files);
    const approved = [{ ...PROFILES[0], approved: { by: 'edUid', at: bad } }, PROFILES[1]];
    generatedOk(buildFiles(PIECES, { ...opts, profiles: approved }).files);
    const takedown = [{ ...PROFILES[0], takedown: { at: bad, by: 'adm', reason: 'x', pieces: 'keep' } }];
    generatedOk(buildFiles(PIECES, { ...opts, profiles: takedown }).files);
    const done = [{ uid: 'uA', authorId: 'zeta1234', removal: { at: bad, done: bad, pieces: 'anon' } }];
    generatedOk(buildFiles(PIECES, { ...opts, profiles: done }).files);
    for (const w of authorStates(removal, { now: NOW }).withdrawnAuthors) assert.ok(w.at >= 0 && w.at <= NOW.getTime());
  }
});

test('a profile with neither a live page nor a legacy line publishes its pieces as anonymous, never the draft name', () => {
  const draftOnly = { uid: 'uA', authorId: 'zeta1234', draft: live({ name: 'Unreviewed Name' }), review: { state: 'waiting' } };
  const stored = piece('en-1', '2027-01-04', 'uA', { author: { id: 'zeta1234', name: 'Unreviewed Name', role: 'Self-made Bishop' } });
  const { files } = buildFiles([stored], { ...opts, profiles: [draftOnly] });
  assert.deepEqual(read(files, 'manna/en/2027-01.json').entries[0].author, { id: 'anon', name: ANON_NAME.en });
  assert.ok(![...files.values()].some((t) => t.includes('Unreviewed') || t.includes('Bishop')));
  // an invalid live page with no legacy line: anonymous too
  const bad = { ...profile('uA', 'zeta1234', { live: live({ ministry: 'see www.bethel.org' }) }) };
  const b = buildFiles([stored], { ...opts, profiles: [bad] }).files;
  assert.deepEqual(read(b, 'manna/en/2027-01.json').entries[0].author, { id: 'anon', name: ANON_NAME.en });
});

test('a claimed authorId: only the claiming profile is trusted; a squatter gets no entry, no line and cannot withdraw the id', () => {
  const claims = new Map([['zeta1234', 'uA']]);
  const squatter = profile('uS', 'zeta1234', { live: live({ name: 'Impostor' }) });
  const pieces = [...PIECES.slice(0, 1), piece('en-9', '2027-01-09', 'uS')];
  const { files, authorProblems } = buildFiles(pieces, { ...opts, profiles: [PROFILES[0], squatter], authorIds: claims });
  assert.deepEqual(read(files, 'manna/en/authors.json').authors.map((a) => [a.id, a.name]), [['zeta1234', 'Anitha Joseph']]);
  assert.deepEqual(read(files, 'manna/en/2027-01.json').entries.map((e) => e.author.name), ['Anitha Joseph', ANON_NAME.en]);
  assert.ok(![...files.values()].some((t) => t.includes('Impostor')));
  assert.ok(authorProblems.some((p) => p.id === 'zeta1234' && /claim/.test(p.problems.join())));
  // the squatter asking for removal does not list the real writer's id as withdrawn
  const leaving = { ...squatter, removal: { at: T('2027-01-20T00:00:00Z'), pieces: 'withdraw', by: 'writer' } };
  const w = buildFiles(pieces, { ...opts, profiles: [PROFILES[0], leaving], authorIds: claims }).files;
  assert.deepEqual(read(w, 'manna/en/index.json').withdrawnAuthors, []);
  assert.deepEqual(read(w, 'manna/en/index.json').withdrawn, ['en-9']);
  assert.deepEqual(read(w, 'manna/en/authors.json').authors.map((a) => a.id), ['zeta1234']);
  // without a claim (legacy), a duplicate still gets no entry for anyone
  const legacy = buildFiles(pieces, { ...opts, profiles: [PROFILES[0], squatter] }).files;
  assert.equal(legacy.has('manna/en/authors.json'), false);
});
