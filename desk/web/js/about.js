// "About me" (writer profiles, ADR 0051): the pure helpers behind the Desk's
// About me page, the reviewer card and the admin take-down. No DOM, no
// Firebase; app.js does the writing. Runs in browsers and Node 20+.
import {
  LANGS, TITLES, COUNTRIES, BIO_MAX, PROFILE_FIELDS, PROFILE_POLICY, BOOKS,
  PLAIN, bioProblems, validateProfile, verseProblem, ANON_NAME,
} from './format.js';

export const LANG_NAMES = { en: 'English', ta: 'தமிழ் Tamil', es: 'Español', 'pt-BR': 'Português', fr: 'Français', ru: 'Русский', 'zh-Hans': '简体中文', de: 'Deutsch', te: 'తెలుగు Telugu', ml: 'മലയാളം Malayalam' };
const SCRIPT_LANG = { ta: 'Tamil', te: 'Telugu', ml: 'Malayalam', ru: 'Russian', 'zh-Hans': 'Chinese' };

export const TITLE_LABELS = { pastor: 'Pastor (Pr.)', rev: 'Rev.', bro: 'Bro.', sis: 'Sis.', evangelist: 'Evangelist', elder: 'Elder', fr: 'Fr.' };
export const TITLE_SHORT = { pastor: 'Pr.', rev: 'Rev.', bro: 'Bro.', sis: 'Sis.', evangelist: 'Evangelist', elder: 'Elder', fr: 'Fr.' };
// The app's light palette (MannaPalette.LIGHT, index 0-7); the names label the radio buttons.
export const COLOUR_NAMES = ['Green', 'Blue', 'Sand', 'Rose', 'Lavender', 'Teal', 'Peach', 'Stone'];

export const FIELD_LABELS = { name: 'Display name', title: 'Title', role: 'Role', ministry: 'Church or ministry', country: 'Country', verse: 'The verse that shaped me', colour: 'Monogram colour', general: 'The whole page' };
export const fieldLabel = (f) => (f?.startsWith('bios.') ? `Your story (${LANG_NAMES[f.slice(5)] ?? f.slice(5)})` : FIELD_LABELS[f] ?? f);

export const BOOK_NAMES = ('Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|1 Samuel|2 Samuel|1 Kings|2 Kings|1 Chronicles|2 Chronicles|Ezra|Nehemiah|Esther|Job|Psalms|Proverbs|'
  + 'Ecclesiastes|Song of Solomon|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|'
  + 'Matthew|Mark|Luke|John|Acts|Romans|1 Corinthians|2 Corinthians|Galatians|Ephesians|Philippians|Colossians|1 Thessalonians|2 Thessalonians|1 Timothy|2 Timothy|Titus|Philemon|Hebrews|James|'
  + '1 Peter|2 Peter|1 John|2 John|3 John|Jude|Revelation').split('|');
export const bookName = (code) => BOOK_NAMES[BOOKS.indexOf(code)] ?? code;

/** "JHN 3:30" -> "John 3:30"; anything else as it is. */
export function verseLabel(ref) {
  if (typeof ref !== 'string' || ref === '') return '';
  const [code, rest] = ref.split(' ');
  return `${bookName(code)} ${rest ?? ''}`.trim();
}

/** A picked verse as the stored reference: one chapter, 1 to 3 consecutive verses. null when not valid. */
export function verseRef(book, chapter, from, count = 1) {
  const c = Number(chapter); const v = Number(from); const n = Number(count);
  if (!BOOKS.includes(book) || !Number.isInteger(c) || !Number.isInteger(v) || !Number.isInteger(n) || n < 1 || n > 3) return null;
  const ref = n === 1 ? `${book} ${c}:${v}` : `${book} ${c}:${v}-${v + n - 1}`;
  return verseProblem(ref) ? null : ref;
}

export const emptyDraft = () => ({ name: '', title: null, role: null, ministry: null, country: null, verse: null, bios: {}, colour: 0 });

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const opt = (v) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

/** Paragraphs joined by one \n, each trimmed; blank lines between paragraphs are dropped. */
export const normaliseBio = (text) => String(text ?? '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter((l) => l !== '').join('\n');

/** A form read turned into the stored draft shape (ADR 0051): trimmed, empty optional fields null, empty bios left out. */
export function normaliseDraft(raw) {
  const bios = {};
  for (const lang of LANGS) {
    const t = normaliseBio(raw.bios?.[lang]);
    if (t !== '') bios[lang] = t;
  }
  const title = TITLES.includes(raw.title) ? raw.title : null;
  const country = COUNTRIES.includes(raw.country) ? raw.country : null;
  const colour = Number.isInteger(Number(raw.colour)) ? Number(raw.colour) : 0;
  return { name: String(raw.name ?? '').trim(), title, role: opt(raw.role), ministry: opt(raw.ministry), country, verse: opt(raw.verse), bios, colour };
}

/** What the About me form starts from: the draft, else the live page, else the legacy flat line. */
export function startingDraft(profile) {
  if (isMap(profile?.draft)) return { ...emptyDraft(), ...profile.draft, bios: { ...(profile.draft.bios ?? {}) } };
  if (isMap(profile?.live)) return { ...emptyDraft(), ...profile.live, bios: { ...(profile.live.bios ?? {}) } };
  return { ...emptyDraft(), name: opt(profile?.name) ?? '', role: opt(profile?.role), ministry: opt(profile?.ministry) };
}

/** True when the writer must (again) agree before sending a draft: no consent, or an older policy. */
export const needsConsent = (profile) => !(isMap(profile?.consent) && profile.consent.adult === true && profile.consent.policy === PROFILE_POLICY);

function same(a, b) {
  if (a === b) return true;
  if (isMap(a) && isMap(b)) {
    const ka = Object.keys(a).filter((k) => a[k] != null); const kb = Object.keys(b).filter((k) => b[k] != null);
    return ka.length === kb.length && ka.every((k) => same(a[k], b[k]));
  }
  return (a ?? null) === (b ?? null);
}
export const sameProfile = same;

/** Field-by-field changes from `before` to `after`, bios per language: [{ field, before, after }]. */
export function profileDiff(before, after) {
  const b = isMap(before) ? before : {}; const a = isMap(after) ? after : {};
  const out = [];
  for (const f of PROFILE_FIELDS) {
    if (f === 'bios') {
      for (const lang of LANGS) {
        const x = b.bios?.[lang] ?? ''; const y = a.bios?.[lang] ?? '';
        if (x !== y) out.push({ field: `bios.${lang}`, before: x, after: y });
      }
    } else if (!same(b[f] ?? null, a[f] ?? null)) out.push({ field: f, before: b[f] ?? '', after: a[f] ?? '' });
  }
  return out;
}

export const changedBioLangs = (before, after) => profileDiff(before, after).filter((d) => d.field.startsWith('bios.')).map((d) => d.field.slice(5));

/** Word-level diff for the reviewer: [{ op: 'same'|'add'|'del', text }]. */
export function diffWords(a, b) {
  const x = String(a ?? '').split(/(\s+)/u).filter((t) => t !== ''); const y = String(b ?? '').split(/(\s+)/u).filter((t) => t !== '');
  const n = x.length; const m = y.length;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  const push = (op, text) => { const last = out[out.length - 1]; if (last?.op === op) last.text += text; else out.push({ op, text }); };
  let i = 0; let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) { push('same', x[i]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) push('del', x[i++]); else push('add', y[j++]);
  }
  while (i < n) push('del', x[i++]);
  while (j < m) push('add', y[j++]);
  return out;
}

/** The chip on About me: { kind, label, draft? } with draft true when an unsent draft differs from the live page. */
export function profileStatus(profile, { date = shortDate } = {}) {
  if (!isMap(profile)) return { kind: 'none', label: 'Not started' };
  if (isMap(profile.takedown)) return { kind: 'takedown', label: 'Taken down by the Foundation' };
  if (isMap(profile.removal)) {
    return profile.removal.done != null ? { kind: 'removed', label: 'Removed' } : { kind: 'removal', label: 'Removal in progress' };
  }
  const state = profile.review?.state ?? 'none';
  const live = isMap(profile.live);
  if (state === 'waiting') return { kind: 'waiting', label: live ? 'Waiting for review. Your earlier version stays public meanwhile.' : 'Waiting for review' };
  if (state === 'changes') return { kind: 'changes', label: 'Notes from a reviewer' };
  if (live) return { kind: 'live', label: `Live · ${date(profile.approved?.at)}`, draft: isMap(profile.draft) && !same(profile.draft, profile.live) };
  if (isMap(profile.draft)) return { kind: 'draft', label: 'Draft, only you can see this' };
  return { kind: 'none', label: 'Not started' };
}

export function shortDate(ms) {
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** Why `uid` (with `roles`) may not approve this profile now, or null when they may (mirrors approveProfile in the rules). */
export function approvalBlock(profile, uid, roles) {
  const editor = Array.isArray(roles?.editor) ? roles.editor : [];
  if (!editor.length) return 'Only a language editor approves a writer\'s page.';
  if (profile.uid === uid) return 'Another editor will look at this one.';
  if (profile.review?.state !== 'waiting') return 'This page is not waiting for review.';
  if (isMap(profile.removal) || isMap(profile.takedown)) return 'This page is being removed.';
  const missing = changedBioLangs(profile.live, profile.draft).filter((l) => !editor.includes(l));
  if (missing.length) return `The story in ${missing.map((l) => LANG_NAMES[l]).join(', ')} needs an editor of that language. You can still ask for changes.`;
  return null;
}

const LEGACY = ['name', 'role', 'ministry', 'place'];

/**
 * The approval update (rules: approveProfile): live = draft exactly, approved {by, at},
 * review none, and the legacy flat keys deleted. `remove` lists the keys app.js deletes.
 */
export function approvalUpdate(profile, uid, at, note = '') {
  const text = note.trim();
  return {
    set: { live: profile.draft, approved: { by: uid, at }, review: { state: 'none', notes: text ? [{ field: 'general', text }] : [], at } },
    remove: LEGACY.filter((k) => k in profile),
  };
}

/** Ask-for-changes update (rules: askProfileChanges): at least one note. */
export function changesUpdate(notes, at) {
  const list = notes.map((n) => ({ field: n.field || 'general', text: String(n.text ?? '').trim() })).filter((n) => n.text !== '');
  if (!list.length) throw new Error('Please write a note for the writer.');
  return { review: { state: 'changes', notes: list, at } };
}

export function removalValue(choice, at, by = 'writer') {
  if (!['withdraw', 'anon'].includes(choice)) throw new Error('Please choose what should happen to your pieces.');
  return { at, pieces: choice, by };
}

export function takedownValue(uid, reason, pieces, at) {
  const r = String(reason ?? '').trim();
  if (r.length < 1 || r.length > 500) throw new Error('Please give a plain reason (up to 500 characters). The writer is always told.');
  if (!['keep', 'withdraw'].includes(pieces)) throw new Error('Please choose whether the pieces stay or are withdrawn.');
  return { at, by: uid, reason: r, pieces };
}

/**
 * The reviewed author line: {id, name, role?, ministry?} (ADR 0051, no place), from the
 * live page, else the legacy flat line. Never the draft: it has not been reviewed.
 */
export function snapshotFor(profile) {
  if (!isMap(profile) || typeof profile.authorId !== 'string') return null;
  const src = isMap(profile.live) ? profile.live : opt(profile.name) ? profile : null;
  const name = opt(src?.name);
  if (!name) return null;
  const s = { id: profile.authorId, name };
  if (opt(src.role)) s.role = opt(src.role);
  if (opt(src.ministry)) s.ministry = opt(src.ministry);
  return s;
}

/**
 * The author line a piece stores on save: the reviewed line, or until the writer's page is
 * first approved the anonymous line in the piece's language (the publisher does the same).
 * null when the writer has no profile yet.
 */
export function pieceAuthor(profile, lang) {
  if (!isMap(profile) || typeof profile.authorId !== 'string') return null;
  return snapshotFor(profile) ?? { id: 'anon', name: ANON_NAME[lang] ?? ANON_NAME.en };
}

/** The languages that get a bio tab: those with a bio, the writer's piece languages, the editor languages; else English. */
export function bioLangs(draft, pieceLangs = [], roles = {}) {
  const set = new Set([...Object.keys(draft?.bios ?? {}), ...pieceLangs, ...(Array.isArray(roles.editor) ? roles.editor : [])]);
  const list = LANGS.filter((l) => set.has(l));
  return list.length ? list : ['en'];
}

const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter() : null;
const firstLetter = (w) => (segmenter ? segmenter.segment(w)[Symbol.iterator]().next().value?.segment ?? '' : [...w][0] ?? '').toUpperCase();
/** Same as the app's MannaPage.monogram: words ending in "." are skipped, first and last word, whole letters. */
export function monogram(name) {
  const words = String(name ?? '').split(' ').filter((w) => w.trim() !== '' && !w.endsWith('.'));
  const picked = words.length >= 2 ? [words[0], words[words.length - 1]] : words;
  return picked.map(firstLetter).join('');
}

/** Counter for a one-line field or a bio: code points after trim; near = 90% or more. */
export function counter(text, max) {
  const n = [...String(text ?? '').trim()].length;
  return { n, max, near: n >= Math.floor(max * 0.9), over: n > max, text: `${n}/${max}` };
}
export const bioCounter = (text, lang) => counter(normaliseBio(text), BIO_MAX[lang] ?? 500);

/** Kind, plain-language versions of the field rules, for the inline checks on blur. */
export function kindHints(problems, lang) {
  const out = [];
  const add = (t) => { if (!out.includes(t)) out.push(t); };
  for (const p of problems) {
    const why = p.replace(/^[^:]+: /u, '');
    if (/web addresses|no @/u.test(why)) add('Please leave out web addresses, emails and long numbers. This page can\'t include ways to reach you.');
    else if (/phone or long numbers/u.test(why)) add('This looks like a phone or payment number. Please remove it.');
    else if (/mostly in|must be Latin or/u.test(why)) {
      const name = SCRIPT_LANG[lang] ?? 'this language';
      add(`This bio is in ${name}; a few Latin words are fine, but please write mostly in ${name}.`);
    } else if (/only Latin letters/u.test(why)) add('In this language please use Latin letters only.');
    else if (/control or direction/u.test(why)) add('This has hidden characters (often from copy and paste). Please type it again.');
    else if (/< or >/u.test(why)) add('Please leave out < and >.');
    else add(why.charAt(0).toUpperCase() + why.slice(1) + '.');
  }
  return out;
}

/** Problems for one bio, as kind hints. */
export const bioHints = (text, lang) => {
  const t = normaliseBio(text);
  return t === '' ? [] : kindHints(bioProblems(t, lang), lang);
};

const SELF_TITLE = /(^|[^\p{L}])(Dr|Apostle|Prophetess|Prophet|Bishop)\.?(?![\p{L}])/iu;

/** The reviewer card's automatic checks over a draft: [{ ok, text }]. */
export function autoChecks(d) {
  const texts = [d?.name, d?.role, d?.ministry, ...Object.values(d?.bios ?? {})].filter((t) => typeof t === 'string');
  const any = (re) => texts.some((t) => re.test(t));
  const problems = validateProfile(d ?? {});
  const script = problems.some((p) => /mostly in|must be Latin|only Latin letters/u.test(p));
  const lengths = problems.some((p) => /at most|paragraph/u.test(p));
  const checks = [
    { ok: !any(PLAIN.link) && !any(PLAIN.domain), text: 'no links' },
    { ok: !any(PLAIN.at), text: 'no emails or handles' },
    { ok: !any(PLAIN.digits), text: 'no long numbers' },
    { ok: !script, text: 'script ok' },
    { ok: !lengths, text: 'lengths ok' },
  ];
  for (const t of texts) {
    const m = SELF_TITLE.exec(t);
    if (m) { checks.push({ ok: false, text: `"${m[2]}" found${t === d.name ? ' in the name' : t === d.role ? ' in the role' : ''}; titles come only from the picklist` }); break; }
  }
  return checks;
}

/** Country options as [{ code, name }] sorted by name, named with Intl.DisplayNames when the browser has it. */
export function countryOptions(locale = 'en') {
  let names = null;
  try { names = new Intl.DisplayNames([locale], { type: 'region' }); } catch { names = null; }
  return COUNTRIES.map((code) => ({ code, name: names?.of(code) ?? code })).sort((a, b) => a.name.localeCompare(b.name, locale));
}
