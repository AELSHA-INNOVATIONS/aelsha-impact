// The Desk's About me helpers (web/js/about.js): the writes they shape must be
// exactly what firestore.rules accept (ADR 0051), and the copy must stay kind.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normaliseDraft, startingDraft, needsConsent, profileDiff, changedBioLangs, diffWords, profileStatus,
  approvalBlock, approvalUpdate, changesUpdate, removalValue, takedownValue, snapshotFor, bioLangs,
  monogram, counter, bioCounter, kindHints, bioHints, autoChecks, verseRef, verseLabel, countryOptions, pieceAuthor,
} from '../web/js/about.js';
import { PROFILE_POLICY, validateProfile, validate, COUNTRIES, ANON_NAME } from '../web/js/format.js';

const DRAFT = {
  name: 'Anitha Joseph', title: 'sis', role: 'Pastor', ministry: 'Bethel Church', country: 'IN', verse: 'JHN 3:30',
  bios: { en: 'I came to faith at nineteen.', ta: 'நான் பத்தொன்பது வயதில் விசுவாசத்திற்கு வந்தேன்.' }, colour: 3,
};

test('a form read becomes the stored draft shape: trimmed, empty fields null, one \\n between paragraphs', () => {
  const d = normaliseDraft({ name: '  Anitha J. ', title: '', role: ' ', ministry: 'Bethel', country: 'XX', verse: '', colour: '5',
    bios: { en: ' First line.\r\n\r\n  Second line. \n', ta: '   ', xx: 'dropped' } });
  assert.deepEqual(d, { name: 'Anitha J.', title: null, role: null, ministry: 'Bethel', country: null, verse: null, bios: { en: 'First line.\nSecond line.' }, colour: 5 });
  assert.deepEqual(validateProfile(d), []);
  assert.equal(normaliseDraft({ ...DRAFT, title: 'dr' }).title, null); // Dr. is never offered
});

test('the form starts from the draft, else live, else the legacy flat line (no place)', () => {
  assert.equal(startingDraft({ draft: DRAFT, live: { ...DRAFT, name: 'Old' } }).name, 'Anitha Joseph');
  assert.equal(startingDraft({ live: { ...DRAFT, name: 'Live' } }).name, 'Live');
  const legacy = startingDraft({ authorId: 'k3j9x2ab', name: 'Pr. A', role: 'Pastor', ministry: 'Bethel', place: 'Madurai' });
  assert.equal(legacy.name, 'Pr. A'); assert.equal(legacy.role, 'Pastor'); assert.equal(legacy.country, null);
  assert.ok(!('place' in legacy));
  assert.equal(startingDraft(null).colour, 0);
});

test('consent is asked on first visit and again for a new policy', () => {
  assert.equal(needsConsent(null), true);
  assert.equal(needsConsent({ consent: { at: 1, policy: '2020-01-01', adult: true } }), true);
  assert.equal(needsConsent({ consent: { at: 1, policy: PROFILE_POLICY, adult: false } }), true);
  assert.equal(needsConsent({ consent: { at: 1, policy: PROFILE_POLICY, adult: true } }), false);
});

test('picked verses are one chapter, 1 to 3 verses', () => {
  assert.equal(verseRef('JHN', 3, 30), 'JHN 3:30');
  assert.equal(verseRef('PHP', '4', '6', '2'), 'PHP 4:6-7');
  assert.equal(verseRef('PHP', 4, 6, 4), null);
  assert.equal(verseRef('XYZ', 4, 6), null);
  assert.equal(verseRef('JHN', '', 3), null);
  assert.equal(verseLabel('1JN 4:19'), '1 John 4:19');
});

test('status chips: live with date, waiting, notes, draft, removal and take-down', () => {
  const date = () => '12 Nov';
  assert.deepEqual(profileStatus({ live: DRAFT, draft: DRAFT, approved: { at: 1 }, review: { state: 'none' } }, { date }), { kind: 'live', label: 'Live · 12 Nov', draft: false });
  assert.equal(profileStatus({ live: DRAFT, draft: { ...DRAFT, name: 'New' }, review: { state: 'none' } }, { date }).draft, true);
  assert.match(profileStatus({ live: DRAFT, draft: DRAFT, review: { state: 'waiting' } }).label, /earlier version stays public/);
  assert.equal(profileStatus({ draft: DRAFT, review: { state: 'waiting' } }).label, 'Waiting for review');
  assert.equal(profileStatus({ draft: DRAFT, review: { state: 'changes' } }).label, 'Notes from a reviewer');
  assert.equal(profileStatus({ draft: DRAFT }).label, 'Draft, only you can see this');
  assert.equal(profileStatus({ draft: DRAFT, removal: { at: 1, pieces: 'anon', by: 'writer' } }).kind, 'removal');
  assert.equal(profileStatus({ removal: { at: 1, done: 2 } }).kind, 'removed');
  assert.equal(profileStatus({ live: DRAFT, takedown: { reason: 'x' } }).label, 'Taken down by the Foundation');
});

test('the reviewer sees what changed, bios per language, and a word diff', () => {
  const after = { ...DRAFT, role: 'Bible teacher', bios: { ...DRAFT.bios, en: 'I came to faith at nineteen through a friend.' } };
  assert.deepEqual(profileDiff(DRAFT, after).map((d) => d.field), ['role', 'bios.en']);
  assert.deepEqual(changedBioLangs(undefined, DRAFT), ['en', 'ta']);
  assert.deepEqual(profileDiff({ ...DRAFT, title: null }, { ...DRAFT, title: undefined }), []);
  const w = diffWords('how the Lord met me', 'how the Lord met me in 2009');
  assert.deepEqual(w.filter((s) => s.op !== 'same').map((s) => [s.op, s.text.trim()]), [['add', 'in 2009']]);
  assert.equal(w.filter((s) => s.op !== 'del').map((s) => s.text).join(''), 'how the Lord met me in 2009');
});

test('approval: never the writer, a changed bio needs an editor of that language', () => {
  const p = { uid: 'writer', authorId: 'k3j9x2ab', draft: DRAFT, review: { state: 'waiting' } };
  assert.match(approvalBlock(p, 'writer', { editor: ['en', 'ta'] }), /Another editor/);
  assert.match(approvalBlock(p, 'ed', { editor: ['en'] }), /Tamil/);
  assert.equal(approvalBlock(p, 'ed', { editor: ['en', 'ta'] }), null);
  assert.equal(approvalBlock({ ...p, live: DRAFT, draft: { ...DRAFT, name: 'Anitha J.' } }, 'ed', { editor: ['de'] }), null); // name only
  assert.match(approvalBlock({ ...p, takedown: {} }, 'ed', { editor: ['en', 'ta'] }), /removed/);
  assert.match(approvalBlock(p, 'ed', { editor: [] }), /language editor/);
});

test('the approval write copies draft to live exactly and deletes the legacy flat line', () => {
  const p = { authorId: 'k3j9x2ab', draft: DRAFT, review: { state: 'waiting' }, name: 'Pr. A', role: 'Pastor', place: 'Madurai' };
  const u = approvalUpdate(p, 'ed', 9, '  Thank you. ');
  assert.equal(u.set.live, p.draft);
  assert.deepEqual(u.set.approved, { by: 'ed', at: 9 });
  assert.deepEqual(u.set.review, { state: 'none', notes: [{ field: 'general', text: 'Thank you.' }], at: 9 });
  assert.deepEqual(u.remove, ['name', 'role', 'place']);
  assert.deepEqual(approvalUpdate({ draft: DRAFT }, 'ed', 9).set.review.notes, []);
});

test('asking for changes needs a note; removal needs a choice; a take-down needs a reason', () => {
  assert.throws(() => changesUpdate([{ field: 'bios.en', text: '  ' }], 1), /note/);
  assert.deepEqual(changesUpdate([{ field: 'bios.en', text: ' Could you leave out the number? ' }], 4),
    { review: { state: 'changes', notes: [{ field: 'bios.en', text: 'Could you leave out the number?' }], at: 4 } });
  assert.throws(() => removalValue(undefined, 1), /choose/);
  assert.throws(() => removalValue('keep', 1), /choose/);
  assert.deepEqual(removalValue('anon', 5), { at: 5, pieces: 'anon', by: 'writer' });
  assert.throws(() => takedownValue('admin', ' ', 'keep', 1), /reason/);
  assert.throws(() => takedownValue('admin', 'x'.repeat(501), 'keep', 1), /reason/);
  assert.throws(() => takedownValue('admin', 'Asked by the church', 'anon', 1), /pieces/);
  assert.deepEqual(takedownValue('admin', ' Asked by the church ', 'keep', 7), { at: 7, by: 'admin', reason: 'Asked by the church', pieces: 'keep' });
});

test('the piece author line is {id, name, role?, ministry?} from live, then legacy; never the unreviewed draft', () => {
  assert.deepEqual(snapshotFor({ authorId: 'k3j9x2ab', live: DRAFT, draft: { ...DRAFT, name: 'Unreviewed' } }),
    { id: 'k3j9x2ab', name: 'Anitha Joseph', role: 'Pastor', ministry: 'Bethel Church' });
  assert.deepEqual(snapshotFor({ authorId: 'k3j9x2ab', name: 'Pr. A', place: 'Madurai' }), { id: 'k3j9x2ab', name: 'Pr. A' });
  assert.equal(snapshotFor({ authorId: 'k3j9x2ab', draft: { ...DRAFT, role: null, ministry: ' ' } }), null);
  // Until the first approval a piece carries the anonymous line, in its language.
  assert.deepEqual(pieceAuthor({ authorId: 'k3j9x2ab', draft: DRAFT }, 'ta'), { id: 'anon', name: ANON_NAME.ta });
  assert.deepEqual(pieceAuthor({ authorId: 'k3j9x2ab', live: DRAFT }, 'ta'), { id: 'k3j9x2ab', name: 'Anitha Joseph', role: 'Pastor', ministry: 'Bethel Church' });
  assert.equal(pieceAuthor(null, 'en'), null);
  assert.equal(snapshotFor({ authorId: 'k3j9x2ab' }), null);
  assert.equal(snapshotFor(null), null);
  const piece = { lang: 'en', cadence: 'daily', date: '2027-01-04', title: 'Peace that guards', verse: 'PHP 4:6-7',
    reflection: Array(250).fill('grace').join(' '), prayer: Array(40).fill('grace').join(' '), thought: 'Worry knocks.', author: snapshotFor({ authorId: 'k3j9x2ab', live: DRAFT }) };
  assert.deepEqual(validate(piece), []);
});

test('bio tabs, monogram, counters and kind hints', () => {
  assert.deepEqual(bioLangs({ bios: {} }, [], {}), ['en']);
  assert.deepEqual(bioLangs({ bios: { ta: 'x' } }, ['en'], { editor: ['ml'] }), ['en', 'ta', 'ml']);
  assert.equal(monogram('Pr. Anitha Joseph'), 'AJ');
  assert.equal(monogram('கிருபா ஜோசப்'), 'கிஜோ');
  assert.equal(monogram('  '), '');
  assert.deepEqual(counter('  Anitha  ', 60), { n: 6, max: 60, near: false, over: false, text: '6/60' });
  assert.equal(counter('x'.repeat(54), 60).near, true);
  assert.equal(bioCounter('அ'.repeat(751), 'ta').over, true);
  assert.equal(bioCounter('அ'.repeat(700), 'ta').over, false);
  assert.equal(bioCounter('字'.repeat(201), 'zh-Hans').over, true);
  assert.deepEqual(bioHints('Call me on 98765 43210', 'en'), ['This looks like a phone or payment number. Please remove it.']);
  assert.match(bioHints('Write to me at a@b.org', 'en')[0], /web addresses, emails and long numbers/);
  assert.match(bioHints('I serve the Lord with joy in my church.', 'ta')[0], /mostly in Tamil/);
  assert.deepEqual(bioHints('', 'ta'), []);
  assert.ok(kindHints(['name: at most 60 characters (now 61)']).every((t) => !/error|invalid|wrong/i.test(t)));
});

test('automatic checks flag links, numbers, script and self-given offices', () => {
  assert.ok(autoChecks(DRAFT).every((c) => c.ok));
  const bad = autoChecks({ ...DRAFT, name: 'Dr. Anitha', bios: { en: 'Visit www.example.org or call 9876543210.' } });
  assert.deepEqual(bad.filter((c) => !c.ok).map((c) => c.text.split(';')[0]), ['no links', 'no long numbers', '"Dr" found in the name']);
  assert.ok(autoChecks({ ...DRAFT, role: 'Youth pastor' }).every((c) => c.ok));
});

test('country picklist: every ISO code once, named', () => {
  const list = countryOptions();
  assert.equal(list.length, COUNTRIES.length);
  assert.equal(new Set(list.map((c) => c.code)).size, COUNTRIES.length);
  assert.equal(list.find((c) => c.code === 'IN').name, 'India');
});
