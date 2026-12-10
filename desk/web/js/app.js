// Manna Writer's Desk (ADR 0050). Plain JS modules, Firebase SDK from Google's
// CDN, no build. All user text is set with textContent, never innerHTML.
import { firebaseConfig, FIREBASE_SDK, PUBLISH_WORKFLOW_URL } from './config.js';
import { writerLangs, langChoices, langFilters, byLang } from './langpick.js';
import {
  LANGS, CADENCES, validate, measureFor, size, minutes, THOUGHT_MAX, emphasisParts, emphasisHints,
  BOOKS, TITLES, NAME_MAX, LINE_MAX, PROFILE_POLICY, parseRef, plainProblems, validateProfile,
} from './format.js';
import {
  LANG_NAMES, TITLE_LABELS, TITLE_SHORT, COLOUR_NAMES, fieldLabel, bookName, verseLabel, verseRef, normaliseDraft, startingDraft,
  needsConsent, profileDiff, changedBioLangs, diffWords, profileStatus, approvalBlock, approvalUpdate, changesUpdate,
  removalValue, takedownValue, snapshotFor, pieceAuthor, bioLangs, monogram, counter, bioCounter, kindHints, bioHints, autoChecks, countryOptions,
} from './about.js';
import {
  chapters, verses, counts, pickVerse, pickPassage, verseChoices, passageChoices, MORE_MAX,
} from './versepick.js';

const main = document.getElementById('main');
const nav = document.getElementById('nav');
const signoutBtn = document.getElementById('signout');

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
// The languages of the writer's own pieces, kept from My pieces for the editor and calendar.
let myPieceLangsSeen = [];
const myLangs = () => writerLangs(profile, myPieceLangsSeen, roles);
const langsLine = () => h('p', { class: 'langs-line' }, h('b', {}, `Manna in ${LANGS.length} languages. `),
  `${LANGS.map((l) => LANG_NAMES[l]).join(', ')}. Write in a language you know well; each piece goes to readers of that language, in the app and on aelsha.in.`);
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
  if (roles.author) tabs.push(['About me', viewProfile]);
  const buttons = tabs.map(([label, fn]) => h('button', { onclick: (e) => { for (const b of nav.children) b.classList.remove('on'); e.target.classList.add('on'); fn(); } }, label));
  nav.replaceChildren(...buttons);
  // A new writer (or one asked to agree to a new policy) starts on About me.
  (roles.author && needsConsent(profile) ? buttons[buttons.length - 1] : buttons[0]).click();
}

// ---- About me (writer profiles, ADR 0051) ----------------------------------------------
const CONSENT_TEXT = 'Your name and what you write here will be public in the Aelsha Firstfruit app and on aelsha.in, worldwide. It shows that you are a Christian. Once public, others may save or copy it. Removing it here cannot reach those copies. You can change or remove your page here any time.';
const FAITH_LINE = 'Shares the faith of the Apostles\' and Nicene Creeds.';
const NO_CONTACT = 'Writers can\'t be contacted here. If you need someone now, talk to a pastor or an adult you trust.';
const SAVE_ERROR = 'We could not save. Nothing was lost; try again.';
const NEVER_SEEN = 'Photo, email, phone, links, donations, how many read you, when you last wrote, when you changed this page.';
const PUBLIC_SEEN = 'Display name, title, role, ministry, country, verse, your story in that language, monogram, the languages you write in, and the faith statement line.';

const profileRef = (uid = user.uid) => ref(`profiles/${uid}`);
async function loadProfile() { profile = (await fb.getDoc(profileRef())).data() ?? null; return profile; }
// Every profile decision leaves a create-only record (profiles/{uid}/audit), in the same batch.
function auditIn(b, uid, action, fields = []) {
  b.set(fb.doc(fb.collection(db, `profiles/${uid}/audit`)), { at: now(), by: user.uid, action, fields });
}
const chip = (kind, label) => h('span', { class: `pill p-${kind}` }, label);
const localKey = () => `manna-about-${user.uid}`;
const keepLocal = (d) => { try { localStorage.setItem(localKey(), JSON.stringify(d)); } catch { /* private mode */ } };
let flash = '';

async function viewProfile() {
  try { await loadProfile(); } catch (e) { return say(`Could not load your page: ${e.message}`); }
  const st = profileStatus(profile);
  if (st.kind === 'takedown') return show(takedownNotice(profile.takedown));
  if (st.kind === 'removal') return show(removalPending());
  if (st.kind === 'removed') return show(h('div', { class: 'card' }, chip('removed', 'Removed'), h('p', {}, 'Thank you for every word you shared. Your page has left phones and the website.')));
  if (needsConsent(profile)) return show(consentScreen());
  return aboutForm();
}

function consentScreen() {
  const agree = h('input', { type: 'checkbox', id: 'pf-agree' });
  const adult = h('input', { type: 'checkbox', id: 'pf-adult' });
  const hint = h('p', { class: 'muted' }, 'Tick both to continue.');
  const msg = h('p', { class: 'hint', 'aria-live': 'polite' });
  const go = h('button', { class: 'primary', disabled: true, onclick: async () => {
    const consent = { at: now(), policy: PROFILE_POLICY, adult: true };
    try {
      const b = fb.writeBatch(db);
      if (profile) b.update(profileRef(), { consent });
      else {
        // The author id is claimed in the same batch (authorIds/{id}), so no one else can take it.
        const authorId = randomId();
        b.set(profileRef(), { authorId, consent, review: { state: 'none', notes: [], at: now() } });
        b.set(ref(`authorIds/${authorId}`), { uid: user.uid });
      }
      auditIn(b, user.uid, 'consent', ['consent']);
      await b.commit();
      viewProfile();
    } catch { msg.textContent = SAVE_ERROR; }
  } }, 'Continue');
  const sync = () => { go.disabled = !(agree.checked && adult.checked); hint.hidden = !go.disabled; };
  agree.onchange = sync; adult.onchange = sync;
  return h('div', { class: 'card' },
    h('h1', {}, 'About me'),
    profile?.consent ? h('p', { class: 'muted' }, 'The wording below changed since you last agreed, so we ask once more.') : null,
    h('p', { class: 'lead' }, CONSENT_TEXT),
    h('label', { class: 'check' }, agree, 'I agree'),
    h('label', { class: 'check' }, adult, 'I am 18 or older'),
    hint, h('p', {}, go), msg);
}

async function myPieceLangs() {
  try {
    const snap = await fb.getDocs(fb.query(fb.collection(db, 'pieces'), fb.where('authorUid', '==', user.uid)));
    return [...new Set(snap.docs.map((d) => d.data().lang))];
  } catch { return []; }
}

const countryName = (() => {
  let names = null;
  try { names = new Intl.DisplayNames(['en'], { type: 'region' }); } catch { names = null; }
  return (code) => (code ? names?.of(code) ?? code : '');
})();

/** The App and Website previews of a draft (textContent only). */
function previewOf(d, tab, lang, large, pieceLangs) {
  const name = [TITLE_SHORT[d.title], d.name].filter(Boolean).join(' ') || 'Your name';
  const line = [d.role, d.ministry, countryName(d.country)].filter(Boolean).join(' · ');
  const bio = d.bios[lang] ?? '';
  const verse = d.verse ? h('div', { class: 'verse' }, `${verseLabel(d.verse)} (the reader sees the words from their own Bible)`) : null;
  const bioParas = bio ? bio.split('\n').map((p) => h('p', { lang }, p)) : [];
  if (tab === 'website') {
    return h('div', { class: `site-box${large ? ' large' : ''}` },
      h('div', { class: 'eyebrow' }, 'About the writer'),
      h('div', { class: 'writer' }, h('span', { class: `mono web w${d.colour}`, 'aria-hidden': 'true' }, monogram(d.name)),
        h('div', {}, h('b', {}, name), line ? h('span', { class: 'muted' }, line) : null)),
      verse, ...bioParas,
      h('p', { class: 'small' }, FAITH_LINE), h('p', { class: 'small muted' }, NO_CONTACT),
      h('span', { class: 'fake-button' }, 'More from this writer'));
  }
  return h('div', { class: `sheet${large ? ' large' : ''}` },
    h('div', { class: 'small muted center' }, 'About the writer'),
    h('div', { class: `mono big c${d.colour}`, 'aria-hidden': 'true' }, monogram(d.name)),
    h('div', { class: 'pv-name' }, name),
    line ? h('div', { class: 'muted center' }, line) : null,
    d.verse ? h('div', { class: 'small muted' }, 'A verse that shaped this writer') : null, verse,
    bio ? h('div', { class: 'small muted' }, 'In their words') : null, ...bioParas,
    pieceLangs.length ? h('p', { class: 'small muted' }, `Writes in ${pieceLangs.map((l) => LANG_NAMES[l]).join(', ')}`) : null,
    h('p', { class: 'small' }, FAITH_LINE), h('p', { class: 'small muted' }, NO_CONTACT),
    h('span', { class: 'fake-button' }, 'Close'));
}

async function aboutForm() {
  const st = profileStatus(profile);
  const waiting = st.kind === 'waiting';
  let local = null;
  try { local = JSON.parse(localStorage.getItem(localKey()) ?? 'null'); } catch { local = null; }
  const start = !waiting && local ? { ...startingDraft(profile), ...local } : startingDraft(profile);
  const pieceLangs = await myPieceLangs();

  const msg = h('p', { class: 'hint', 'aria-live': 'polite' }, flash); flash = '';
  const field = (id, label, input, ...after) => h('div', { class: 'field' }, h('label', { for: id }, label), input, ...after);
  const f = {
    name: h('input', { id: 'pf-name', autocomplete: 'nickname' }),
    title: h('select', { id: 'pf-title' }, h('option', { value: '' }, 'None'), ...TITLES.map((t) => h('option', { value: t }, TITLE_LABELS[t]))),
    role: h('input', { id: 'pf-role' }),
    ministry: h('input', { id: 'pf-ministry' }),
    country: h('select', { id: 'pf-country' }, h('option', { value: '' }, 'Prefer not to say'), ...countryOptions().map((c) => h('option', { value: c.code }, c.name))),
    book: h('select', { id: 'pf-book' }, h('option', { value: '' }, 'No verse yet'), ...BOOKS.map((b) => h('option', { value: b }, bookName(b)))),
    chapter: h('input', { id: 'pf-chapter', type: 'number', min: 1, max: 150, inputmode: 'numeric' }),
    from: h('input', { id: 'pf-from', type: 'number', min: 1, max: 176, inputmode: 'numeric' }),
    count: h('select', { id: 'pf-count' }, ...[1, 2, 3].map((n) => h('option', { value: n }, n === 1 ? 'one verse' : `${n} verses`))),
  };
  f.name.value = start.name ?? ''; f.title.value = start.title ?? ''; f.role.value = start.role ?? '';
  f.ministry.value = start.ministry ?? ''; f.country.value = start.country ?? '';
  const v = parseRef(start.verse);
  if (v) { f.book.value = v.book; f.chapter.value = v.chapter; f.from.value = v.verseFrom ?? ''; f.count.value = String((v.verseTo ?? v.verseFrom) - v.verseFrom + 1); }
  const verseShown = h('p', { class: 'muted' });

  // One-line fields: grey counter, amber near the limit; kind checks on blur.
  const counters = {}; const hints = {};
  for (const [k, max] of [['name', NAME_MAX], ['role', LINE_MAX], ['ministry', LINE_MAX]]) {
    counters[k] = h('div', { class: 'count' }); hints[k] = h('div', { class: 'hint', 'aria-live': 'polite' });
    const lineHints = (onlyFewer) => {
      const c = counter(f[k].value, max);
      const now = kindHints([...plainProblems(k, f[k].value.trim()), ...(c.over ? [`${k}: at most ${max} characters (now ${c.n})`] : [])]);
      const shown = [...hints[k].children].map((x) => x.textContent);
      if (!onlyFewer || now.length < shown.length) hints[k].replaceChildren(...now.filter((t) => !onlyFewer || shown.includes(t)).map((t) => h('div', {}, t)));
    };
    f[k].addEventListener('input', () => lineHints(true));
    f[k].addEventListener('blur', () => lineHints(false));
  }

  // Bios: one tab per language the writer works in.
  const bioBox = {}; const bioCount = {}; const bioHint = {};
  const tabs = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Your story, by language' });
  const panes = h('div');
  let current = null; let previewLang = null;
  const addLang = h('select', { id: 'pf-addlang', 'aria-label': 'Add a language' });
  const fillAddLang = () => addLang.replaceChildren(h('option', { value: '' }, '+ Add a language'), ...LANGS.filter((l) => !bioBox[l]).map((l) => h('option', { value: l }, LANG_NAMES[l])));
  const pick = (lang) => {
    current = lang; previewLang = lang;
    for (const b of tabs.children) { const on = b.dataset.lang === lang; b.setAttribute('aria-selected', String(on)); b.classList.toggle('on', on); }
    for (const p of panes.children) p.hidden = p.dataset.lang !== lang;
    refresh();
  };
  const addBio = (lang, text = '') => {
    const ta = h('textarea', { id: `pf-bio-${lang}`, lang, rows: 7 });
    ta.value = text;
    bioBox[lang] = ta; bioCount[lang] = h('div', { class: 'count' }); bioHint[lang] = h('div', { class: 'hint', 'aria-live': 'polite' });
    // New hints appear on blur; a hint that no longer applies goes at once, so nothing moves under the next click.
    const showHints = (onlyFewer) => {
      const now = bioHints(ta.value, lang); const shown = [...bioHint[lang].children].map((c) => c.textContent);
      if (!onlyFewer || now.length < shown.length) bioHint[lang].replaceChildren(...now.filter((t) => !onlyFewer || shown.includes(t)).map((t) => h('div', {}, t)));
    };
    ta.addEventListener('input', () => { showHints(true); refresh(); });
    ta.addEventListener('blur', () => showHints(false));
    panes.append(h('div', { role: 'tabpanel', 'data-lang': lang },
      h('label', { for: ta.id }, `Your story in ${LANG_NAMES[lang]}`), ta, bioCount[lang], bioHint[lang]));
    tabs.append(h('button', { type: 'button', role: 'tab', class: 'tab', 'data-lang': lang, onclick: () => pick(lang) }, LANG_NAMES[lang]));
    fillAddLang();
  };
  addLang.onchange = () => { const l = addLang.value; if (l) { addBio(l); pick(l); } };

  const swatches = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Monogram colour' },
    ...COLOUR_NAMES.map((name, i) => h('label', { class: `swatch c${i}` },
      h('input', { type: 'radio', name: 'pf-colour', value: i, checked: i === (start.colour ?? 0) }), h('span', { class: 'sr' }, name))));
  const mono = h('span', { class: 'mono', 'aria-hidden': 'true' });

  const read = () => normaliseDraft({
    name: f.name.value, title: f.title.value, role: f.role.value, ministry: f.ministry.value, country: f.country.value,
    verse: f.book.value ? verseRef(f.book.value, f.chapter.value, f.from.value, f.count.value) : null,
    bios: Object.fromEntries(Object.entries(bioBox).map(([l, t]) => [l, t.value])),
    colour: Number(swatches.querySelector('input:checked')?.value ?? 0),
  });

  let pvTab = 'app'; let large = false;
  const pvBox = h('div', { class: 'pv-frame' });
  const pvTabs = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Preview' },
    ...[['app', 'App'], ['website', 'Website']].map(([k, label]) => h('button', { type: 'button', role: 'tab', class: 'tab', 'data-k': k, onclick: () => { pvTab = k; refresh(); } }, label)));
  const largeBox = h('input', { type: 'checkbox', onchange: (e) => { large = e.target.checked; refresh(); } });
  const problems = h('div', { class: 'hint', 'aria-live': 'polite' });

  function refresh() {
    const d = read();
    for (const [k, max] of [['name', NAME_MAX], ['role', LINE_MAX], ['ministry', LINE_MAX]]) {
      const c = counter(f[k].value, max); counters[k].textContent = c.text; counters[k].classList.toggle('near', c.near);
    }
    for (const [l, ta] of Object.entries(bioBox)) {
      const c = bioCounter(ta.value, l); bioCount[l].textContent = c.text; bioCount[l].classList.toggle('near', c.near);
    }
    verseShown.textContent = d.verse ? `${verseLabel(d.verse)}, shown in the reader's Bible` : f.book.value ? 'Choose the chapter and the first verse.' : '';
    mono.textContent = monogram(d.name); mono.className = `mono c${d.colour}`;
    for (const b of pvTabs.children) { const on = b.dataset.k === pvTab; b.setAttribute('aria-selected', String(on)); b.classList.toggle('on', on); }
    pvBox.replaceChildren(previewOf(d, pvTab, previewLang ?? 'en', large, pieceLangs));
    return d;
  }
  for (const el of [...Object.values(f), swatches]) { el.addEventListener('input', () => refresh()); el.addEventListener('change', () => refresh()); }

  const save = async (send) => {
    const d = read();
    problems.replaceChildren();
    if (!d.name) { problems.textContent = 'Please add a display name first. It is the only thing needed.'; f.name.focus(); return; }
    if (send) {
      const list = validateProfile(d);
      if (list.length) {
        problems.replaceChildren(h('div', {}, 'A few things to look at before sending:'),
          ...list.map((p) => { const k = p.split(':')[0]; return h('div', {}, `${fieldLabel(k)}: ${kindHints([p], k.slice(5)).join(' ')}`); }));
        return;
      }
    }
    if (!navigator.onLine) { keepLocal(d); msg.textContent = 'You are offline. Your draft is kept on this device.'; return; }
    try {
      const b = fb.writeBatch(db);
      b.update(profileRef(), send ? { draft: d, review: { state: 'waiting', notes: [], at: now() } } : { draft: d });
      if (send) auditIn(b, user.uid, 'submit', profileDiff(profile.live, d).map((x) => x.field));
      await b.commit();
      try { localStorage.removeItem(localKey()); } catch { /* ignore */ }
      flash = send ? 'Sent for review. Thank you.' : 'Draft saved. Only you can see it.';
      viewProfile();
    } catch { keepLocal(d); msg.textContent = SAVE_ERROR; }
  };
  const withdrawRequest = async () => {
    try {
      const b = fb.writeBatch(db);
      b.update(profileRef(), { review: { state: 'none', notes: [], at: now() } });
      auditIn(b, user.uid, 'withdraw-request');
      await b.commit(); viewProfile();
    } catch { msg.textContent = SAVE_ERROR; }
  };

  const notes = profile.review?.notes ?? [];
  const sec = (n, title, ...kids) => h('section', { class: 'card' }, h('h2', {}, `${n} ${title}`), ...kids);
  const form = h('div', { class: 'about-form' },
    sec(1, 'Name & calling',
      field('pf-name', 'Display name *', f.name, counters.name, hints.name),
      h('p', { class: 'muted small' }, 'How you would like to be known. Initials are fine. It need not be your legal name.'),
      field('pf-title', 'Title', f.title),
      field('pf-role', 'Role', f.role, counters.role, hints.role),
      h('p', { class: 'muted small' }, 'For example: Youth pastor, Bible teacher.'),
      field('pf-ministry', 'Church or ministry', f.ministry, counters.ministry, hints.ministry),
      h('p', { class: 'muted small' }, 'Leave blank if naming your church could put you or it at risk.'),
      field('pf-country', 'Country', f.country),
      h('p', { class: 'muted small' }, 'A country only, or none. Never a city or village.')),
    sec(2, 'The verse that shaped me',
      h('p', { class: 'muted small' }, 'Which verse has held you? Readers will see it in their own Bible.'),
      field('pf-book', 'Book', f.book),
      h('div', { class: 'row' }, field('pf-chapter', 'Chapter', f.chapter), field('pf-from', 'Verse', f.from), field('pf-count', 'How many', f.count)),
      verseShown),
    sec(3, 'Your story, by language',
      h('p', { class: 'muted small' }, 'Readers meet Christ in your pieces. Here they only need to know who you are. Titles and degrees can stay out.'),
      h('ol', { class: 'prompts' },
        h('li', {}, 'How has the Lord met you or walked with you? One or two sentences.', h('span', { class: 'example' }, 'e.g. "I came to Christ through a neighbour\'s prayer."')),
        h('li', {}, 'What would you like readers to carry from your pieces?', h('span', { class: 'example' }, 'e.g. "That God\'s Word is enough for today."')),
        h('li', {}, 'Where do you serve, in words you are happy for anyone to read?')),
      h('div', { class: 'row' }, tabs, addLang), panes,
      h('p', { class: 'muted small' }, 'Share what God showed you more than what happened to you. Say only what you would say from the pulpit. Change or remove it any time.')),
    sec(4, 'Monogram', h('div', { class: 'row' }, mono, swatches)),
    h('details', { class: 'card' }, h('summary', {}, 'What readers never see'),
      h('p', {}, NEVER_SEEN), h('p', { class: 'muted' }, `Public: ${PUBLIC_SEEN}`)));
  if (waiting) for (const el of form.querySelectorAll('input, select, textarea')) el.disabled = true;

  const chips = h('div', { class: 'row', role: 'status' }, chip(st.kind, st.label), st.draft ? chip('draft', 'Draft, only you can see this') : null);
  show(chips,
    h('h1', {}, 'About me'),
    h('p', { class: 'lead' }, 'Pieces tell the Word. This page only says who is carrying it.'),
    !profile.live && !waiting ? h('p', { class: 'muted' }, `Nothing is public until a language editor approves your page. Your pieces can be written and sent meanwhile${snapshotFor(profile) ? '.' : '; until then they are signed ‘A Manna writer’.'}`) : null,
    st.kind === 'changes' && notes.length ? h('div', { class: 'card notes' }, h('h2', {}, 'Notes from a reviewer'),
      ...notes.map((n) => h('p', {}, h('b', {}, `${fieldLabel(n.field)}: `), n.text))) : null,
    st.kind === 'live' && notes.length ? h('p', { class: 'muted' }, `A note from the editor: ${notes.map((n) => n.text).join(' ')}`) : null,
    waiting ? h('p', {}, h('button', { class: 'link', onclick: withdrawRequest }, 'Withdraw my request')) : null,
    form,
    h('section', { class: 'card' }, h('h2', {}, 'Preview'),
      h('p', { class: 'muted small' }, 'Preview. Not yet public. The app may differ slightly.'),
      h('div', { class: 'row' }, pvTabs, h('label', { class: 'check' }, largeBox, 'Large text')),
      pvBox),
    problems, msg,
    waiting ? null : h('div', { class: 'sticky' },
      h('button', { class: 'primary', onclick: () => save(true) }, 'Send for review'),
      h('button', { class: 'link', onclick: () => save(false) }, 'Save draft')),
    h('p', {}, h('button', { class: 'link quiet', onclick: () => show(removeScreen()) }, 'Remove my profile')));
  const langs = bioLangs(start, pieceLangs, roles);
  for (const l of langs) addBio(l, start.bios?.[l] ?? '');
  if (waiting) for (const ta of Object.values(bioBox)) ta.disabled = true;
  pick(langs[0]);
}

function removeScreen() {
  const msg = h('p', { class: 'hint', 'aria-live': 'polite' });
  const opts = [['withdraw', 'Withdraw them'], ['anon', 'Keep them as ‘A Manna writer’']];
  const go = h('button', { class: 'outline', disabled: true }, 'Remove my profile');
  const radios = opts.map(([v, label]) => h('label', { class: 'check' }, h('input', { type: 'radio', name: 'pf-pieces', value: v, required: true, onchange: () => { go.disabled = false; } }), label));
  go.onclick = async () => {
    const choice = radios.map((r) => r.querySelector('input')).find((i) => i.checked)?.value;
    try {
      const b = fb.writeBatch(db);
      b.update(profileRef(), { removal: removalValue(choice, now()) });
      auditIn(b, user.uid, 'removal', [choice]);
      await b.commit();
      await loadProfile();
      show(removalPending(true));
    } catch (e) { msg.textContent = e.message.startsWith('Please') ? e.message : SAVE_ERROR; }
  };
  return h('div', { class: 'card' },
    h('h1', {}, 'Remove my profile'),
    h('p', {}, 'This removes your page from the app and website within 30 days, usually at the next publish. What should happen to your pieces?'),
    h('fieldset', {}, h('legend', {}, 'Your pieces (choose one)'), ...radios),
    h('div', { class: 'row equal' }, go, h('button', { class: 'outline', onclick: () => viewProfile() }, 'Keep my profile')),
    msg);
}

function removalPending(justNow = false) {
  const msg = h('p', { class: 'hint', 'aria-live': 'polite' });
  const cancel = async () => {
    try {
      const b = fb.writeBatch(db);
      b.update(profileRef(), { removal: fb.deleteField() });
      auditIn(b, user.uid, 'cancel-removal');
      await b.commit(); viewProfile();
    } catch { msg.textContent = SAVE_ERROR; }
  };
  const anon = profile?.removal?.pieces === 'anon';
  return h('div', { class: 'card' },
    h('div', { class: 'row', role: 'status' }, chip('removal', 'Removal in progress')),
    h('p', { class: 'lead' }, 'Thank you for every word you shared. Your page will leave phones and the website soon.'),
    h('p', { class: 'muted' }, anon ? 'Your pieces stay, signed ‘A Manna writer’.' : 'Your pieces will be withdrawn.'),
    justNow ? null : h('p', { class: 'muted small' }, 'Until the next publish runs you can still change your mind.'),
    h('p', {}, h('button', { class: 'link', onclick: cancel }, 'Changed your mind? Cancel removal')), msg);
}

function takedownNotice(t) {
  return h('div', { class: 'card' },
    h('div', { class: 'row', role: 'status' }, chip('takedown', 'Taken down by the Foundation')),
    h('p', {}, 'The Foundation has taken your page down from the app and website.'),
    h('p', {}, h('b', {}, 'Reason: '), t.reason),
    h('p', {}, t.pieces === 'keep' ? 'Your pieces stay.' : 'Your pieces are withdrawn.'),
    h('p', {}, 'If you think this is a mistake, reply to the editors and someone will talk it through with you.'));
}

function randomId() {
  const a = crypto.getRandomValues(new Uint8Array(12));
  return [...a].map((b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
}

// The reflection as the app and aelsha.in show it: paragraphs, *emphasis* without asterisks.
const NO_ITALIC = ['ta', 'te', 'ml', 'zh-Hans'];
const paras = (text, lang) => (text ?? '').split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean).map((para) =>
  h('p', {}, ...emphasisParts(para).map((r) => (r.em ? h(NO_ITALIC.includes(lang) ? 'strong' : 'em', {}, r.text) : r.text))));

// ---- my pieces ------------------------------------------------------------------------
async function viewMine() {
  const q = fb.query(fb.collection(db, 'pieces'), fb.where('authorUid', '==', user.uid), fb.orderBy('date', 'desc'));
  const snap = await fb.getDocs(q);
  const docs = snap.docs.map((d) => ({ id: d.id, data: d.data(), lang: d.data().lang }));
  myPieceLangsSeen = [...new Set(docs.map((d) => d.lang))];
  const filters = langFilters(docs);
  const list = h('div', {});
  const draw = (lang) => list.replaceChildren(...byLang(docs, lang).map(({ id, data }) => pieceCard(id, data, [
    ['draft', 'changes', 'submitted', 'approved'].includes(data.status) && h('button', { class: 'secondary', onclick: () => editPiece(id, data) }, 'Open'),
    data.status !== 'withdrawn' && h('button', { class: 'link', onclick: () => withdraw(id, data, viewMine) }, 'Withdraw'),
  ])));
  // Only a writer with pieces in more than one language needs the filter.
  const filter = filters.length > 2 ? h('select', { id: 'mine-lang', 'aria-label': 'Show pieces in' },
    ...filters.map((l) => h('option', { value: l }, l === 'all' ? 'All languages' : LANG_NAMES[l]))) : null;
  if (filter) filter.onchange = () => draw(filter.value);
  show(
    h('div', { class: 'row' }, h('h1', {}, 'My pieces'), h('button', { class: 'primary', onclick: () => editPiece(null) }, 'Write a new piece')),
    langsLine(),
    snap.empty ? h('p', { class: 'muted' }, 'Nothing yet. Write several and give each a date; they go out on their own once approved.') : null,
    filter ? h('div', { class: 'row' }, h('label', { for: 'mine-lang' }, 'Show pieces in'), filter) : null,
    list);
  draw('all');
}

function pieceCard(id, p, actions = []) {
  return h('div', { class: 'card' },
    h('div', { class: 'row' }, h('span', { class: `pill ${p.status}` }, STATUS[p.status]), h('span', { class: 'muted' }, `${p.date} · ${p.cadence} · ${LANG_NAMES[p.lang]}`)),
    h('h2', {}, p.title || '(no title)'),
    h('p', { class: 'muted' }, `${p.author?.name ?? ''} · ${p.verse}`),
    p.notes ? h('p', {}, h('b', {}, 'Notes: '), p.notes) : null,
    h('div', { class: 'row' }, ...actions));
}

// ---- verse pickers -------------------------------------------------------------
// Lists only, no typing: book, chapter, then verses, so every reference is a real place (KJV numbering).
const opts = (sel, items, current) => {
  sel.replaceChildren(...items.map(([v, label]) => h('option', { value: v }, label)));
  if (items.some(([v]) => String(v) === String(current))) sel.value = String(current);
};
const bookOpts = (none) => [['', none], ...BOOKS.map((b) => [b, bookName(b)])];

/** A key verse or a "More verses" entry: book, chapter, first verse, 1 to 3 verses. */
function versePicker(prefix, label, ref, onChange, none = 'Choose a book') {
  const c = verseChoices(ref);
  const s = { book: h('select', { id: `${prefix}-book`, 'aria-label': `${label}: book` }), chapter: h('select', { 'aria-label': `${label}: chapter` }),
    from: h('select', { 'aria-label': `${label}: first verse` }), count: h('select', { 'aria-label': `${label}: how many verses` }) };
  const fill = (want = {}) => {
    opts(s.book, bookOpts(none), want.book ?? s.book.value);
    const b = s.book.value;
    opts(s.chapter, chapters(b).map((n) => [n, `Chapter ${n}`]), want.chapter ?? s.chapter.value);
    opts(s.from, verses(b, s.chapter.value).map((n) => [n, `Verse ${n}`]), want.from ?? s.from.value);
    opts(s.count, counts(b, s.chapter.value, s.from.value).map((n) => [n, n === 1 ? 'one verse' : `${n} verses`]), want.count ?? s.count.value);
    for (const k of ['chapter', 'from', 'count']) s[k].hidden = !b;
  };
  fill(c);
  for (const el of Object.values(s)) el.addEventListener('change', () => { fill(); onChange(); });
  const value = () => pickVerse({ book: s.book.value, chapter: s.chapter.value, from: s.from.value, count: s.count.value });
  return { el: h('div', { class: 'row picker' }, s.book, s.chapter, s.from, s.count), value };
}

/** The wider passage: book, chapter, then the whole chapter, two chapters or a verse range. */
function passagePicker(ref, onChange) {
  const c = passageChoices(ref);
  const s = { book: h('select', { id: 'pc-book', 'aria-label': 'Passage: book' }), chapter: h('select', { 'aria-label': 'Passage: chapter' }),
    from: h('select', { 'aria-label': 'Passage: from' }), to: h('select', { 'aria-label': 'Passage: to verse' }) };
  const fill = (want = {}) => {
    opts(s.book, bookOpts('No passage'), want.book ?? s.book.value);
    const b = s.book.value;
    opts(s.chapter, chapters(b).map((n) => [n, `Chapter ${n}`]), want.chapter ?? s.chapter.value);
    const two = Number(s.chapter.value) < chapters(b).length ? [['two', 'This chapter and the next']] : [];
    opts(s.from, [['whole', 'The whole chapter'], ...two, ...verses(b, s.chapter.value).map((n) => [n, `From verse ${n}`])], want.from ?? s.from.value);
    const from = Number(s.from.value);
    opts(s.to, from ? verses(b, s.chapter.value).filter((n) => n >= from).map((n) => [n, `to verse ${n}`]) : [], want.to ?? s.to.value);
    s.chapter.hidden = !b; s.from.hidden = !b; s.to.hidden = !b || !from;
  };
  fill(c);
  for (const el of Object.values(s)) el.addEventListener('change', () => { fill(); onChange(); });
  const value = () => pickPassage({ book: s.book.value, chapter: s.chapter.value, from: s.from.value, to: s.to.value });
  return { el: h('div', { class: 'row picker' }, s.book, s.chapter, s.from, s.to), value };
}

/** "More verses": up to MORE_MAX pickers, each removable, added with "+ Add a verse". */
function moreVerses(start, onChange) {
  const list = h('div', { class: 'more-list' });
  const rows = [];
  const add = h('button', { type: 'button', class: 'link' }, '+ Add a verse');
  const sync = (notify = true) => {
    add.disabled = rows.length >= MORE_MAX;
    add.textContent = rows.length >= MORE_MAX ? `Up to ${MORE_MAX} more verses` : '+ Add a verse';
    if (notify) onChange();
  };
  const addRow = (ref = '') => {
    const n = rows.length + 1;
    const p = versePicker(`more-${Date.now()}-${n}`, `More verse ${n}`, ref, onChange);
    const row = { p, el: null };
    row.el = h('div', { class: 'row' }, p.el, h('button', { type: 'button', class: 'link', 'aria-label': `Remove more verse ${n}`,
      onclick: () => { rows.splice(rows.indexOf(row), 1); row.el.remove(); sync(); } }, 'Remove'));
    rows.push(row); list.append(row.el);
  };
  add.addEventListener('click', () => { if (rows.length < MORE_MAX) { addRow(); sync(); } });
  for (const r of (Array.isArray(start) ? start : []).slice(0, MORE_MAX)) addRow(r);
  sync(false);
  // A row with no book chosen yet is left out.
  const value = () => rows.map((r) => r.p.value()).filter((v) => v);
  return { el: h('div', {}, list, add), value };
}

function editPiece(id, existing) {
  const choice = langChoices(myLangs(), existing?.lang);
  const langOption = (l) => h('option', { value: l, selected: l === choice.selected }, LANG_NAMES[l]);
  const p = existing ?? { lang: choice.selected, cadence: 'weekly', date: '', title: '', verse: '', passage: '', reflection: '', prayer: '', thought: '', series: '', care: false };
  const f = {
    // Their own languages first, so the usual choice is at the top (languages-panel.md).
    lang: h('select', { 'aria-label': 'Language' }, ...(choice.mine.length
      ? [h('optgroup', { label: 'Your languages' }, ...choice.mine.map(langOption)), h('optgroup', { label: 'Other languages' }, ...choice.others.map(langOption))]
      : LANGS.map(langOption))),
    cadence: h('select', {}, ...CADENCES.map((c) => h('option', { value: c, selected: c === p.cadence }, c))),
    date: h('input', { type: 'date', value: p.date }),
    series: h('input', { value: p.series ?? '', placeholder: 'optional, e.g. Psalms of trust' }),
    title: h('input', { value: p.title }),
    reflection: h('textarea', { class: 'long' }), prayer: h('textarea', {}), thought: h('input', { value: p.thought }),
    care: h('input', { type: 'checkbox', checked: !!p.care }),
  };
  f.reflection.value = p.reflection; f.prayer.value = p.prayer;
  const pick = {
    verse: versePicker('kv', 'Key verse', p.verse, () => refresh()),
    passage: passagePicker(p.passage ?? '', () => refresh()),
    more: moreVerses(p.more, () => refresh()),
  };
  const counters = { reflection: h('div', { class: 'count' }), prayer: h('div', { class: 'count' }), thought: h('div', { class: 'count' }) };
  const problems = h('div', { class: 'problems' });
  const preview = h('div', { class: 'card preview' });

  const read = () => ({ ...p, lang: f.lang.value, cadence: f.cadence.value, date: f.date.value, series: f.series.value.trim(), title: f.title.value.trim(), verse: pick.verse.value() ?? '', passage: pick.passage.value() ?? '', more: pick.more.value(), reflection: f.reflection.value.trim(), prayer: f.prayer.value.trim(), thought: f.thought.value.trim(), care: f.care.checked, author: pieceAuthor(profile, f.lang.value) ?? { id: 'pending0', name: '' } });
  const refresh = () => {
    const d = read(); const m = measureFor(d.lang); const unit = m.unit === 'chars' ? 'characters' : 'words';
    for (const k of ['reflection', 'prayer']) {
      const n = size(d[k], d.lang); const [lo, hi] = m[k];
      counters[k].textContent = `${n} ${unit} (${lo}–${hi})`; counters[k].classList.toggle('bad', n < lo || n > hi);
    }
    counters.thought.textContent = `${[...d.thought].length} / ${THOUGHT_MAX(d.lang)}`;
    const list = validate(d);
    problems.replaceChildren(...list.map((x) => h('div', {}, '• ', x)), ...emphasisHints(d).map((x) => h('div', { class: 'hint' }, 'Note: ', x)));
    preview.replaceChildren(h('p', { class: 'muted' }, `Preview · about ${minutes(d)} min`), h('h2', {}, d.title), h('p', { class: 'thought' }, d.thought),
      h('p', { class: 'verse' }, `${verseLabel(d.verse)}: readers see this verse from their own Bible`),
      ...paras(d.reflection, d.lang),
      d.more.length ? h('p', { class: 'muted' }, `More verses: ${d.more.map(verseLabel).join(' · ')}`) : null, h('div', { class: 'prayer' }, d.prayer), h('p', { class: 'muted' }, d.author.name));
    return list;
  };
  for (const el of Object.values(f)) el.addEventListener('input', refresh);

  const save = async (status) => {
    const d = read();
    if (status === 'submitted' && refresh().length) return;
    const was = existing?.status ?? 'new';
    const rev = existing ? (existing.status === 'approved' ? existing.rev + 1 : existing.rev) : 1;
    // The author line is {id, name, role?, ministry?} (ADR 0051); the publisher rebuilds it from the
    // live page, and shows 'A Manna writer' until the page is first approved.
    const data = { authorUid: user.uid, author: pieceAuthor(profile, d.lang),
      lang: d.lang, cadence: d.cadence, date: d.date, title: d.title, verse: d.verse, passage: d.passage, more: d.more, reflection: d.reflection, prayer: d.prayer, thought: d.thought,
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
    !pieceAuthor(profile, 'en') ? h('p', { class: 'problems' }, 'First open "About me" and set up your page. Your pieces carry your name once a language editor approves it.') : null,
    pieceAuthor(profile, 'en') && !snapshotFor(profile) ? h('p', { class: 'muted' }, 'Your About me page is not live yet. You can write and send pieces now. Until a language editor approves your page, your published pieces are signed ‘A Manna writer’; your name appears once it is approved.') : null,
    h('div', { class: 'row' }, h('div', {}, h('label', {}, 'Language'), f.lang), h('div', {}, h('label', {}, 'How often'), f.cadence), h('div', {}, h('label', {}, 'Release date'), f.date),
      h('button', { class: 'link', onclick: async () => { f.date.value = await nextFreeDate(f.lang.value, f.cadence.value); refresh(); } }, 'Next free date')),
    h('label', {}, 'Series'), f.series, h('label', {}, 'Title (2–8 words)'), f.title,
    h('div', { class: 'field' }, h('label', { for: 'kv-book' }, 'Key verse (1–3 verses)'), pick.verse.el),
    h('div', { class: 'field' }, h('label', { for: 'pc-book' }, 'Wider passage (optional)'), pick.passage.el),
    h('div', { class: 'field' }, h('label', {}, 'More verses (optional, up to 5)'),
      h('p', { class: 'muted small' }, 'Readers can open each one in their own Bible, then come back to your piece.'), pick.more.el),
    h('label', {}, 'Reflection: a real-life story or insight tied to the verse'),
    h('p', { class: 'muted small' }, 'To emphasise a word, put one asterisk on each side: *Restoreth*. Readers see it in italic, without the asterisks. That is the only formatting; a blank line starts a new paragraph.'),
    f.reflection, counters.reflection,
    h('label', {}, 'Prayer'), f.prayer, counters.prayer,
    h('label', {}, "Today's Thought (one line)"), f.thought, counters.thought,
    h('label', {}, f.care, ' Care topic (grief, abuse, despair): a second editor reads it and the app adds a "talk to someone you trust" line'),
    problems,
    h('div', { class: 'row' }, h('button', { class: 'secondary', disabled: !pieceAuthor(profile, 'en'), onclick: () => save('draft') }, 'Save draft'), h('button', { class: 'primary', disabled: !pieceAuthor(profile, 'en'), onclick: () => save('submitted') }, 'Send for review')),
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
  let profiles = [];
  try { profiles = await profileReviewCards(); } catch (e) { profiles = [h('p', { class: 'hint' }, `Could not load writer pages: ${e.message}`)]; }
  show(h('h1', {}, 'Waiting for review'),
    mineToDo.length || profiles.length ? null : h('p', { class: 'muted' }, 'Nothing waiting. Thank you.'),
    ...profiles,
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
    h('div', { class: 'preview' }, h('p', { class: 'muted' }, `Key verse ${p.verse}${p.passage ? ` · passage ${p.passage}` : ''}${p.series ? ` · series ${p.series}` : ''}`), h('p', { class: 'thought' }, p.thought), ...paras(p.reflection, p.lang), h('div', { class: 'prayer' }, p.prayer)),
    h('p', { class: 'muted' }, `Language editor: ${p.approvals.editor ? 'approved' : 'waiting'} · Doctrine: ${p.approvals.doctrine ? 'approved' : 'waiting'}${p.care ? ' · CARE TOPIC: read with the care checklist' : ''}`),
    ...checks, notes,
    h('div', { class: 'row' },
      asEditor && h('button', { class: 'primary', onclick: () => approve('editor') }, 'Approve as language editor'),
      asDoctrine && h('button', { class: 'primary', onclick: () => approve('doctrine') }, 'Approve as doctrine reviewer'),
      h('button', { class: 'secondary', onclick: sendBack }, 'Send back with notes')));
}

// ---- profile review (language editors, never the writer) --------------------------------
const PROFILE_CHECKS = ['No contact or money channel', 'No self-given office', 'No attack on other churches', 'Nothing more precise than a country', 'Name and title modest'];
const NOTE_STARTERS = [
  'Thank you. Could you leave out the phone number? This page can\'t include ways to reach you.',
  'Could this part say a little more about what God did? Readers find that helps most.',
  'Please name a country rather than a city.',
];

function shownValue(field, v) {
  if (v === '' || v == null) return '(none)';
  if (field === 'title') return TITLE_LABELS[v] ?? v;
  if (field === 'country') return countryName(v);
  if (field === 'verse') return verseLabel(v);
  if (field === 'colour') return COLOUR_NAMES[v] ?? String(v);
  return String(v);
}

async function profileReviewCards() {
  if (!roles.editor.length) return [];
  const snap = await fb.getDocs(fb.query(fb.collection(db, 'profiles'), fb.where('review.state', '==', 'waiting')));
  return snap.docs.map((d) => ({ uid: d.id, ...d.data() }))
    .filter((p) => p.draft && !p.removal && !p.takedown) // a page being removed or taken down leaves the queue
    .map(profileCard);
}

function profileCard(p) {
  const diffs = profileDiff(p.live, p.draft);
  const bioL = changedBioLangs(p.live, p.draft);
  const block = approvalBlock(p, user.uid, roles);
  const msg = h('p', { class: 'hint', 'aria-live': 'polite' });
  const row = (field, before, after) => h('div', { class: 'diffrow' },
    h('div', { class: 'k' }, fieldLabel(field)),
    h('div', {}, h('span', { class: 'small muted' }, 'Before '), shownValue(field, before)),
    h('div', {}, h('span', { class: 'small muted' }, 'After '),
      field.startsWith('bios.') && before ? h('span', { lang: field.slice(5) }, ...diffWords(before, after).map((s) => (s.op === 'same' ? s.text
        : h(s.op === 'add' ? 'ins' : 'del', {}, `[${s.op === 'add' ? 'added' : 'removed'}: ${s.text.trim()}]`, ' ')))) : shownValue(field, after)));
  const changedFields = new Set(diffs.map((d) => d.field));
  const unchanged = h('div', { hidden: true }, ...['name', 'title', 'role', 'ministry', 'country', 'verse', 'colour', ...Object.keys(p.draft.bios ?? {}).map((l) => `bios.${l}`)]
    .filter((k) => !changedFields.has(k))
    .map((k) => row(k, null, k.startsWith('bios.') ? p.draft.bios[k.slice(5)] : p.draft[k])));
  const checks = PROFILE_CHECKS.map((t) => h('label', { class: 'check' }, h('input', { type: 'checkbox' }), t));
  const noteField = h('select', { 'aria-label': 'Which part the note is about' },
    ...['general', 'name', 'title', 'role', 'ministry', 'country', 'verse', ...Object.keys(p.draft.bios ?? {}).map((l) => `bios.${l}`)]
      .map((k) => h('option', { value: k }, fieldLabel(k))));
  const note = h('textarea', { rows: 3, placeholder: 'Note to the writer (optional when approving; a plain thank-you is welcome)' });
  const decide = async (approve) => {
    msg.textContent = '';
    if (approve && checks.some((c) => !c.querySelector('input').checked)) { msg.textContent = 'Please tick every check first.'; return; }
    try {
      const b = fb.writeBatch(db);
      if (approve) {
        const u = approvalUpdate(p, user.uid, now(), note.value);
        b.update(profileRef(p.uid), { ...u.set, ...Object.fromEntries(u.remove.map((k) => [k, fb.deleteField()])) });
        auditIn(b, p.uid, 'approve', diffs.map((d) => d.field));
      } else {
        b.update(profileRef(p.uid), changesUpdate([{ field: noteField.value, text: note.value }], now()));
        auditIn(b, p.uid, 'changes', [noteField.value]);
      }
      await b.commit();
      viewReview();
    } catch (e) { msg.textContent = e.message.startsWith('Please') ? e.message : 'Could not save the decision; try again.'; }
  };
  return h('div', { class: 'card profile-review' },
    h('h2', {}, `Profile review · ${p.draft.name}${bioL.length ? ` · ${bioL.map((l) => LANG_NAMES[l]).join(', ')} bio` : ''}`),
    h('p', { class: 'bias' }, 'Review the words, not the writer. Being a woman who teaches is never a reason to ask for changes.'),
    h('p', {}, p.live ? `Changed: ${diffs.map((d) => fieldLabel(d.field)).join(', ') || 'nothing (sent again as it was)'}` : 'A new page: nothing of it is public yet.'),
    h('div', { class: 'diff' }, ...diffs.map((d) => row(d.field, p.live ? d.before : null, d.after))),
    h('button', { class: 'link', onclick: (e) => { unchanged.hidden = !unchanged.hidden; e.target.textContent = unchanged.hidden ? 'Show unchanged' : 'Hide unchanged'; } }, 'Show unchanged'),
    unchanged,
    h('p', { class: 'small' }, h('b', {}, 'Automatic checks: '), ...autoChecks(p.draft).map((c) => h('span', { class: c.ok ? 'ok' : 'warn' }, `${c.ok ? '✓' : '!'} ${c.text}  `))),
    h('fieldset', {}, h('legend', {}, 'Checklist (tick all to approve)'), ...checks),
    h('label', {}, 'Note to the writer'), noteField, note,
    h('div', { class: 'row' }, ...NOTE_STARTERS.map((t) => h('button', { class: 'link small', onclick: () => { note.value = t; } }, `“${t.slice(0, 32)}…”`))),
    block ? h('p', { class: 'muted' }, block) : null,
    h('div', { class: 'row' },
      h('button', { class: 'primary', disabled: !!block, onclick: () => decide(true) }, 'Approve'),
      p.uid === user.uid ? null : h('button', { class: 'secondary', onclick: () => decide(false) }, 'Ask for changes')),
    msg);
}

// ---- admin: writer pages (take-down, removal by request) ---------------------------------
async function adminProfiles(box) {
  const snap = await fb.getDocs(fb.collection(db, 'profiles'));
  const rows = snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
  box.replaceChildren(...(rows.length ? rows.map((p) => adminProfileRow(p, () => adminProfiles(box))) : [h('p', { class: 'muted' }, 'No writer pages yet.')]));
}

function adminProfileRow(p, reload) {
  const name = p.live?.name ?? p.draft?.name ?? p.name ?? '(no name yet)';
  const st = profileStatus(p);
  const msg = h('p', { class: 'hint', 'aria-live': 'polite' });
  const write = async (data, action, fields) => {
    try {
      const b = fb.writeBatch(db);
      b.update(profileRef(p.uid), data);
      auditIn(b, p.uid, action, fields);
      await b.commit(); reload();
    } catch (e) { msg.textContent = e.message.startsWith('Please') ? e.message : 'Could not save; try again.'; }
  };
  const head = h('div', { class: 'row' }, h('b', {}, name), chip(st.kind, st.kind === 'waiting' ? 'Waiting for review' : st.label), h('span', { class: 'muted small' }, p.authorId));
  if (st.kind === 'removed') return h('div', { class: 'admin-profile' }, head);
  if (p.takedown) {
    return h('div', { class: 'admin-profile' }, head, h('p', {}, h('b', {}, 'Reason: '), p.takedown.reason),
      h('button', { class: 'secondary', onclick: () => write({ takedown: fb.deleteField() }, 'lift-takedown') }, 'Lift the take-down'), msg);
  }
  const reason = h('textarea', { rows: 2, maxlength: 500, placeholder: 'A plain reason. The writer always sees it.' });
  const pieces = [['keep', 'Pieces stay (name line, no page)'], ['withdraw', 'Pieces are withdrawn']].map(([v, l]) => h('label', { class: 'check' }, h('input', { type: 'radio', name: `td-${p.uid}`, value: v }), l));
  const takeDown = () => {
    const choice = pieces.map((x) => x.querySelector('input')).find((i) => i.checked)?.value;
    try { write({ takedown: takedownValue(user.uid, reason.value, choice, now()) }, 'takedown', [choice]); } catch (e) { msg.textContent = e.message; }
  };
  return h('div', { class: 'admin-profile' }, head,
    h('details', {}, h('summary', {}, 'Take this page down'), reason, ...pieces,
      h('button', { class: 'danger', onclick: takeDown }, 'Take down'), msg),
    p.removal ? null : h('button', { class: 'link small', onclick: () => {
      if (confirm(`Record that ${name} asked to be removed (for example by email)? Their pieces are withdrawn.`)) write({ removal: { at: now(), by: 'admin' } }, 'removal', ['withdraw']);
    } }, 'Record a removal request'));
}

// ---- calendar ------------------------------------------------------------------------------
async function viewCalendar() {
  const first = langChoices(myLangs(), undefined).selected;
  const pick = h('select', { 'aria-label': 'Language' }, ...LANGS.map((l) => h('option', { value: l, selected: l === first }, LANG_NAMES[l])));
  const cad = h('select', {}, ...CADENCES.map((c) => h('option', { value: c, selected: c === 'weekly' }, c)));
  const grid = h('div', { class: 'cal' });
  const draw = async () => {
    grid.replaceChildren(h('div', {}, 'Loading…'));
    const dates = candidates(cad.value, cad.value === 'daily' ? 42 : cad.value === 'weekly' ? 16 : 6);
    const cells = await Promise.all(dates.map(async (date) => {
      const filled = (await fb.getDoc(ref(`slots/${slotKey({ lang: pick.value, cadence: cad.value, date })}`))).exists();
      return h('div', { class: filled ? 'filled' : 'open' }, date, h('br'), filled ? 'Filled' : 'Open', h('span', { class: 'cal-lang' }, ` · ${pick.value}`));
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
  const writerPages = h('div', {}, h('p', { class: 'muted' }, 'Loading…'));
  show(h('h1', {}, 'Admin'),
    h('div', { class: 'card' }, h('h2', {}, 'Invite someone'), email,
      h('label', {}, boxes.author, ' Writer'), h('label', {}, boxes.admin, ' Admin'),
      h('p', { class: 'muted' }, 'Language editor for:'), ...edLangs,
      h('p', { class: 'muted' }, 'Doctrine reviewer for:'), ...docLangs, h('p', {}, h('button', { class: 'primary', onclick: invite }, 'Send invite'))),
    h('div', { class: 'card' }, h('h2', {}, 'People'), people),
    h('div', { class: 'card' }, h('h2', {}, 'Writer pages'), h('p', { class: 'muted' }, 'A take-down needs a plain reason; the writer always sees it. It leaves the app and website at the next publish.'), writerPages),
    h('div', { class: 'card' }, h('h2', {}, 'Publish now'), h('p', {}, 'Pieces go out twice a day. To publish or remove something at once, open the publisher on GitHub and press "Run workflow".'),
      h('a', { href: PUBLISH_WORKFLOW_URL, target: '_blank', rel: 'noopener' }, 'Open the publisher')),
    h('div', { class: 'card' }, h('h2', {}, 'All pieces'), h('p', { class: 'muted' }, 'Withdraw takes a piece off phones at their next refresh. Delete permanently also erases it from the Desk.'), lang, list));
  load();
  loadPeople();
  adminProfiles(writerPages).catch((e) => { writerPages.textContent = `Could not load writer pages: ${e.message}`; });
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
