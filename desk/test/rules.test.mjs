// Firestore rules tests (ADR 0050). Run with the emulator:
//   npx firebase emulators:exec --only firestore --project demo-manna "node --test test/rules.test.mjs"
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, deleteDoc, getDoc, writeBatch } from 'firebase/firestore';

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

function assert(ok) { if (!ok) throw new Error('assertion failed'); }
}
