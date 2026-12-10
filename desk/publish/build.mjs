// Builds the signed Manna files phones read (ADR 0049, 0051): for each
// language, one file per month, authors.json (writers with a reviewed live
// profile) and index.json. Node built-ins only.
//
//   buildFiles(pieces, { now, keyId, privateKeyPem, withdrawn, aheadDays, previous, profiles })
//     -> { files: Map<path, string>, skipped }   e.g. "manna/ta/2027-01.json" -> file text
//
// Each file is an envelope {format, keyId, payload, sig}: payload is the JSON
// text itself and sig is base64 DER ECDSA P-256 over the UTF-8 bytes of
// payload (SHA256withECDSA on Android). Keeping payload as a string means the
// phone verifies exactly the bytes that were signed, with no re-encoding.

// `generated` is not the build time: it is the newest change the file
// reflects (the latest updatedAt/approvedAt of its pieces and the latest
// withdrawal in that language), so an unchanged month gives the same payload
// on every run and phones do not download it again. ECDSA signatures are
// randomised, so when `previous` (the deployed files) holds a file with the
// same content signed with the same key, its bytes are kept as they are. If
// the content changed but would not get a newer `generated` (a piece left the
// month), `generated` moves to one second after the deployed one, so phones'
// rollback guard (MN-14) always sees changed files as newer.
//
// No file may exceed MAX_BYTES: the app refuses the whole file, and the app
// has no split files, so the run fails naming the language and month.

import { createSign, createVerify, createPublicKey } from 'node:crypto';
import {
  validate, minutes, validateProfile, validateAuthorEntry, ANON_NAME, AUTHOR_ID, RESERVED_AUTHOR_IDS, LANGS,
} from '../web/js/format.js';

export const MAX_BYTES = 262144; // 256 KB, the app's limit for one signed file (ADR 0049)

const PUBLIC_FIELDS = ['id', 'rev', 'cadence', 'date', 'title', 'verse', 'passage', 'more', 'reflection', 'prayer', 'thought', 'series', 'care'];
const AUTHOR_FIELDS = ['id', 'name', 'role', 'ministry']; // ADR 0051: no place
export const KEEP_WITHDRAWN_DAYS = 60; // phones cache at most 60 days (ADR 0049)
export const KEEP_WITHDRAWN_AUTHORS_DAYS = 90; // ADR 0051

export function envelope(payloadText, keyId, privateKeyPem) {
  const signer = createSign('SHA256');
  signer.update(Buffer.from(payloadText, 'utf8'));
  const sig = signer.sign({ key: privateKeyPem, dsaEncoding: 'der' }).toString('base64');
  return JSON.stringify({ format: 1, keyId, payload: payloadText, sig }) + '\n';
}

export function verifyEnvelope(fileText, publicKeyPem) {
  const env = JSON.parse(fileText);
  const v = createVerify('SHA256');
  v.update(Buffer.from(env.payload, 'utf8'));
  return v.verify({ key: publicKeyPem, dsaEncoding: 'der' }, Buffer.from(env.sig, 'base64')) ? JSON.parse(env.payload) : null;
}

/** Thrown when a file would be over MAX_BYTES; the message names the language and month (or authors). */
export class TooBigError extends Error {
  constructor(path, lang, month, bytes) {
    super(`${path} (language ${lang}, ${month}) would be ${bytes} bytes, over the app's ${MAX_BYTES}-byte limit. `
      + (month === 'authors'
        ? 'Nothing was published. Shorten bios in that language; the app cannot read split files.'
        : 'Nothing was published. Shorten or move pieces in that month; the app cannot read split files.'));
    this.name = 'TooBigError';
    this.code = 'MANNA_TOO_BIG';
  }
}

function publicEntry(p) {
  const e = {};
  const empty = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
  for (const f of PUBLIC_FIELDS) if (!empty(p[f])) e[f] = p[f];
  e.author = {};
  for (const f of AUTHOR_FIELDS) if (p.author?.[f]) e.author[f] = p.author[f];
  e.minutes = minutes(p);
  return e;
}

const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** A time as ms since the epoch: numbers as they are, ISO strings parsed, anything else 0. */
export function toMs(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') { const t = Date.parse(v); return Number.isNaN(t) ? 0 : t; }
  return 0;
}

/** A writer-controlled time (profiles): ms in (0, nowMs], anything else (future, negative, not a number) 0 or nowMs. */
export function clampMs(v, nowMs) {
  const t = toMs(v);
  return Number.isFinite(t) && t > 0 ? Math.min(t, nowMs) : 0;
}

/** A piece's newest change, clamped like profile times so a bad updatedAt never moves `generated` ahead. */
const stampOf = (p, nowMs) => Math.max(clampMs(p.updatedAt, nowMs), clampMs(p.approvedAt, nowMs));

/** Why a piece may not be published, or null. The publisher trusts no query. */
export function approvalProblem(p) {
  const a = p.approvals ?? {};
  if (p.status !== 'approved') return 'not approved';
  if (typeof p.authorUid !== 'string' || p.authorUid === '') return 'no author';
  if (typeof a.editor !== 'string' || a.editor === '' || typeof a.doctrine !== 'string' || a.doctrine === '') return 'needs both approvals';
  if (a.editor === a.doctrine) return 'the two approvals must be from different people';
  if (a.editor === p.authorUid || a.doctrine === p.authorUid) return 'the author cannot approve their own piece';
  return null;
}

/** withdrawn: ids ("<lang>-<docId>") or { id, lang, at, month } (month optional). */
function normWithdrawn(w) {
  if (typeof w === 'string') return { id: w, lang: w.slice(0, Math.max(0, w.indexOf('-'))), at: 0, month: null };
  return { id: w.id, lang: w.lang ?? w.id.slice(0, Math.max(0, w.id.indexOf('-'))), at: toMs(w.at), month: w.month ?? null };
}

const blank = (v) => typeof v !== 'string' || v.trim() === '';
const trimmed = (v) => (blank(v) ? undefined : v.trim());
const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * What each profile means for this publish (ADR 0051). profiles: Firestore
 * profiles/{uid} documents as { uid, authorId, live?, approved?, removal?,
 * takedown?, name?, role?, ministry? (legacy) }. authorIds: Map<authorId, uid> from the
 * authorIds/{id} claim docs; when an id is claimed, only the claiming profile is trusted.
 * Every profile time is clamped to (0, now], so a writer cannot push `generated` ahead.
 * Returns
 *   byUid: Map<uid, { authorId, pieces: 'publish'|'withdraw'|'anon'|'keep', snapshot, live, stamp, gone }>
 *   withdrawnAuthors: [{ id, at }] (removed or taken down; listed >= 90 days)
 *   problems: [{ id, problems }]  (never the uid)
 */
export function authorStates(profiles = [], { now = new Date(), keepDays = KEEP_WITHDRAWN_AUTHORS_DAYS, authorIds = new Map() } = {}) {
  const byUid = new Map();
  const problems = [];
  const withdrawnAuthors = new Map();
  const nowMs = now.getTime();
  const at = (v) => clampMs(v, nowMs);
  const cutoff = nowMs - keepDays * 86400000;
  const idCount = new Map();
  for (const p of profiles) if (typeof p.authorId === 'string') idCount.set(p.authorId, (idCount.get(p.authorId) ?? 0) + 1);

  for (const p of profiles) {
    if (typeof p.uid !== 'string' || p.uid === '') continue;
    const id = p.authorId;
    if (typeof id !== 'string' || !AUTHOR_ID.test(id)) {
      problems.push({ id: '(profile without a valid authorId)', problems: ['authorId: an opaque id'] });
      continue;
    }
    const s = { authorId: id, pieces: 'publish', snapshot: null, live: null, stamp: 0, gone: false };
    const why = [];
    const claim = authorIds.get(id);
    // A claimed id belongs to the claiming profile only; another profile with it gets no line.
    const trusted = claim === undefined || claim === p.uid;
    if (!trusted) why.push('authorId: claimed by another profile');
    else if (claim === undefined && idCount.get(id) > 1) why.push('authorId: used by more than one profile');

    if (trusted && isMap(p.live)) {
      const lp = validateProfile(p.live);
      if (lp.length) why.push(...lp.map((x) => `live.${x}`));
      else {
        s.live = p.live;
        s.stamp = at(p.approved?.at);
        s.snapshot = { id, name: p.live.name.trim() };
        if (!blank(p.live.role)) s.snapshot.role = p.live.role.trim();
        if (!blank(p.live.ministry)) s.snapshot.ministry = p.live.ministry.trim();
      }
    }
    if (trusted && !s.snapshot && !blank(p.name)) {
      // Legacy flat line, until the writer's first approval deletes it.
      s.snapshot = { id, name: p.name.trim() };
      if (!blank(p.role)) s.snapshot.role = p.role.trim();
      if (!blank(p.ministry)) s.snapshot.ministry = p.ministry.trim();
    }

    if (isMap(p.removal)) {
      // A missing or unknown choice means withdraw.
      s.pieces = p.removal.pieces === 'anon' ? 'anon' : 'withdraw';
      s.stamp = at(p.removal.at);
      s.gone = true;
      const pending = p.removal.done === undefined || p.removal.done === null;
      if (trusted && (pending || Math.max(at(p.removal.at), at(p.removal.done)) >= cutoff)) withdrawnAuthors.set(id, s.stamp);
    } else if (isMap(p.takedown)) {
      s.pieces = p.takedown.pieces === 'keep' ? 'keep' : 'withdraw';
      s.stamp = at(p.takedown.at);
      s.gone = true;
      if (trusted) withdrawnAuthors.set(id, s.stamp); // for as long as the take-down stands
    }
    if (why.length && (!s.gone || !trusted)) problems.push({ id, problems: why });
    if (why.length) s.live = null; // no authors.json entry
    byUid.set(p.uid, s);
  }
  return {
    byUid,
    problems,
    withdrawnAuthors: [...withdrawnAuthors].map(([id, at]) => ({ id, at })).sort((a, b) => byCodePoint(a.id, b.id)),
  };
}

/** The authors.json entry for one writer in one language (ADR 0051 key order; empty fields left out). */
function authorEntry(s, lang, langs) {
  const l = s.live;
  const e = { id: s.authorId, name: l.name.trim() };
  for (const k of ['title', 'role', 'ministry', 'country', 'verse']) if (!blank(l[k])) e[k] = l[k].trim();
  const bio = trimmed(isMap(l.bios) ? l.bios[lang] : undefined);
  if (bio) e.bio = bio;
  e.colour = l.colour;
  e.writesIn = LANGS.filter((x) => langs.has(x));
  return e;
}

/**
 * The unsigned files: Map<path, { lang, month, stamp, head, tail }> where the
 * payload is { ...head, generated, ...tail }. No signing, no clock beyond
 * `now` for the publish window and the withdrawal windows.
 */
export function buildPayloads(pieces, { now = new Date(), withdrawn = [], aheadDays = 2, profiles = [], authorIds = new Map() } = {}) {
  const today = now.toISOString().slice(0, 10);
  const last = addDays(today, aheadDays);
  const keepFrom = addDays(today, -KEEP_WITHDRAWN_DAYS);
  const skipped = [];
  const byLangMonth = new Map();
  const nowMs = now.getTime();
  const gone = withdrawn.map(normWithdrawn).map((w) => ({ ...w, at: clampMs(w.at, nowMs) }));
  const goneIds = new Set(gone.map((w) => w.id));
  const authors = authorStates(profiles, { now, authorIds });
  const published = new Map(); // uid -> Map<lang, earliest stamp>

  for (const raw of pieces) {
    if (goneIds.has(raw.id) || raw.date > last) continue;
    const s = authors.byUid.get(raw.authorUid);
    let p = raw;
    let stamp = stampOf(raw, nowMs);
    if (s?.pieces === 'withdraw') {
      // The writer left or was taken down: the piece leaves the month files.
      if (typeof raw.date === 'string' && raw.date >= keepFrom && !goneIds.has(raw.id)) {
        gone.push({ id: raw.id, lang: raw.lang, at: s.stamp, month: raw.date.slice(0, 7) });
        goneIds.add(raw.id);
      }
      continue;
    }
    // A writer with no reviewed line (no live page, no legacy line, or an untrusted id) shows
    // as anonymous: the stored line may come from an unreviewed draft. Their name appears
    // once an editor approves their page.
    if (s?.pieces === 'anon' || (s && !s.snapshot)) p = { ...raw, author: { id: 'anon', name: ANON_NAME[raw.lang] } };
    else if (s?.snapshot) p = { ...raw, author: s.snapshot };
    if (s) stamp = Math.max(stamp, s.stamp);

    const problems = validate(p);
    const why = approvalProblem(p);
    if (why) problems.unshift(`approval: ${why}`);
    if (problems.length) { skipped.push({ id: p.id, problems }); continue; }
    const key = `${p.lang}|${p.date.slice(0, 7)}`;
    if (!byLangMonth.has(key)) byLangMonth.set(key, []);
    byLangMonth.get(key).push({ entry: publicEntry(p), stamp });
    if (s && s.pieces === 'publish') {
      if (!published.has(raw.authorUid)) published.set(raw.authorUid, new Map());
      const m = published.get(raw.authorUid);
      m.set(p.lang, Math.min(m.get(p.lang) ?? Infinity, stampOf(raw, nowMs)));
    }
  }

  // A withdrawal changes the index and (when known) its month.
  const goneStamp = (lang, month) => Math.max(0, ...gone
    .filter((w) => w.lang === lang && (month === null || w.month === null || w.month === month)).map((w) => w.at));
  const authorsGoneStamp = Math.max(0, ...authors.withdrawnAuthors.map((w) => w.at));

  const out = new Map();
  const months = new Map();
  for (const [key, rows] of [...byLangMonth].sort()) {
    const [lang, month] = key.split('|');
    const entries = rows.map((r) => r.entry)
      .sort((a, b) => (a.date + a.cadence + a.id).localeCompare(b.date + b.cadence + b.id));
    const stamp = Math.max(goneStamp(lang, month), ...rows.map((r) => r.stamp));
    out.set(`manna/${lang}/${month}.json`, { lang, month, stamp, head: { format: 1, lang, month }, tail: { entries } });
    if (!months.has(lang)) months.set(lang, []);
    months.get(lang).push({ month, stamp });
  }

  // authors.json: writers with a valid live profile, still here, with a published piece in that language.
  const authorProblems = [...authors.problems];
  const authorsStamp = new Map();
  for (const lang of [...months.keys()].sort()) {
    const list = [];
    let stamp = authorsGoneStamp;
    for (const [uid, langs] of published) {
      const s = authors.byUid.get(uid);
      if (!s.live || s.gone || RESERVED_AUTHOR_IDS.includes(s.authorId) || !langs.has(lang)) continue;
      const e = authorEntry(s, lang, langs);
      const problems = validateAuthorEntry(e, lang);
      if (problems.length) { authorProblems.push({ id: `${s.authorId} (${lang})`, problems }); continue; }
      list.push(e);
      // Changes when the profile is approved or the writer starts writing in a language.
      stamp = Math.max(stamp, s.stamp, ...langs.values());
    }
    if (!list.length) continue;
    list.sort((a, b) => byCodePoint(a.id, b.id));
    out.set(`manna/${lang}/authors.json`, { lang, month: 'authors', stamp, head: { format: 1, lang }, tail: { authors: list } });
    authorsStamp.set(lang, stamp);
  }

  // Every language gets an index, even with no pieces yet, so readers (app and
  // aelsha.in) can ask for any of the LANGS without a missing file.
  const langs = new Set([...LANGS, ...months.keys(), ...pieces.map((p) => p.lang)]);
  const withdrawnAuthors = authors.withdrawnAuthors.map((w) => w.id);
  for (const lang of [...langs].sort()) {
    const ms = (months.get(lang) ?? []).sort((a, b) => a.month.localeCompare(b.month));
    const ids = [...new Set(gone.filter((w) => w.lang === lang).map((w) => w.id))].sort();
    const aStamp = authorsStamp.get(lang);
    const stamp = Math.max(goneStamp(lang, null), authorsGoneStamp, aStamp ?? 0, ...ms.map((m) => m.stamp));
    const tail = { months: ms.map((m) => m.month), withdrawn: ids };
    if (aStamp !== undefined) tail.authorsRev = new Date(aStamp).toISOString();
    tail.withdrawnAuthors = withdrawnAuthors;
    out.set(`manna/${lang}/index.json`, { lang, month: 'index', stamp, head: { format: 1, lang }, tail });
  }
  return { payloads: out, skipped, authorProblems };
}

const payloadText = (f, stamp) => JSON.stringify({ ...f.head, generated: new Date(stamp).toISOString(), ...f.tail });
const withoutGenerated = (text) => { const o = JSON.parse(text); delete o.generated; return JSON.stringify(o); };

/** The deployed file, if it is ours (same key id, signature verifies) and parses. */
function readPrevious(text, keyId, publicKeyPem) {
  try {
    const env = JSON.parse(text);
    if (env.format !== 1 || env.keyId !== keyId || !verifyEnvelope(text, publicKeyPem)) return null;
    return { text, payload: env.payload, generated: toMs(JSON.parse(env.payload).generated) };
  } catch {
    return null;
  }
}

/**
 * pieces: approved pieces (any language), each with lang, id, rev, status,
 * authorUid, approvals and the format fields. Pieces dated after today +
 * aheadDays (UTC) are held back. Pieces that fail the format or the approval
 * rules are skipped and reported, never published.
 * previous: Map<path, file text> of the deployed files (optional).
 * profiles: profiles/{uid} documents with their uid (ADR 0051). Each piece's
 * author line is rebuilt from its writer's live profile ({id, name, role?,
 * ministry?}), or from the legacy flat line until the first approval; a writer with
 * neither (or whose authorId another profile claimed) shows as anonymous. A
 * writer's removal or take-down withdraws their pieces or makes them
 * anonymous; those months get a newer `generated`. authors.json lists the
 * writers with a valid live profile and a published piece in that language.
 */
export function buildFiles(pieces, { now = new Date(), keyId, privateKeyPem, withdrawn = [], aheadDays = 2, previous = new Map(), profiles = [], authorIds = new Map() }) {
  const { payloads, skipped, authorProblems } = buildPayloads(pieces, { now, withdrawn, aheadDays, profiles, authorIds });
  const publicKeyPem = previous.size ? createPublicKey(privateKeyPem).export({ type: 'spki', format: 'pem' }) : null;
  const files = new Map();
  const generatedOf = new Map();
  // Index files last: authorsRev is the authors file's final `generated`.
  const order = [...payloads].sort(([, a], [, b]) => (a.month === 'index') - (b.month === 'index'));
  for (const [path, f0] of order) {
    let f = f0;
    if (f.month === 'index' && f.tail.authorsRev !== undefined) {
      const rev = generatedOf.get(`manna/${f.lang}/authors.json`);
      f = { ...f, stamp: Math.max(f.stamp, rev), tail: { ...f.tail, authorsRev: new Date(rev).toISOString() } };
    }
    let stamp = f.stamp;
    let text = payloadText(f, stamp);
    let file = null;
    const prev = previous.has(path) ? readPrevious(previous.get(path), keyId, publicKeyPem) : null;
    if (prev && withoutGenerated(prev.payload) === withoutGenerated(text)) {
      file = prev.text; // unchanged: keep the deployed bytes
      stamp = prev.generated;
    } else if (prev && prev.generated >= stamp) {
      stamp = prev.generated + 1000;
      text = payloadText(f, stamp);
    }
    file ??= envelope(text, keyId, privateKeyPem);
    const bytes = Buffer.byteLength(file, 'utf8');
    if (bytes > MAX_BYTES) throw new TooBigError(path, f.lang, f.month, bytes);
    files.set(path, file);
    generatedOf.set(path, stamp);
  }
  return { files: new Map([...files].sort(([a], [b]) => byCodePoint(a, b))), skipped, authorProblems };
}
