// Firestore rules tests (ADR 0050, 0051). Run with the emulator:
//   npx firebase emulators:exec --only firestore --project demo-manna "node --test test/rules.test.mjs"
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, deleteDoc, getDoc, writeBatch, deleteField, collection } from 'firebase/firestore';
import { approvalUpdate, changesUpdate, removalValue, takedownValue, normaliseDraft } from '../web/js/about.js';

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  test('rules tests need the Firestore emulator (skipped here)', { skip: true }, () => {});
} else {
let env;
const words = (n) => Array.from({ length: n }, () => 'grace').join(' ');
const PIECE = {
  authorUid: 'writer', author: { id: 'k3j9x2ab', name: 'Pr. A' }, lang: 'ta', cadence: 'weekly', date: '2027-01-04',
  title: 'Peace that guards', verse: 'PHP 4:6-7', passage: 'PHP 4:4-9', reflection: words(250), prayer: words(40),
  thought: 'Worry knocks.', series: '', care: false, status: 'draft', rev: 1,
  approvals: { editor: null, doctrine: null }, notes: '', updatedAt: 1,
};
const ROLES = {
  writer: { author: true, doctrine: [], admin: false, editor: [] },
  writer2: { author: true, doctrine: [], admin: false, editor: [] },
  taEditor: { author: false, doctrine: [], admin: false, editor: ['ta'] },
  enEditor: { author: false, doctrine: [], admin: false, editor: ['en'] },
  doctrine: { author: false, doctrine: ['ta'], admin: false, editor: [] },
  enDoctrine: { author: false, doctrine: ['en'], admin: false, editor: [] },
  editorDoctrine: { author: false, doctrine: ['ta'], admin: false, editor: ['ta'] },
  admin: { author: false, doctrine: [], admin: true, editor: [] },
};
const as = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.org`, email_verified: true }).firestore();
const seed = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
const put = (path, data) => seed((db) => setDoc(doc(db, path), data));

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-manna', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  for (const [uid, roles] of Object.entries(ROLES)) await put(`roles/${uid}`, { email: `${uid}@example.org`, roles });
});

const newcomer = () => env.authenticatedContext('new', { email: 'new@example.org', email_verified: true }).firestore();
function claim(db, roles, { consume = true } = {}) {
  const b = writeBatch(db);
  b.set(doc(db, 'roles/new'), { email: 'new@example.org', roles });
  if (consume) b.delete(doc(db, 'invites/new@example.org'));
  return b.commit();
}

test('an invited person claims exactly the invited roles, nothing more, and the claim uses up the invite', async () => {
  await put('invites/new@example.org', { roles: ROLES.writer });
  const db = newcomer();
  await assertFails(claim(db, { ...ROLES.writer, admin: true }));
  await assertFails(claim(db, ROLES.writer, { consume: false })); // must consume the invite
  await assertSucceeds(claim(db, ROLES.writer));
  let invite;
  await seed(async (d) => { invite = (await getDoc(doc(d, 'invites/new@example.org'))).exists(); });
  assert(invite === false);
  const stranger = env.authenticatedContext('x', { email: 'x@example.org', email_verified: true }).firestore();
  await assertFails(setDoc(doc(stranger, 'roles/x'), { email: 'x@example.org', roles: ROLES.writer }));
});

test('removing a person sticks: no invite is left to claim again', async () => {
  await put('invites/new@example.org', { roles: ROLES.writer });
  await assertSucceeds(claim(newcomer(), ROLES.writer));
  await assertSucceeds(deleteDoc(doc(as('admin'), 'roles/new')));
  await assertFails(claim(newcomer(), ROLES.writer));
  await assertFails(setDoc(doc(newcomer(), 'roles/new'), { email: 'new@example.org', roles: ROLES.writer }));
});

test('admins delete invites and roles; nobody else does, and nobody deletes another person\'s invite', async () => {
  await put('invites/new@example.org', { roles: ROLES.writer });
  await put('invites/other@example.org', { roles: ROLES.writer });
  await assertFails(deleteDoc(doc(as('writer'), 'invites/other@example.org')));
  await assertFails(deleteDoc(doc(newcomer(), 'invites/new@example.org'))); // only together with the claim
  await assertFails(deleteDoc(doc(as('writer'), 'roles/writer2')));
  const db = as('admin');
  const b = writeBatch(db);
  b.delete(doc(db, 'roles/writer2'));
  b.delete(doc(db, 'invites/writer2@example.org'));
  await assertSucceeds(b.commit());
  await assertSucceeds(deleteDoc(doc(db, 'invites/new@example.org')));
});

test('doctrine reviewers are per language', async () => {
  await put('pieces/p1', { ...PIECE, status: 'submitted' });
  await assertSucceeds(getDoc(doc(as('doctrine'), 'pieces/p1')));
  await assertFails(getDoc(doc(as('enDoctrine'), 'pieces/p1')));
  await assertFails(updateDoc(doc(as('enDoctrine'), 'pieces/p1'), { 'approvals.doctrine': 'enDoctrine' }));
  await assertFails(updateDoc(doc(as('enDoctrine'), 'pieces/p1'), { status: 'changes', notes: 'x' }));
  await assertSucceeds(updateDoc(doc(as('doctrine'), 'pieces/p1'), { 'approvals.doctrine': 'doctrine' }));
  // an old boolean doctrine role grants nothing
  await put('roles/legacy', { email: 'legacy@example.org', roles: { ...ROLES.writer, author: false, doctrine: true } });
  await assertFails(getDoc(doc(as('legacy'), 'pieces/p1')));
});

test('writers create their own drafts only, never approved ones', async () => {
  await assertSucceeds(setDoc(doc(as('writer'), 'pieces/p1'), PIECE));
  await assertFails(setDoc(doc(as('writer'), 'pieces/p2'), { ...PIECE, authorUid: 'writer2' }));
  await assertFails(setDoc(doc(as('writer'), 'pieces/p3'), { ...PIECE, status: 'approved' }));
  await assertFails(setDoc(doc(as('taEditor'), 'pieces/p4'), { ...PIECE, authorUid: 'taEditor' }));
});

test('a piece may carry up to five more verses as a list', async () => {
  await assertSucceeds(setDoc(doc(as('writer'), 'pieces/m1'), { ...PIECE, more: ['ROM 8:28', 'ISA 41:10'] }));
  await assertFails(setDoc(doc(as('writer'), 'pieces/m2'), { ...PIECE, more: ['PSA 23:1', 'PSA 23:2', 'PSA 23:3', 'PSA 23:4', 'PSA 23:5', 'PSA 23:6'] }));
  await assertFails(setDoc(doc(as('writer'), 'pieces/m3'), { ...PIECE, more: 'ROM 8:28' }));
});

test('other writers cannot read or change my pieces', async () => {
  await put('pieces/p1', PIECE);
  await assertFails(getDoc(doc(as('writer2'), 'pieces/p1')));
  await assertFails(updateDoc(doc(as('writer2'), 'pieces/p1'), { title: 'Mine now' }));
  await assertSucceeds(getDoc(doc(as('taEditor'), 'pieces/p1')));
  await assertFails(getDoc(doc(as('enEditor'), 'pieces/p1')));
});

async function approve(pieceId = 'p1') {
  await assertSucceeds(updateDoc(doc(as('taEditor'), `pieces/${pieceId}`), { 'approvals.editor': 'taEditor' }));
  const db = as('doctrine');
  const b = writeBatch(db);
  b.update(doc(db, `pieces/${pieceId}`), { 'approvals.doctrine': 'doctrine', status: 'approved' });
  b.set(doc(db, 'slots/ta_weekly_2027-01-04'), { pieceId });
  return b.commit();
}

test('two different reviewers approve, and approval claims the slot', async () => {
  await put('pieces/p1', { ...PIECE, status: 'submitted' });
  await assertSucceeds(approve());
  let status;
  await seed(async (db) => { status = (await getDoc(doc(db, 'pieces/p1'))).data().status; });
  assert(status === 'approved');
});

test('one approval alone cannot make a piece approved', async () => {
  await put('pieces/p1', { ...PIECE, status: 'submitted' });
  await assertFails(updateDoc(doc(as('taEditor'), 'pieces/p1'), { 'approvals.editor': 'taEditor', status: 'approved' }));
});

test('the same person cannot give both approvals', async () => {
  await put('pieces/p1', { ...PIECE, status: 'submitted', approvals: { editor: 'editorDoctrine', doctrine: null } });
  const db = as('editorDoctrine');
  const b = writeBatch(db);
  b.update(doc(db, 'pieces/p1'), { 'approvals.doctrine': 'editorDoctrine', status: 'approved' });
  b.set(doc(db, 'slots/ta_weekly_2027-01-04'), { pieceId: 'p1' });
  await assertFails(b.commit());
});

test('nobody approves their own piece', async () => {
  await put('roles/writer', { email: 'writer@example.org', roles: { ...ROLES.writer, editor: ['ta'] } });
  await put('pieces/p1', { ...PIECE, status: 'submitted' });
  await assertFails(updateDoc(doc(as('writer'), 'pieces/p1'), { 'approvals.editor': 'writer' }));
});

test('a reviewer cannot change the words', async () => {
  await put('pieces/p1', { ...PIECE, status: 'submitted' });
  await assertFails(updateDoc(doc(as('taEditor'), 'pieces/p1'), { 'approvals.editor': 'taEditor', title: 'Better title' }));
});

test('a second piece cannot take a filled calendar slot', async () => {
  await put('pieces/p1', { ...PIECE, status: 'submitted' });
  await approve('p1');
  await put('pieces/p2', { ...PIECE, status: 'submitted' });
  await assertFails(approve('p2'));
});

test('editing approved text sends it back for review with a new revision', async () => {
  await put('pieces/p1', { ...PIECE, status: 'approved', approvals: { editor: 'taEditor', doctrine: 'doctrine' } });
  await assertFails(updateDoc(doc(as('writer'), 'pieces/p1'), { title: 'New title here' }));
  await assertSucceeds(updateDoc(doc(as('writer'), 'pieces/p1'), {
    title: 'New title here', status: 'submitted', rev: 2, approvals: { editor: null, doctrine: null } }));
});

test('admin withdraws or deletes any piece, including published ones', async () => {
  await put('pieces/p1', { ...PIECE, status: 'approved', approvals: { editor: 'taEditor', doctrine: 'doctrine' } });
  await assertSucceeds(updateDoc(doc(as('admin'), 'pieces/p1'), { status: 'withdrawn' }));
  await assertSucceeds(deleteDoc(doc(as('admin'), 'pieces/p1')));
  await put('pieces/p2', PIECE);
  await assertFails(deleteDoc(doc(as('writer'), 'pieces/p2')));
  await assertFails(deleteDoc(doc(as('taEditor'), 'pieces/p2')));
});

test('writers withdraw their own pieces; only admins write roles', async () => {
  await put('pieces/p1', { ...PIECE, status: 'approved', approvals: { editor: 'taEditor', doctrine: 'doctrine' } });
  await assertSucceeds(updateDoc(doc(as('writer'), 'pieces/p1'), { status: 'withdrawn' }));
  await assertFails(setDoc(doc(as('writer'), 'roles/writer'), { email: 'writer@example.org', roles: ROLES.admin }));
  await assertSucceeds(setDoc(doc(as('admin'), 'invites/p@example.org'), { roles: ROLES.writer }));
});

// ---- writer profiles (ADR 0051) ----------------------------------------------
const POLICY = '2026-12-08';
const DRAFT = {
  name: 'Anitha Joseph', title: 'sis', role: 'Pastor', ministry: 'Bethel Church', country: 'IN', verse: 'JHN 3:30',
  bios: { en: 'I came to faith at nineteen.', ta: 'நான் பத்தொன்பது வயதில் விசுவாசத்திற்கு வந்தேன்.' }, colour: 3,
};
const CONSENT = { at: Date.now(), policy: POLICY, adult: true };
const NONE = { state: 'none', notes: [], at: Date.now() };
const WAITING = { state: 'waiting', notes: [], at: Date.now() };
const waitingProfile = (over = {}) => ({ authorId: 'k3j9x2ab', consent: CONSENT, draft: DRAFT, review: WAITING, ...over });
const approval = (by, draft = DRAFT) => ({ live: draft, approved: { by, at: Date.now() }, review: { state: 'none', notes: [], at: Date.now() } });

test('a writer creates their own profile with a draft and consent; never live, approved or a reserved id', async () => {
  const db = as('writer');
  await assertFails(setDoc(doc(db, 'profiles/writer'), { authorId: 'anon', consent: CONSENT, draft: DRAFT }));
  await assertFails(setDoc(doc(db, 'profiles/writer'), { authorId: 'k3j9x2ab', draft: DRAFT, live: DRAFT }));
  await assertFails(setDoc(doc(db, 'profiles/writer'), { authorId: 'k3j9x2ab', draft: DRAFT, approved: { by: 'writer', at: Date.now() } }));
  await assertFails(setDoc(doc(db, 'profiles/writer'), { authorId: 'k3j9x2ab', draft: { ...DRAFT, colour: 8 } }));
  await assertFails(setDoc(doc(db, 'profiles/writer'), { authorId: 'k3j9x2ab', draft: { ...DRAFT, bios: { xx: 'Hi' } } }));
  await assertFails(setDoc(doc(db, 'profiles/writer'), { authorId: 'k3j9x2ab', name: 'Flat line' }));
  await assertFails(setDoc(doc(db, 'profiles/writer2'), { authorId: 'k3j9x2ab', consent: CONSENT, draft: DRAFT }));
  await assertFails(setDoc(doc(as('taEditor'), 'profiles/taEditor'), { authorId: 'k3j9x2ab', consent: CONSENT, draft: DRAFT }));
  const b = writeBatch(db);
  b.set(doc(db, 'profiles/writer'), { authorId: 'k3j9x2ab', consent: CONSENT, draft: DRAFT, review: NONE });
  b.set(doc(db, 'authorIds/k3j9x2ab'), { uid: 'writer' });
  await assertSucceeds(b.commit());
});

test('a draft is sent for review only with consent to the current policy, and can be called back', async () => {
  await put('profiles/writer', { authorId: 'k3j9x2ab', draft: DRAFT, review: NONE });
  const db = as('writer');
  await assertFails(updateDoc(doc(db, 'profiles/writer'), { review: WAITING })); // no consent
  await assertFails(updateDoc(doc(db, 'profiles/writer'), { consent: { ...CONSENT, policy: '2026-01-01' }, review: WAITING }));
  await assertFails(updateDoc(doc(db, 'profiles/writer'), { consent: { ...CONSENT, adult: false }, review: WAITING }));
  await assertSucceeds(updateDoc(doc(db, 'profiles/writer'), { consent: CONSENT, review: WAITING }));
  await assertFails(updateDoc(doc(db, 'profiles/writer'), { draft: { ...DRAFT, name: 'Changed while waiting' } }));
  await assertSucceeds(updateDoc(doc(db, 'profiles/writer'), { review: NONE }));
  await assertSucceeds(updateDoc(doc(db, 'profiles/writer'), { draft: { ...DRAFT, name: 'Anitha J.' } }));
});

test('the author can never write live, approved, takedown or removal.done', async () => {
  await put('profiles/writer', waitingProfile());
  const db = as('writer');
  await assertFails(updateDoc(doc(db, 'profiles/writer'), { live: DRAFT }));
  await assertFails(updateDoc(doc(db, 'profiles/writer'), approval('writer')));
  await assertFails(updateDoc(doc(db, 'profiles/writer'), { takedown: { at: Date.now(), by: 'writer', reason: 'x', pieces: 'keep' } }));
  await assertFails(updateDoc(doc(db, 'profiles/writer'), { removal: { at: Date.now(), pieces: 'anon', by: 'writer', done: Date.now() } }));
  await assertFails(updateDoc(doc(db, 'profiles/writer'), { authorId: 'other123' }));
  await assertFails(deleteDoc(doc(db, 'profiles/writer')));
  await assertFails(deleteDoc(doc(as('admin'), 'profiles/writer')));
});

test('an editor who is not the author approves by copying draft to live exactly; legacy fields go', async () => {
  const taOnly = { ...DRAFT, bios: { ta: DRAFT.bios.ta } };
  await put('profiles/writer', waitingProfile({ draft: taOnly, name: 'Pr. A', role: 'Pastor', place: 'Madurai' }));
  const ed = as('taEditor');
  await assertFails(updateDoc(doc(ed, 'profiles/writer'), approval('taEditor', taOnly))); // legacy fields left in place
  const legacyGone = { name: deleteField(), role: deleteField(), place: deleteField() };
  await assertFails(updateDoc(doc(ed, 'profiles/writer'), { ...approval('taEditor', { ...taOnly, name: 'Edited by editor' }), ...legacyGone }));
  await assertFails(updateDoc(doc(ed, 'profiles/writer'), { ...approval('someoneElse', taOnly), ...legacyGone }));
  await assertFails(updateDoc(doc(as('writer2'), 'profiles/writer'), { ...approval('writer2', taOnly), ...legacyGone })); // not an editor
  await assertSucceeds(updateDoc(doc(ed, 'profiles/writer'), { ...approval('taEditor', taOnly), ...legacyGone }));
});

test('nobody approves their own profile, and only a waiting draft is approved', async () => {
  await put('roles/writer', { email: 'writer@example.org', roles: { ...ROLES.writer, editor: ['ta', 'en'] } });
  await put('profiles/writer', waitingProfile());
  await assertFails(updateDoc(doc(as('writer'), 'profiles/writer'), approval('writer')));
  await put('profiles/writer2', waitingProfile({ review: NONE }));
  await assertFails(updateDoc(doc(as('taEditor'), 'profiles/writer2'), approval('taEditor')));
});

test('a changed bio needs an editor of that language; other changes any editor', async () => {
  await put('profiles/writer', waitingProfile());
  await assertFails(updateDoc(doc(as('enEditor'), 'profiles/writer'), approval('enEditor'))); // adds a ta bio
  await put('roles/both', { email: 'both@example.org', roles: { ...ROLES.writer, author: false, editor: ['en', 'ta'] } });
  await assertSucceeds(updateDoc(doc(as('both'), 'profiles/writer'), approval('both')));
  // a name-only change after that: any editor
  const renamed = { ...DRAFT, name: 'Anitha J.' };
  await put('profiles/writer', { ...waitingProfile({ draft: renamed }), live: DRAFT, approved: { by: 'both', at: Date.now() } });
  await assertSucceeds(updateDoc(doc(as('enEditor'), 'profiles/writer'), approval('enEditor', renamed)));
});

test('asking for changes needs at least one note', async () => {
  await put('profiles/writer', waitingProfile());
  const ed = as('enEditor');
  await assertFails(updateDoc(doc(ed, 'profiles/writer'), { review: { state: 'changes', notes: [], at: Date.now() } }));
  await assertFails(updateDoc(doc(ed, 'profiles/writer'), { review: { state: 'changes', notes: [{ field: 'bio', text: 'x' }], at: Date.now() }, draft: { ...DRAFT, name: 'X' } }));
  await assertSucceeds(updateDoc(doc(ed, 'profiles/writer'), { review: { state: 'changes', notes: [{ field: 'bios.en', text: 'Could you leave out the number?' }], at: Date.now() } }));
  // the writer edits and sends it again (notes kept or cleared)
  await assertSucceeds(updateDoc(doc(as('writer'), 'profiles/writer'), { draft: { ...DRAFT, name: 'Anitha J.' } }));
  await assertSucceeds(updateDoc(doc(as('writer'), 'profiles/writer'), { review: { state: 'waiting', notes: [], at: Date.now() } }));
});

test('removal: the writer asks and may cancel until the publisher marks it done', async () => {
  await put('profiles/writer', { authorId: 'k3j9x2ab', consent: CONSENT, draft: DRAFT, live: DRAFT, review: NONE });
  const db = as('writer');
  await assertFails(updateDoc(doc(db, 'profiles/writer'), { removal: { at: Date.now(), pieces: 'keep', by: 'writer' } }));
  await assertFails(updateDoc(doc(db, 'profiles/writer'), { removal: { at: Date.now(), pieces: 'anon', by: 'admin' } }));
  await assertSucceeds(updateDoc(doc(db, 'profiles/writer'), { removal: { at: Date.now(), pieces: 'anon', by: 'writer' } }));
  await assertFails(updateDoc(doc(db, 'profiles/writer'), { review: WAITING })); // nothing goes for review meanwhile
  await assertSucceeds(updateDoc(doc(db, 'profiles/writer'), { removal: deleteField() }));
  await put('profiles/writer', { authorId: 'k3j9x2ab', removal: { at: Date.now(), pieces: 'withdraw', by: 'writer', done: Date.now() } });
  await assertFails(updateDoc(doc(db, 'profiles/writer'), { removal: deleteField() }));
  await assertFails(updateDoc(doc(db, 'profiles/writer'), { draft: DRAFT }));
  await assertFails(updateDoc(doc(as('admin'), 'profiles/writer'), { removal: deleteField() }));
});

test('admins take a page down with a reason, and may record a removal; editors and writers cannot', async () => {
  await put('profiles/writer', { authorId: 'k3j9x2ab', consent: CONSENT, draft: DRAFT, live: DRAFT, review: NONE });
  const td = (over = {}) => ({ takedown: { at: Date.now(), by: 'admin', reason: 'Asked by the writer\'s church elders', pieces: 'keep', ...over } });
  await assertFails(updateDoc(doc(as('taEditor'), 'profiles/writer'), td({ by: 'taEditor' })));
  await assertFails(updateDoc(doc(as('writer'), 'profiles/writer'), td({ by: 'writer' })));
  await assertFails(updateDoc(doc(as('admin'), 'profiles/writer'), td({ reason: '' })));
  await assertFails(updateDoc(doc(as('admin'), 'profiles/writer'), td({ reason: 'x'.repeat(501) })));
  await assertFails(updateDoc(doc(as('admin'), 'profiles/writer'), td({ pieces: 'anon' })));
  await assertFails(updateDoc(doc(as('admin'), 'profiles/writer'), { ...td(), live: { ...DRAFT, name: 'X' } }));
  await assertSucceeds(updateDoc(doc(as('admin'), 'profiles/writer'), td()));
  await assertFails(updateDoc(doc(as('writer'), 'profiles/writer'), { takedown: deleteField() }));
  await assertSucceeds(updateDoc(doc(as('admin'), 'profiles/writer'), { takedown: deleteField() }));
  await assertSucceeds(updateDoc(doc(as('admin'), 'profiles/writer'), { removal: { at: Date.now(), by: 'admin' } })); // no choice: withdraw
});

test('a legacy flat profile keeps working until its first approval', async () => {
  await put('profiles/writer', { authorId: 'k3j9x2abcd', name: 'Pr. A', role: 'Pastor', ministry: 'Bethel', place: 'Madurai' });
  const db = as('writer');
  await assertFails(updateDoc(doc(db, 'profiles/writer'), { name: 'Pr. B' }));
  await assertSucceeds(updateDoc(doc(db, 'profiles/writer'), { consent: CONSENT, draft: DRAFT, review: WAITING }));
  await assertSucceeds(getDoc(doc(as('taEditor'), 'profiles/writer')));
});

test('profile audit records are create-only, by the signed-in person', async () => {
  await put('profiles/writer', waitingProfile());
  const db = as('taEditor');
  await assertFails(setDoc(doc(db, 'profiles/writer/audit/a1'), { at: Date.now(), by: 'writer', action: 'approve', fields: ['name'] }));
  await assertSucceeds(setDoc(doc(db, 'profiles/writer/audit/a1'), { at: Date.now(), by: 'taEditor', action: 'approve', fields: ['name'] }));
  await assertFails(setDoc(doc(db, 'profiles/writer/audit/a1'), { at: Date.now(), by: 'taEditor', action: 'approve', fields: [] }));
  await assertFails(updateDoc(doc(as('admin'), 'profiles/writer/audit/a1'), { action: 'x' }));
  await assertFails(deleteDoc(doc(as('admin'), 'profiles/writer/audit/a1')));
  await assertSucceeds(getDoc(doc(as('writer'), 'profiles/writer/audit/a1')));
  await assertFails(getDoc(doc(as('writer2'), 'profiles/writer/audit/a1')));
});

// The Desk writes each profile decision together with an audit record, in one batch,
// using the shapes from web/js/about.js. These are the exact writes app.js makes.
function deskWrite(db, uid, data, by, action, fields = []) {
  const b = writeBatch(db);
  b.update(doc(db, `profiles/${uid}`), data);
  b.set(doc(collection(db, `profiles/${uid}/audit`)), { at: Date.now(), by, action, fields });
  return b.commit();
}

test('the Desk flow: consent, send, ask for changes, send again, approve, remove, cancel, take down', async () => {
  const w = as('writer');
  const first = writeBatch(w);
  first.set(doc(w, 'profiles/writer'), { authorId: 'k3j9x2ab', consent: CONSENT, review: NONE });
  first.set(doc(w, 'authorIds/k3j9x2ab'), { uid: 'writer' });
  first.set(doc(collection(w, 'profiles/writer/audit')), { at: Date.now(), by: 'writer', action: 'consent', fields: ['consent'] });
  await assertSucceeds(first.commit());
  const draft = normaliseDraft({ ...DRAFT, role: ' ', bios: { en: 'I came to faith at nineteen.\n\nNow I teach.' } });
  await assertSucceeds(updateDoc(doc(w, 'profiles/writer'), { draft })); // Save draft
  await assertSucceeds(deskWrite(w, 'writer', { draft, review: { state: 'waiting', notes: [], at: Date.now() } }, 'writer', 'submit', ['name']));
  await assertSucceeds(deskWrite(w, 'writer', { review: { state: 'none', notes: [], at: Date.now() } }, 'writer', 'withdraw-request'));
  await assertSucceeds(deskWrite(w, 'writer', { draft, review: { state: 'waiting', notes: [], at: Date.now() } }, 'writer', 'submit'));
  const ed = as('enEditor');
  await assertSucceeds(deskWrite(ed, 'writer', changesUpdate([{ field: 'bios.en', text: 'Could this say more?' }], Date.now()), 'enEditor', 'changes', ['bios.en']));
  await assertSucceeds(deskWrite(w, 'writer', { draft, review: { state: 'waiting', notes: [], at: Date.now() } }, 'writer', 'submit'));
  let p;
  await seed(async (d) => { p = (await getDoc(doc(d, 'profiles/writer'))).data(); });
  const u = approvalUpdate(p, 'enEditor', Date.now(), 'Thank you.');
  const approveData = { ...u.set, ...Object.fromEntries(u.remove.map((k) => [k, deleteField()])) };
  await assertFails(deskWrite(w, 'writer', approveData, 'writer', 'approve')); // never the writer
  await assertSucceeds(deskWrite(ed, 'writer', approveData, 'enEditor', 'approve', ['name']));
  await assertSucceeds(deskWrite(w, 'writer', { removal: removalValue('anon', Date.now()) }, 'writer', 'removal', ['anon']));
  await assertSucceeds(deskWrite(w, 'writer', { removal: deleteField() }, 'writer', 'cancel-removal'));
  const admin = as('admin');
  await assertSucceeds(deskWrite(admin, 'writer', { takedown: takedownValue('admin', 'Asked by the church', 'keep', Date.now()) }, 'admin', 'takedown', ['keep']));
  await assertSucceeds(deskWrite(admin, 'writer', { takedown: deleteField() }, 'admin', 'lift-takedown'));
});

test('a writer with a legacy flat line gets consent first, then the approval deletes the line', async () => {
  await put('profiles/writer', { authorId: 'k3j9x2abcd', name: 'Pr. A', role: 'Pastor', ministry: 'Bethel', place: 'Madurai' });
  const w = as('writer');
  await assertSucceeds(deskWrite(w, 'writer', { consent: CONSENT }, 'writer', 'consent', ['consent']));
  await assertSucceeds(deskWrite(w, 'writer', { draft: DRAFT, review: WAITING }, 'writer', 'submit'));
  let p;
  await seed(async (d) => { p = (await getDoc(doc(d, 'profiles/writer'))).data(); });
  const both = env.authenticatedContext('both2', { email: 'both2@example.org', email_verified: true }).firestore();
  await put('roles/both2', { email: 'both2@example.org', roles: { author: false, doctrine: [], admin: false, editor: ['en', 'ta'] } });
  const v = approvalUpdate(p, 'both2', Date.now());
  await assertSucceeds(deskWrite(both, 'writer', { ...v.set, ...Object.fromEntries(v.remove.map((k) => [k, deleteField()])) }, 'both2', 'approve'));
  assert(v.remove.length === 4);
  await seed(async (d) => { p = (await getDoc(doc(d, 'profiles/writer'))).data(); });
  assert(!('place' in p) && p.live.name === DRAFT.name);
});

// ---- review findings: times, authorId claims, who reads profiles, profile audit ----------
const NEWPROFILE = () => ({ authorId: 'k3j9x2ab', consent: { ...CONSENT, at: Date.now() }, draft: DRAFT, review: { ...NONE, at: Date.now() } });
function createProfile(db, uid, data, claim = { id: data.authorId, uid }) {
  const b = writeBatch(db);
  b.set(doc(db, `profiles/${uid}`), data);
  if (claim) b.set(doc(db, `authorIds/${claim.id}`), { uid: claim.uid });
  return b.commit();
}

test('writer-set, editor-set and admin-set times must be within 5 minutes of the server time', async () => {
  const far = Date.now() + 3600000;
  const old = Date.now() - 3600000;
  await put('profiles/writer', { authorId: 'k3j9x2ab', consent: CONSENT, draft: DRAFT, live: DRAFT, review: NONE });
  const w = as('writer');
  for (const at of [far, old, 9e15]) await assertFails(updateDoc(doc(w, 'profiles/writer'), { removal: { at, pieces: 'anon', by: 'writer' } }));
  await assertFails(updateDoc(doc(w, 'profiles/writer'), { consent: { ...CONSENT, at: far } }));
  await assertSucceeds(updateDoc(doc(w, 'profiles/writer'), { removal: { at: Date.now(), pieces: 'anon', by: 'writer' } }));
  await assertSucceeds(updateDoc(doc(w, 'profiles/writer'), { removal: deleteField() }));
  await assertFails(updateDoc(doc(w, 'profiles/writer'), { review: { state: 'waiting', notes: [], at: far } }));
  await assertSucceeds(updateDoc(doc(w, 'profiles/writer'), { review: { state: 'waiting', notes: [], at: Date.now() } }));
  const ed = as('enEditor');
  await assertFails(updateDoc(doc(ed, 'profiles/writer'), { review: { state: 'changes', notes: [{ field: 'general', text: 'x' }], at: far } }));
  await assertFails(updateDoc(doc(ed, 'profiles/writer'), { ...approval('enEditor'), approved: { by: 'enEditor', at: far } }));
  await put('roles/both', { email: 'both@example.org', roles: { ...ROLES.writer, author: false, editor: ['en', 'ta'] } });
  await assertSucceeds(updateDoc(doc(as('both'), 'profiles/writer'), approval('both')));
  const admin = as('admin');
  const td = (at) => ({ takedown: { at, by: 'admin', reason: 'Asked by the church', pieces: 'keep' } });
  await assertFails(updateDoc(doc(admin, 'profiles/writer'), td(far)));
  await assertSucceeds(updateDoc(doc(admin, 'profiles/writer'), td(Date.now())));
  await assertFails(setDoc(doc(as('writer'), 'profiles/writer/audit/t1'), { at: far, by: 'writer', action: 'removal', fields: [] }));
});

test('a new profile claims its authorId in the same batch; an id already claimed cannot be taken', async () => {
  const w = as('writer');
  await assertFails(setDoc(doc(w, 'profiles/writer'), NEWPROFILE())); // no claim
  await assertFails(createProfile(w, 'writer', NEWPROFILE(), { id: 'k3j9x2ab', uid: 'writer2' })); // claim for someone else
  await assertFails(createProfile(w, 'writer', NEWPROFILE(), { id: 'other123', uid: 'writer' })); // claim for another id
  await assertSucceeds(createProfile(w, 'writer', NEWPROFILE()));
  await assertFails(createProfile(as('writer2'), 'writer2', NEWPROFILE())); // squatting
  await assertFails(setDoc(doc(as('writer2'), 'authorIds/k3j9x2ab'), { uid: 'writer2' }));
  await assertFails(deleteDoc(doc(as('writer'), 'authorIds/k3j9x2ab')));
  await assertFails(setDoc(doc(as('writer2'), 'authorIds/free1234'), { uid: 'writer2' })); // no profile with it
  // an admin protects a profile from before the claims
  await put('profiles/writer2', { authorId: 'legacy12', name: 'Pr. L' });
  await assertFails(setDoc(doc(as('admin'), 'authorIds/legacy12'), { uid: 'writer' }));
  await assertSucceeds(setDoc(doc(as('admin'), 'authorIds/legacy12'), { uid: 'writer2' }));
});

test('profiles are read by their writer, editors of any language and admins only', async () => {
  await put('profiles/writer', waitingProfile());
  await assertSucceeds(getDoc(doc(as('writer'), 'profiles/writer')));
  await assertSucceeds(getDoc(doc(as('enEditor'), 'profiles/writer')));
  await assertSucceeds(getDoc(doc(as('admin'), 'profiles/writer')));
  await assertFails(getDoc(doc(as('writer2'), 'profiles/writer')));
  await assertFails(getDoc(doc(as('doctrine'), 'profiles/writer')));
});

test('profile audit records: only the writer, editors and admins, a recent time and a known action', async () => {
  await put('profiles/writer', waitingProfile());
  const rec = (by, over = {}) => ({ at: Date.now(), by, action: 'submit', fields: [], ...over });
  await assertFails(setDoc(doc(as('writer2'), 'profiles/writer/audit/b1'), rec('writer2')));
  await assertFails(setDoc(doc(as('doctrine'), 'profiles/writer/audit/b2'), rec('doctrine')));
  await assertFails(setDoc(doc(as('writer'), 'profiles/writer/audit/b3'), rec('writer', { action: 'anything' })));
  await assertFails(setDoc(doc(as('writer'), 'profiles/writer/audit/b4'), rec('writer', { at: Date.now() - 3600000 })));
  await assertSucceeds(setDoc(doc(as('writer'), 'profiles/writer/audit/b5'), rec('writer')));
  await assertSucceeds(setDoc(doc(as('taEditor'), 'profiles/writer/audit/b6'), rec('taEditor', { action: 'approve' })));
  await assertSucceeds(setDoc(doc(as('admin'), 'profiles/writer/audit/b7'), rec('admin', { action: 'takedown' })));
});

// ---- requests to write ----------------------------------------------------------
const REQ = () => ({ email: 'new@example.org', name: 'Sis. Grace', langs: ['ta', 'en'], church: 'CSI Chennai',
  about: 'I teach Sunday school and would love to write.', adult: true, creed: true, at: Date.now(), state: 'waiting' });

test('anyone signed in may ask once to write; the request must be their own and well formed', async () => {
  const db = newcomer();
  await assertFails(setDoc(doc(db, 'requests/other'), REQ()));                       // not their uid
  await assertFails(setDoc(doc(db, 'requests/new'), { ...REQ(), email: 'x@example.org' }));
  await assertFails(setDoc(doc(db, 'requests/new'), { ...REQ(), state: 'declined' }));
  await assertFails(setDoc(doc(db, 'requests/new'), { ...REQ(), adult: false }));
  await assertFails(setDoc(doc(db, 'requests/new'), { ...REQ(), creed: false }));
  await assertFails(setDoc(doc(db, 'requests/new'), { ...REQ(), langs: [] }));
  await assertFails(setDoc(doc(db, 'requests/new'), { ...REQ(), langs: ['xx'] }));
  await assertFails(setDoc(doc(db, 'requests/new'), { ...REQ(), about: 'hi' }));
  await assertFails(setDoc(doc(db, 'requests/new'), { ...REQ(), about: 'a'.repeat(801) }));
  await assertFails(setDoc(doc(db, 'requests/new'), { ...REQ(), at: Date.now() - 3600000 }));
  await assertFails(setDoc(doc(db, 'requests/new'), { ...REQ(), roles: ROLES.admin }));   // no extra keys
  const unverified = env.authenticatedContext('new', { email: 'new@example.org', email_verified: false }).firestore();
  await assertFails(setDoc(doc(unverified, 'requests/new'), REQ()));
  await assertSucceeds(setDoc(doc(db, 'requests/new'), REQ()));
  await assertSucceeds(getDoc(doc(db, 'requests/new')));
  await assertFails(setDoc(doc(db, 'requests/new'), { ...REQ(), name: 'Changed' }));   // no edits after sending
  await assertFails(getDoc(doc(as('writer'), 'requests/new')));
  await assertFails(getDoc(doc(as('taEditor'), 'requests/new')));
  await assertSucceeds(getDoc(doc(as('admin'), 'requests/new')));
});

test('people with a role or an invite do not ask', async () => {
  await assertFails(setDoc(doc(as('writer'), 'requests/writer'), { ...REQ(), email: 'writer@example.org' }));
  await put('invites/new@example.org', { roles: ROLES.writer });
  await assertFails(setDoc(doc(newcomer(), 'requests/new'), REQ()));
});

test('a request never gives a role: only an admin approves, by writing roles and deleting the request', async () => {
  await put('requests/new', REQ());
  const db = newcomer();
  await assertFails(setDoc(doc(db, 'roles/new'), { email: 'new@example.org', roles: ROLES.writer }));
  await assertFails(updateDoc(doc(db, 'requests/new'), { state: 'declined', decidedAt: Date.now() }));
  await assertFails(updateDoc(doc(as('taEditor'), 'requests/new'), { state: 'declined', decidedAt: Date.now() }));
  const a = as('admin');
  const b = writeBatch(a);
  b.set(doc(a, 'roles/new'), { email: 'new@example.org', roles: ROLES.writer });
  b.delete(doc(a, 'requests/new'));
  await assertSucceeds(b.commit());
});

test('declining keeps the request so the same account cannot ask again until an admin clears it', async () => {
  await put('requests/new', REQ());
  const a = as('admin');
  await assertFails(updateDoc(doc(a, 'requests/new'), { state: 'approved', decidedAt: Date.now() }));
  await assertFails(updateDoc(doc(a, 'requests/new'), { state: 'declined', decidedAt: Date.now(), name: 'x' }));
  await assertFails(updateDoc(doc(a, 'requests/new'), { state: 'declined', decidedAt: Date.now() })); // keeps their details
  await assertSucceeds(setDoc(doc(a, 'requests/new'), { email: 'new@example.org', state: 'declined', decidedAt: Date.now() }));
  await assertFails(setDoc(doc(a, 'requests/new'), { email: 'new@example.org', state: 'declined', decidedAt: Date.now() })); // only once
  const db = newcomer();
  await assertSucceeds(getDoc(doc(db, 'requests/new')));
  await assertFails(deleteDoc(doc(db, 'requests/new')));
  await assertFails(setDoc(doc(db, 'requests/new'), REQ()));
  await assertSucceeds(deleteDoc(doc(a, 'requests/new')));          // let them ask again
  await assertSucceeds(setDoc(doc(db, 'requests/new'), REQ()));
  await assertSucceeds(deleteDoc(doc(db, 'requests/new')));         // take it back while waiting
});

test('an admin can close asking; an invited person clears their own declined request when they claim', async () => {
  await assertFails(setDoc(doc(as('writer'), 'config/desk'), { asking: false }));
  await assertSucceeds(setDoc(doc(as('admin'), 'config/desk'), { asking: false }));
  await assertFails(setDoc(doc(newcomer(), 'requests/new'), REQ()));
  await assertSucceeds(setDoc(doc(as('admin'), 'config/desk'), { asking: true }));
  await assertSucceeds(setDoc(doc(newcomer(), 'requests/new'), REQ()));
  await put('requests/new', { email: 'new@example.org', state: 'declined', decidedAt: 1 });
  await put('invites/new@example.org', { roles: ROLES.writer });
  const db = newcomer();
  const b = writeBatch(db);
  b.set(doc(db, 'roles/new'), { email: 'new@example.org', roles: ROLES.writer });
  b.delete(doc(db, 'invites/new@example.org'));
  b.delete(doc(db, 'requests/new'));
  await assertSucceeds(b.commit());
});

function assert(ok) { if (!ok) throw new Error('assertion failed'); }
}
