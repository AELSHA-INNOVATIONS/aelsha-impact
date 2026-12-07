// Builds the signed Manna files phones read (ADR 0049): for each language,
// one file per month plus index.json. Node built-ins only.
//
//   buildFiles(pieces, { now, keyId, privateKeyPem, withdrawn, aheadDays })
//     -> Map<path, string>   e.g. "manna/ta/2027-01.json" -> file text
//
// Each file is an envelope {format, keyId, payload, sig}: payload is the JSON
// text itself and sig is base64 DER ECDSA P-256 over the UTF-8 bytes of
// payload (SHA256withECDSA on Android). Keeping payload as a string means the
// phone verifies exactly the bytes that were signed, with no re-encoding.

import { createSign, createVerify } from 'node:crypto';
import { validate, minutes } from '../shared/format.js';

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

function publicEntry(p) {
  const e = {};
  for (const f of PUBLIC_FIELDS) if (p[f] !== undefined && p[f] !== null && p[f] !== '') e[f] = p[f];
  e.author = {};
  for (const f of AUTHOR_FIELDS) if (p.author?.[f]) e.author[f] = p.author[f];
  e.minutes = minutes(p);
  return e;
}

const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/**
 * pieces: approved pieces (any language), each with lang, id, rev and the
 * format fields. Pieces dated after today + aheadDays (UTC) are held back.
 * Invalid pieces are skipped and reported, never published.
 */
export function buildFiles(pieces, { now = new Date(), keyId, privateKeyPem, withdrawn = [], aheadDays = 2 }) {
  const today = now.toISOString().slice(0, 10);
  const last = addDays(today, aheadDays);
  const generated = now.toISOString();
  const skipped = [];
  const byLangMonth = new Map();
  const gone = new Set(withdrawn);

  for (const p of pieces) {
    if (gone.has(p.id) || p.date > last) continue;
    const problems = validate(p);
    if (problems.length) { skipped.push({ id: p.id, problems }); continue; }
    const key = `${p.lang}|${p.date.slice(0, 7)}`;
    if (!byLangMonth.has(key)) byLangMonth.set(key, []);
    byLangMonth.get(key).push(publicEntry(p));
  }

  const files = new Map();
  const months = new Map();
  for (const [key, entries] of [...byLangMonth].sort()) {
    const [lang, month] = key.split('|');
    entries.sort((a, b) => (a.date + a.cadence + a.id).localeCompare(b.date + b.cadence + b.id));
    const payload = JSON.stringify({ format: 1, lang, month, generated, entries });
    files.set(`manna/${lang}/${month}.json`, envelope(payload, keyId, privateKeyPem));
    if (!months.has(lang)) months.set(lang, []);
    months.get(lang).push(month);
  }
  const langs = new Set([...months.keys(), ...pieces.map((p) => p.lang)]);
  for (const lang of langs) {
    const payload = JSON.stringify({
      format: 1, lang, generated, months: (months.get(lang) ?? []).sort(),
      withdrawn: [...gone].filter((id) => id.startsWith(`${lang}-`)).sort(),
    });
    files.set(`manna/${lang}/index.json`, envelope(payload, keyId, privateKeyPem));
  }
  return { files, skipped };
}
