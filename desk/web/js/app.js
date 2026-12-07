// Manna Writer's Desk (ADR 0050). Plain JS modules, Firebase SDK from Google's
// CDN, no build. All user text is set with textContent, never innerHTML.
import { firebaseConfig, FIREBASE_SDK, PUBLISH_WORKFLOW_URL } from './config.js';
import { LANGS, CADENCES, validate, measureFor, size, minutes, THOUGHT_MAX } from './format.js';

const main = document.getElementById('main');
const nav = document.getElementById('nav');
const signoutBtn = document.getElementById('signout');

const LANG_NAMES = { en: 'English', ta: 'தமிழ் Tamil', es: 'Español', 'pt-BR': 'Português', fr: 'Français', ru: 'Русский', 'zh-Hans': '简体中文', de: 'Deutsch', te: 'తెలుగు Telugu', ml: 'മലയാളം Malayalam' };
const STATUS = { draft: 'Draft', submitted: 'Waiting for review', changes: 'Changes asked', approved: 'Approved', withdrawn: 'Withdrawn' };

// ---- tiny DOM helper ---------------------------------------------------------
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
  return el;
}
const show = (...nodes) => main.replaceChildren(...nodes.filter((n) => n != null && n !== false));
const say = (text) => show(h('div', { class: 'card' }, h('p', {}, text)));

// ---- Firebase ------------------------------------------------------------------
let fb, auth, db, user, roles, profile;
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);

async function loadFirebase() {
  const [app, a, f] = await Promise.all([
    import(`${FIREBASE_SDK}/firebase-app.js`),
    import(`${FIREBASE_SDK}/firebase-auth.js`),
    import(`${FIREBASE_SDK}/firebase-firestore.js`),
  ]);
  const firebase = app.initializeApp(LOCAL ? { apiKey: 'demo', authDomain: location.host, projectId: 'demo-manna' } : firebaseConfig);
  fb = { ...a, ...f };
  auth = a.getAuth(firebase);
  db = f.getFirestore(firebase);
  if (LOCAL) { // Firebase emulators, for development and tests only
    a.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    f.connectFirestoreEmulator(db, '127.0.0.1', 8080);
    // Test hook (emulator only): sign in without the Google popup.
    window.deskTestSignIn = (email) => a.signInWithCredential(auth,
      a.GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true })));
  }
}
const ref = (path) => fb.doc(db, path);
const now = () => Date.now();

async function audit(pieceId, from, to, rev, extra = {}) {
  await fb.addDoc(fb.collection(db, 'audit'), { pieceId, from, to, by: user.uid, at: now(), rev, ...extra });
}

// ---- start -------------------------------------------------------------------------
async function start() {
  if (!firebaseConfig && !LOCAL) {
    say('The Desk is not connected yet: an admin pastes the Firebase settings into js/config.js (founder step P27).');
    return;
  }
  await loadFirebase();
  signoutBtn.onclick = () => fb.signOut(auth);
  fb.onAuthStateChanged(auth, async (u) => {
    user = u;
    nav.hidden = !u; signoutBtn.hidden = !u;
    if (!u) return showSignIn();
    try { await loadRoles(); } catch (e) { return say(`Could not load your role: ${e.message}`); }
    if (!roles) return say(`Welcome, ${u.email}. You aren't invited yet. Please write to support@aelsha.in and an admin will invite you.`);
    profile = (await fb.getDoc(ref(`profiles/${u.uid}`))).data() ?? null;
    buildNav();
  });
}

function showSignIn() {
  show(h('div', { class: 'card' },
    h('h1', {}, 'Welcome to the Writer\'s Desk'),
    h('p', {}, 'Write, schedule and review Manna: a 3-minute devotion that sends readers back to the Bible. The Desk is by invitation only.'),
    h('button', { class: 'primary', onclick: () => fb.signInWithPopup(auth, new fb.GoogleAuthProvider()) }, 'Sign in with Google'),
    h('p', { class: 'muted' }, 'We keep your name, email, church and drafts only to run Manna, and delete them when you ask.')));
}

async function loadRoles() {
  const mine = await fb.getDoc(ref(`roles/${user.uid}`));
  if (mine.exists()) { roles = normRoles(mine.data().roles); return; }
  const invite = await fb.getDoc(ref(`invites/${user.email}`)).catch(() => null);
  if (!invite?.exists()) { roles = null; return; }
  // Claiming uses up the invite (the rules require both in one batch), so a
  // person an admin removes cannot claim the role again.
  const b = fb.writeBatch(db);
  b.set(ref(`roles/${user.uid}`), { email: user.email, roles: invite.data().roles });
  b.delete(ref(`invites/${user.email}`));
  await b.commit();
  roles = normRoles(invite.data().roles);
}
// editor and doctrine are lists of languages; anything else grants nothing.
const normRoles = (r) => ({ ...r, editor: Array.isArray(r.editor) ? r.editor : [], doctrine: Array.isArray(r.doctrine) ? r.doctrine : [] });

const isReviewer = () => roles.doctrine.length > 0 || roles.editor.length > 0;

function buildNav() {
  const tabs = [];
  if (roles.author) tabs.push(['My pieces', viewMine]);
  if (isReviewer()) tabs.push(['Review', viewReview]);
  tabs.push(['Calendar', viewCalendar]);
  if (roles.admin) tabs.push(['Admin', viewAdmin]);
  if (roles.author) tabs.push(['My public line', viewProfile]);
  const buttons = tabs.map(([label, fn]) => h('button', { onclick: (e) => { for (const b of nav.children) b.classList.remove('on'); e.target.classList.add('on'); fn(); } }, label));
  nav.replaceChildren(...buttons);
  // A new writer starts by setting how readers will see their name.
  (roles.author && !profile ? buttons[buttons.length - 1] : buttons[0]).click();
}

// ---- public line --------------------------------------------------------------------
function viewProfile() {
  const f = { name: h('input', { value: profile?.name ?? '' }), role: h('input', { value: profile?.role ?? '' }), ministry: h('input', { value: profile?.ministry ?? '' }), place: h('input', { value: profile?.place ?? '' }) };
  show(h('div', { class: 'card' },
    h('h2', {}, 'How readers will see your name'),
    h('p', { class: 'muted' }, 'Shown with every piece, e.g. "Pr. Anitha Joseph · Pastor · Bethel Church · Madurai, India". No email or phone.'),
    h('label', {}, 'Name'), f.name, h('label', {}, 'Role'), f.role, h('label', {}, 'Church or ministry'), f.ministry, h('label', {}, 'Place'), f.place,
    h('p', {}, h('button', { class: 'primary', onclick: async () => {
      const data = { authorId: profile?.authorId ?? randomId(), name: f.name.value.trim(), role: f.role.value.trim(), ministry: f.ministry.value.trim(), place: f.place.value.trim() };
      try { await fb.setDoc(ref(`profiles/${user.uid}`), data); profile = data; say('Saved. Thank you.'); } catch (e) { say(`Could not save: ${e.message}`); }
    } }, 'Save'))));
}
function randomId() {
  const a = crypto.getRandomValues(new Uint8Array(12));
  return [...a].map((b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
}

// ---- my pieces ------------------------------------------------------------------------
async function viewMine() {
  const q = fb.query(fb.collection(db, 'pieces'), fb.where('authorUid', '==', user.uid), fb.orderBy('date', 'desc'));
  const snap = await fb.getDocs(q);
  show(
    h('div', { class: 'row' }, h('h1', {}, 'My pieces'), h('button', { class: 'primary', onclick: () => editPiece(null) }, 'Write a new piece')),
    snap.empty ? h('p', { class: 'muted' }, 'Nothing yet. Write several and give each a date; they go out on their own once approved.') : null,
    ...snap.docs.map((d) => pieceCard(d.id, d.data(), [
      ['draft', 'changes', 'submitted', 'approved'].includes(d.data().status) && h('button', { class: 'secondary', onclick: () => editPiece(d.id, d.data()) }, 'Open'),
      d.data().status !== 'withdrawn' && h('button', { class: 'link', onclick: () => withdraw(d.id, d.data(), viewMine) }, 'Withdraw'),
    ])));
}

function pieceCard(id, p, actions = []) {
  return h('div', { class: 'card' },
    h('div', { class: 'row' }, h('span', { class: `pill ${p.status}` }, STATUS[p.status]), h('span', { class: 'muted' }, `${p.date} · ${p.cadence} · ${LANG_NAMES[p.lang]}`)),
    h('h2', {}, p.title || '(no title)'),
    h('p', { class: 'muted' }, `${p.author?.name ?? ''} · ${p.verse}`),
    p.notes ? h('p', {}, h('b', {}, 'Notes: '), p.notes) : null,
    h('div', { class: 'row' }, ...actions));
}

function editPiece(id, existing) {
  const p = existing ?? { lang: roles.editor[0] ?? 'en', cadence: 'weekly', date: '', title: '', verse: '', passage: '', reflection: '', prayer: '', thought: '', series: '', care: false };
  const f = {
    lang: h('select', {}, ...LANGS.map((l) => h('option', { value: l, selected: l === p.lang }, LANG_NAMES[l]))),
    cadence: h('select', {}, ...CADENCES.map((c) => h('option', { value: c, selected: c === p.cadence }, c))),
    date: h('input', { type: 'date', value: p.date }),
    series: h('input', { value: p.series ?? '', placeholder: 'optional, e.g. Psalms of trust' }),
    title: h('input', { value: p.title }),
    verse: h('input', { value: p.verse, placeholder: 'e.g. PHP 4:6-7' }),
    passage: h('input', { value: p.passage ?? '', placeholder: 'optional, e.g. PHP 4:4-9' }),
    reflection: h('textarea', { class: 'long' }), prayer: h('textarea', {}), thought: h('input', { value: p.thought }),
    care: h('input', { type: 'checkbox', checked: !!p.care }),
  };
  f.reflection.value = p.reflection; f.prayer.value = p.prayer;
  const counters = { reflection: h('div', { class: 'count' }), prayer: h('div', { class: 'count' }), thought: h('div', { class: 'count' }) };
  const problems = h('div', { class: 'problems' });
  const preview = h('div', { class: 'card preview' });

  const read = () => ({ ...p, lang: f.lang.value, cadence: f.cadence.value, date: f.date.value, series: f.series.value.trim(), title: f.title.value.trim(), verse: f.verse.value.trim().toUpperCase(), passage: f.passage.value.trim().toUpperCase(), reflection: f.reflection.value.trim(), prayer: f.prayer.value.trim(), thought: f.thought.value.trim(), care: f.care.checked, author: { id: profile?.authorId ?? 'pending0', name: profile?.name ?? '' } });
  const refresh = () => {
    const d = read(); const m = measureFor(d.lang); const unit = m.unit === 'chars' ? 'characters' : 'words';
    for (const k of ['reflection', 'prayer']) {
      const n = size(d[k], d.lang); const [lo, hi] = m[k];
      counters[k].textContent = `${n} ${unit} (${lo}–${hi})`; counters[k].classList.toggle('bad', n < lo || n > hi);
    }
    counters.thought.textContent = `${[...d.thought].length} / ${THOUGHT_MAX(d.lang)}`;
    const list = validate(d);
    problems.replaceChildren(...list.map((x) => h('div', {}, '• ', x)));
    preview.replaceChildren(h('p', { class: 'muted' }, `Preview · about ${minutes(d)} min`), h('h2', {}, d.title), h('p', { class: 'thought' }, d.thought),
      h('p', { class: 'verse' }, `${d.verse}: readers see this verse from their own Bible`),
      ...d.reflection.split(/\n\s*\n/).map((para) => h('p', {}, para)), h('div', { class: 'prayer' }, d.prayer), h('p', { class: 'muted' }, profile?.name ?? ''));
    return list;
  };
  for (const el of Object.values(f)) el.addEventListener('input', refresh);

  const save = async (status) => {
    const d = read();
    if (status === 'submitted' && refresh().length) return;
    const was = existing?.status ?? 'new';
    const rev = existing ? (existing.status === 'approved' ? existing.rev + 1 : existing.rev) : 1;
    const data = { authorUid: user.uid, author: { id: profile.authorId, name: profile.name, ...(profile.role && { role: profile.role }), ...(profile.ministry && { ministry: profile.ministry }), ...(profile.place && { place: profile.place }) },
      lang: d.lang, cadence: d.cadence, date: d.date, title: d.title, verse: d.verse, passage: d.passage, reflection: d.reflection, prayer: d.prayer, thought: d.thought,
      series: d.series, care: d.care, status, rev, approvals: { editor: null, doctrine: null }, notes: existing?.notes ?? '', updatedAt: now() };
    try {
      const pieceId = id ?? fb.doc(fb.collection(db, 'pieces')).id;
      const b = fb.writeBatch(db);
      b.set(ref(`pieces/${pieceId}`), data);
      if (existing?.status === 'approved') b.delete(ref(`slots/${slotKey(existing)}`));
      await b.commit();
      await audit(pieceId, was, status, rev);
      viewMine();
    } catch (e) { problems.textContent = `Could not save: ${e.message}`; }
  };

  show(h('div', { class: 'card' },
    h('h1', {}, id ? 'Edit piece' : 'New piece'),
    existing?.status === 'approved' ? h('p', { class: 'problems' }, 'This piece is approved. Saving a change sends it back for review.') : null,
    !profile ? h('p', { class: 'problems' }, 'First fill in "My public line".') : null,
    h('div', { class: 'row' }, h('div', {}, h('label', {}, 'Language'), f.lang), h('div', {}, h('label', {}, 'How often'), f.cadence), h('div', {}, h('label', {}, 'Release date'), f.date),
      h('button', { class: 'link', onclick: async () => { f.date.value = await nextFreeDate(f.lang.value, f.cadence.value); refresh(); } }, 'Next free date')),
    h('label', {}, 'Series'), f.series, h('label', {}, 'Title (2–8 words)'), f.title,
    h('div', { class: 'row' }, h('div', {}, h('label', {}, 'Key verse (1–3 verses)'), f.verse), h('div', {}, h('label', {}, 'Wider passage'), f.passage)),
    h('label', {}, 'Reflection: a real-life story or insight tied to the verse'), f.reflection, counters.reflection,
    h('label', {}, 'Prayer'), f.prayer, counters.prayer,
    h('label', {}, "Today's Thought (one line)"), f.thought, counters.thought,
    h('label', {}, f.care, ' Care topic (grief, abuse, despair): a second editor reads it and the app adds a "talk to someone you trust" line'),
    problems,
    h('div', { class: 'row' }, h('button', { class: 'secondary', disabled: !profile, onclick: () => save('draft') }, 'Save draft'), h('button', { class: 'primary', disabled: !profile, onclick: () => save('submitted') }, 'Send for review')),
    h('p', { class: 'muted' }, 'Quote Scripture only from the KJV or Tamil O.V., or give the reference. No links, phone numbers or emails.')),
  preview);
  refresh();
}

const slotKey = (p) => `${p.lang}_${p.cadence}_${p.date}`;
const iso = (d) => d.toISOString().slice(0, 10);
function candidates(cadence, n) {
  const out = []; const d = new Date(); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() + 3);
  while (out.length < n) {
    if (cadence === 'daily') out.push(iso(d));
    else if (cadence === 'weekly' && d.getUTCDay() === 1) out.push(iso(d));
    else if (cadence === 'monthly' && d.getUTCDate() === 1) out.push(iso(d));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}
async function nextFreeDate(lang, cadence) {
  for (const date of candidates(cadence, 60)) {
    if (!(await fb.getDoc(ref(`slots/${slotKey({ lang, cadence, date })}`))).exists()) return date;
  }
  return '';
}

async function withdraw(id, p, back) {
  if (!confirm(`Withdraw "${p.title}"? It leaves the app at the next publish and phones delete it at their next refresh.`)) return;
  const b = fb.writeBatch(db);
  b.update(ref(`pieces/${id}`), { status: 'withdrawn', updatedAt: now() });
  await b.commit();
  if (p.status === 'approved') await fb.deleteDoc(ref(`slots/${slotKey(p)}`)).catch(() => {});
  await audit(id, p.status, 'withdrawn', p.rev);
  back();
}

// ---- review ------------------------------------------------------------------------------
async function viewReview() {
  const langs = LANGS.filter((l) => roles.editor.includes(l) || roles.doctrine.includes(l));
  const docs = [];
  for (const l of langs) {
    const q = fb.query(fb.collection(db, 'pieces'), fb.where('lang', '==', l), fb.where('status', '==', 'submitted'), fb.orderBy('date'));
    docs.push(...(await fb.getDocs(q)).docs);
  }
  const mineToDo = docs.filter((d) => {
    const p = d.data(); const a = p.approvals;
    if (p.authorUid === user.uid || a.editor === user.uid || a.doctrine === user.uid) return false;
    return (roles.editor.includes(p.lang) && !a.editor) || (roles.doctrine.includes(p.lang) && !a.doctrine);
  });
  show(h('h1', {}, 'Waiting for review'),
    mineToDo.length ? null : h('p', { class: 'muted' }, 'Nothing waiting. Thank you.'),
    ...mineToDo.map((d) => reviewCard(d.id, d.data())));
}

function reviewCard(id, p) {
  const asEditor = roles.editor.includes(p.lang) && !p.approvals.editor && p.approvals.doctrine !== user.uid;
  const asDoctrine = roles.doctrine.includes(p.lang) && !p.approvals.doctrine && p.approvals.editor !== user.uid;
  const notes = h('textarea', { placeholder: 'Notes for the writer (kind and specific)' });
  const checks = ['Verse read in context; the point stands in the KJV / O.V. wording', 'Quotes only from the app\'s Bibles, or references', 'Nothing from the "never" list; no fear or shame', 'Story has consent or cannot be identified']
    .map((t) => h('label', {}, h('input', { type: 'checkbox' }), ' ', t));
  const approve = async (field) => {
    if (checks.some((c) => !c.querySelector('input').checked)) return alert('Please tick every check first.');
    const other = field === 'editor' ? p.approvals.doctrine : p.approvals.editor;
    const b = fb.writeBatch(db);
    if (other) {
      b.update(ref(`pieces/${id}`), { [`approvals.${field}`]: user.uid, status: 'approved', notes: notes.value.trim() || p.notes, updatedAt: now() });
      b.set(ref(`slots/${slotKey(p)}`), { pieceId: id });
    } else {
      b.update(ref(`pieces/${id}`), { [`approvals.${field}`]: user.uid, updatedAt: now() });
    }
    try { await b.commit(); await audit(id, 'submitted', other ? 'approved' : 'submitted', p.rev); viewReview(); }
    catch (e) { alert(e.code === 'permission-denied' && other ? 'That calendar slot is already taken. Ask the writer to pick another date.' : `Could not save: ${e.message}`); }
  };
  const sendBack = async () => {
    if (!notes.value.trim()) return alert('Please write what to change.');
    await fb.updateDoc(ref(`pieces/${id}`), { status: 'changes', approvals: { editor: null, doctrine: null }, notes: notes.value.trim(), updatedAt: now() });
    await audit(id, 'submitted', 'changes', p.rev); viewReview();
  };
  return h('div', { class: 'card' },
    pieceCard(id, p),
    h('div', { class: 'preview' }, h('p', { class: 'muted' }, `Key verse ${p.verse}${p.passage ? ` · passage ${p.passage}` : ''}${p.series ? ` · series ${p.series}` : ''}`), h('p', { class: 'thought' }, p.thought), ...p.reflection.split(/\n\s*\n/).map((x) => h('p', {}, x)), h('div', { class: 'prayer' }, p.prayer)),
    h('p', { class: 'muted' }, `Language editor: ${p.approvals.editor ? 'approved' : 'waiting'} · Doctrine: ${p.approvals.doctrine ? 'approved' : 'waiting'}${p.care ? ' · CARE TOPIC: read with the care checklist' : ''}`),
    ...checks, notes,
    h('div', { class: 'row' },
      asEditor && h('button', { class: 'primary', onclick: () => approve('editor') }, 'Approve as language editor'),
      asDoctrine && h('button', { class: 'primary', onclick: () => approve('doctrine') }, 'Approve as doctrine reviewer'),
      h('button', { class: 'secondary', onclick: sendBack }, 'Send back with notes')));
}

// ---- calendar ------------------------------------------------------------------------------
async function viewCalendar() {
  const pick = h('select', {}, ...LANGS.map((l) => h('option', { value: l }, LANG_NAMES[l])));
  const cad = h('select', {}, ...CADENCES.map((c) => h('option', { value: c, selected: c === 'weekly' }, c)));
  const grid = h('div', { class: 'cal' });
  const draw = async () => {
    grid.replaceChildren(h('div', {}, 'Loading…'));
    const dates = candidates(cad.value, cad.value === 'daily' ? 42 : cad.value === 'weekly' ? 16 : 6);
    const cells = await Promise.all(dates.map(async (date) => {
      const filled = (await fb.getDoc(ref(`slots/${slotKey({ lang: pick.value, cadence: cad.value, date })}`))).exists();
      return h('div', { class: filled ? 'filled' : 'open' }, date, h('br'), filled ? 'Filled' : 'Open');
    }));
    grid.replaceChildren(...cells);
  };
  pick.onchange = draw; cad.onchange = draw;
  show(h('h1', {}, 'Calendar'), h('p', { class: 'muted' }, 'Approved pieces fill a slot. Open slots need a writer; the app shows an earlier or reserve piece meanwhile, never an empty page.'),
    h('div', { class: 'row' }, pick, cad), grid);
  draw();
}

// ---- admin ------------------------------------------------------------------------------------
async function viewAdmin() {
  const email = h('input', { type: 'email', placeholder: 'their Google email' });
  const boxes = { author: h('input', { type: 'checkbox', checked: true }), admin: h('input', { type: 'checkbox' }) };
  const langBoxes = () => LANGS.map((l) => h('label', {}, h('input', { type: 'checkbox', value: l }), ' ', LANG_NAMES[l]));
  const edLangs = langBoxes();
  const docLangs = langBoxes();
  const picked = (list) => list.filter((x) => x.querySelector('input').checked).map((x) => x.querySelector('input').value);
  const invite = async () => {
    const e = email.value.trim().toLowerCase(); if (!e) return;
    const r = { author: boxes.author.checked, admin: boxes.admin.checked, editor: picked(edLangs), doctrine: picked(docLangs) };
    await fb.setDoc(ref(`invites/${e}`), { roles: r }); alert(`Invited ${e}. They sign in with that Google account.`); viewAdmin();
  };
  const describe = (r) => { const n = normRoles(r); return [n.author && 'writer', n.admin && 'admin', n.editor.length && `editor: ${n.editor.join(', ')}`, n.doctrine.length && `doctrine: ${n.doctrine.join(', ')}`].filter(Boolean).join(' · ') || 'no roles'; };
  // Removing a person deletes their roles and any invite for their email, so it sticks.
  const remove = async (uid, e) => {
    if (!confirm(`Remove ${e} from the Desk? Their pieces stay; they can no longer sign in to work.`)) return;
    const b = fb.writeBatch(db);
    if (uid) b.delete(ref(`roles/${uid}`));
    b.delete(ref(`invites/${e}`));
    await b.commit(); viewAdmin();
  };
  const people = h('div');
  const loadPeople = async () => {
    const [rs, inv] = await Promise.all([fb.getDocs(fb.collection(db, 'roles')), fb.getDocs(fb.collection(db, 'invites'))]);
    people.replaceChildren(
      ...rs.docs.map((d) => h('div', { class: 'row' }, `${d.data().email} (${describe(d.data().roles)})`,
        d.id !== user.uid && h('button', { class: 'danger', onclick: () => remove(d.id, d.data().email) }, 'Remove'))),
      ...inv.docs.map((d) => h('div', { class: 'row' }, `${d.id} (invited, ${describe(d.data().roles)})`,
        h('button', { class: 'secondary', onclick: () => remove(null, d.id) }, 'Cancel invite'))));
  };
  const lang = h('select', {}, ...LANGS.map((l) => h('option', { value: l }, LANG_NAMES[l])));
  const list = h('div');
  const load = async () => {
    const q = fb.query(fb.collection(db, 'pieces'), fb.where('lang', '==', lang.value), fb.orderBy('date', 'desc'), fb.limit(60));
    const snap = await fb.getDocs(q);
    list.replaceChildren(...snap.docs.map((d) => pieceCard(d.id, d.data(), [
      d.data().status !== 'withdrawn' && h('button', { class: 'secondary', onclick: () => withdraw(d.id, d.data(), load) }, 'Withdraw'),
      h('button', { class: 'danger', onclick: () => removeForever(d.id, d.data(), load) }, 'Delete permanently'),
    ])));
  };
  lang.onchange = load;
  show(h('h1', {}, 'Admin'),
    h('div', { class: 'card' }, h('h2', {}, 'Invite someone'), email,
      h('label', {}, boxes.author, ' Writer'), h('label', {}, boxes.admin, ' Admin'),
      h('p', { class: 'muted' }, 'Language editor for:'), ...edLangs,
      h('p', { class: 'muted' }, 'Doctrine reviewer for:'), ...docLangs, h('p', {}, h('button', { class: 'primary', onclick: invite }, 'Send invite'))),
    h('div', { class: 'card' }, h('h2', {}, 'People'), people),
    h('div', { class: 'card' }, h('h2', {}, 'Publish now'), h('p', {}, 'Pieces go out twice a day. To publish or remove something at once, open the publisher on GitHub and press "Run workflow".'),
      h('a', { href: PUBLISH_WORKFLOW_URL, target: '_blank', rel: 'noopener' }, 'Open the publisher')),
    h('div', { class: 'card' }, h('h2', {}, 'All pieces'), h('p', { class: 'muted' }, 'Withdraw takes a piece off phones at their next refresh. Delete permanently also erases it from the Desk.'), lang, list));
  load();
  loadPeople();
}

async function removeForever(id, p, back) {
  if (!confirm(`Delete "${p.title}" permanently? This cannot be undone.`)) return;
  if (p.status !== 'withdrawn') await withdraw(id, { ...p }, () => {});
  await fb.deleteDoc(ref(`pieces/${id}`));
  // lang and date let the publisher list the id as withdrawn in the right language.
  await audit(id, 'withdrawn', 'deleted', p.rev, { lang: p.lang, date: p.date });
  back();
}

start().catch((e) => say(`Something went wrong: ${e.message}`));
