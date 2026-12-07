// Builds the signed Manna files phones read (ADR 0049): for each language,
// one file per month plus index.json. Node built-ins only.
//
//   buildFiles(pieces, { now, keyId, privateKeyPem, withdrawn, aheadDays, previous })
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
import { validate, minutes } from '../web/js/format.js';

export const MAX_BYTES = 262144; // 256 KB, the app's limit for one signed file (ADR 0049)

const PUBLIC_FIELDS = ['id', 'rev', 'cadence', 'date', 'title', 'verse', 'passage', 'reflection', 'prayer', 'thought', 'series', 'care'];
const AUTHOR_FIELDS = ['id', 'name', 'role', 'ministry', 'place'];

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

/** Thrown when a file would be over MAX_BYTES; the message names the language and month. */
export class TooBigError extends Error {
  constructor(path, lang, month, bytes) {
    super(`${path} (language ${lang}, ${month}) would be ${bytes} bytes, over the app's ${MAX_BYTES}-byte limit. `
      + 'Nothing was published. Shorten or move pieces in that month; the app cannot read split files.');
    this.name = 'TooBigError';
    this.code = 'MANNA_TOO_BIG';
  }
}

function publicEntry(p) {
  const e = {};
  for (const f of PUBLIC_FIELDS) if (p[f] !== undefined && p[f] !== null && p[f] !== '') e[f] = p[f];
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
const stampOf = (p) => Math.max(toMs(p.updatedAt), toMs(p.approvedAt));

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

/**
 * The unsigned files: Map<path, { lang, month, stamp, head, tail }> where the
 * payload is { ...head, generated, ...tail }. No signing, no clock beyond
 * `now` for the publish window.
 */
export function buildPayloads(pieces, { now = new Date(), withdrawn = [], aheadDays = 2 } = {}) {
  const today = now.toISOString().slice(0, 10);
  const last = addDays(today, aheadDays);
  const skipped = [];
  const byLangMonth = new Map();
  const gone = withdrawn.map(normWithdrawn);
  const goneIds = new Set(gone.map((w) => w.id));

  for (const p of pieces) {
    if (goneIds.has(p.id) || p.date > last) continue;
    const problems = validate(p);
    const why = approvalProblem(p);
    if (why) problems.unshift(`approval: ${why}`);
    if (problems.length) { skipped.push({ id: p.id, problems }); continue; }
    const key = `${p.lang}|${p.date.slice(0, 7)}`;
    if (!byLangMonth.has(key)) byLangMonth.set(key, []);
    byLangMonth.get(key).push({ entry: publicEntry(p), stamp: stampOf(p) });
  }

  // A withdrawal changes the index and (when known) its month.
  const goneStamp = (lang, month) => Math.max(0, ...gone
    .filter((w) => w.lang === lang && (month === null || w.month === null || w.month === month)).map((w) => w.at));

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
  const langs = new Set([...months.keys(), ...pieces.map((p) => p.lang)]);
  for (const lang of [...langs].sort()) {
    const ms = (months.get(lang) ?? []).sort((a, b) => a.month.localeCompare(b.month));
    const ids = [...new Set(gone.filter((w) => w.lang === lang).map((w) => w.id))].sort();
    const stamp = Math.max(goneStamp(lang, null), ...ms.map((m) => m.stamp));
    out.set(`manna/${lang}/index.json`, {
      lang, month: 'index', stamp, head: { format: 1, lang }, tail: { months: ms.map((m) => m.month), withdrawn: ids },
    });
  }
  return { payloads: out, skipped };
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
 */
export function buildFiles(pieces, { now = new Date(), keyId, privateKeyPem, withdrawn = [], aheadDays = 2, previous = new Map() }) {
  const { payloads, skipped } = buildPayloads(pieces, { now, withdrawn, aheadDays });
  const publicKeyPem = previous.size ? createPublicKey(privateKeyPem).export({ type: 'spki', format: 'pem' }) : null;
  const files = new Map();
  for (const [path, f] of payloads) {
    let stamp = f.stamp;
    let text = payloadText(f, stamp);
    let file = null;
    const prev = previous.has(path) ? readPrevious(previous.get(path), keyId, publicKeyPem) : null;
    if (prev && withoutGenerated(prev.payload) === withoutGenerated(text)) {
      file = prev.text; // unchanged: keep the deployed bytes
    } else if (prev && prev.generated >= stamp) {
      stamp = prev.generated + 1000;
      text = payloadText(f, stamp);
    }
    file ??= envelope(text, keyId, privateKeyPem);
    const bytes = Buffer.byteLength(file, 'utf8');
    if (bytes > MAX_BYTES) throw new TooBigError(path, f.lang, f.month, bytes);
    files.set(path, file);
  }
  return { files, skipped };
}
