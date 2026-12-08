// Manna publisher (ADR 0049, 0050, 0051): reads approved pieces and writer
// profiles from the Desk's Firestore, signs them with buildFiles() and writes a complete Firebase
// Hosting site for the files host: a neutral Hosting site inside the
// aelsha-manna project (https://<MANNA_FILES_SITE>.web.app/manna/...), never
// the project's default site, so the host name reveals neither Aelsha nor
// Manna (ADR 0008).
// Every run builds the whole site, and every deploy replaces the whole
// release, so withdrawn and deleted pieces leave with no public history.
// After the site is written it finishes writer removals in Firestore (ADR
// 0051): the writer's pieces become withdrawn or anonymous, and the profile
// keeps only authorId and the removal marker (with done); an audit record is added.
//
//   node publish/run.mjs [outDir]          (default outDir: ./site)
//
// Env:
//   GOOGLE_OAUTH_ACCESS_TOKEN  access token (google-github-actions/auth, token_format: access_token)
//   MANNA_SIGNING_KEY          PKCS#8 PEM, EC P-256. Never logged, never written to disk.
//   MANNA_KEY_ID               key id in the envelope (default k1)
//   MANNA_FIRESTORE_PROJECT    Firestore project (default aelsha-manna)
//   MANNA_FILES_SITE           Hosting site id of the files host, e.g. leafline-files (required)
//   MANNA_FILES_BASE_URL       optional, e.g. https://leafline-files.web.app: the deployed files are
//                              read first, so unchanged files keep their exact bytes (no re-download)
//
// Node built-ins only (fetch, crypto, fs).

import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createPrivateKey } from 'node:crypto';
import { buildFiles, buildPayloads, toMs, clampMs, KEEP_WITHDRAWN_DAYS } from './build.mjs';
import { ANON_NAME, AUTHOR_ID } from '../web/js/format.js';

const FIRESTORE = 'https://firestore.googleapis.com/v1';
const PUBLIC_ID = /^[A-Za-z0-9]{1,40}$/;

// A files site id must be neutral: no Aelsha, Manna, Bible or church meaning
// (site ids are permanent and are the host name phones see).
const SITE_ID = /^[a-z0-9][a-z0-9-]{4,28}[a-z0-9]$/;
const NOT_NEUTRAL = /aelsha|manna|bible|church|gospel|jesus|christ|faith|pray|scripture|devotion|sermon|pastor/;
export function checkSiteId(site) {
  if (!site) throw new Error('MANNA_FILES_SITE is not set (the neutral Hosting site id, e.g. leafline-files)');
  if (!SITE_ID.test(site)) throw new Error('MANNA_FILES_SITE must be a Hosting site id: 6-30 lowercase letters, digits and dashes');
  if (NOT_NEUTRAL.test(site)) throw new Error('MANNA_FILES_SITE must be neutral: no Aelsha, Manna, Bible or church words');
  return site;
}

// Firebase Hosting config for the files site. Short cache so a withdrawal
// reaches phones within minutes of a publish; no redirects (the app treats a
// redirect as a failure).
export const filesSiteConfig = (site) => ({
  hosting: {
    site,
    public: 'public',
    ignore: ['**/.*'],
    cleanUrls: false,
    trailingSlash: false,
    headers: [
      {
        source: '/manna/**',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=300' },
          { key: 'Content-Type', value: 'application/json; charset=utf-8' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
        ],
      },
      {
        source: '**',
        headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }],
      },
    ],
  },
});

/** Firestore REST Value -> plain JS value. */
export function decodeValue(v) {
  if (v == null) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('mapValue' in v) return decodeFields(v.mapValue.fields ?? {});
  if ('arrayValue' in v) return (v.arrayValue.values ?? []).map(decodeValue);
  return null;
}
const decodeFields = (fields) => Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, decodeValue(v)]));

/** Plain JS value -> Firestore REST Value (whole numbers as integers). */
export function encodeValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encodeValue) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encodeValue(x)])) } };
}

/** One collection; with `field`, only documents where field == value. Each row has docId and the document's updateTime. */
async function runQuery(fetchFn, project, token, collection, field, value) {
  const url = `${FIRESTORE}/projects/${project}/databases/(default)/documents:runQuery`;
  const body = { structuredQuery: { from: [{ collectionId: collection }] } };
  if (field) body.structuredQuery.where = { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { stringValue: value } } };
  const res = await fetchFn(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Firestore ${collection} query failed: HTTP ${res.status}`);
  const rows = await res.json();
  return rows.filter((r) => r.document).map((r) => ({
    docId: r.document.name.split('/').pop(),
    ...decodeFields(r.document.fields ?? {}),
    updateTime: r.document.updateTime,
  }));
}

/** The id phones see: "<lang>-<Firestore doc id>" (buildFiles groups withdrawn ids by the lang prefix). */
export const publicId = (lang, docId) => `${lang}-${docId}`;

/** Reads approved pieces, the withdrawn ids and the writer profiles from Firestore. */
export async function readDesk({ fetchFn, project, token, now }) {
  const approved = await runQuery(fetchFn, project, token, 'pieces', 'status', 'approved');
  const withdrawnDocs = await runQuery(fetchFn, project, token, 'pieces', 'status', 'withdrawn');
  const deletes = await runQuery(fetchFn, project, token, 'audit', 'to', 'deleted');
  const profiles = (await runQuery(fetchFn, project, token, 'profiles')).map(({ docId, ...d }) => ({ ...d, uid: docId }));
  // authorIds/{id} {uid}: who claimed each author id (ADR 0051); only that profile is trusted.
  const authorIds = new Map((await runQuery(fetchFn, project, token, 'authorIds'))
    .filter((c) => AUTHOR_ID.test(c.docId) && typeof c.uid === 'string').map((c) => [c.docId, c.uid]));

  const cutoffMs = now.getTime() - KEEP_WITHDRAWN_DAYS * 86400000;
  const cutoffDate = new Date(cutoffMs).toISOString().slice(0, 10);

  // buildFiles checks status, both approvals, two different people and
  // neither the author again, and reports what it skips.
  const pieces = approved
    .filter((d) => PUBLIC_ID.test(d.docId))
    .map((d) => ({ ...d, id: publicId(d.lang, d.docId) }));

  // { id, lang, at, month }: `at` and `month` let buildFiles date the change.
  const withdrawn = new Map();
  const add = (lang, docId, at, date) => {
    const id = publicId(lang, docId);
    const w = { id, lang, at, month: typeof date === 'string' && /^\d{4}-\d{2}/.test(date) ? date.slice(0, 7) : null };
    const had = withdrawn.get(id);
    if (!had || had.at < at) withdrawn.set(id, w);
  };
  for (const d of withdrawnDocs) {
    if (PUBLIC_ID.test(d.docId) && typeof d.date === 'string' && d.date >= cutoffDate) add(d.lang, d.docId, toMs(d.updatedAt), d.date);
  }
  // A deletion's audit entry carries the piece's lang and date. Older entries
  // without them list the id under every language that has pieces.
  const langs = new Set([...approved, ...withdrawnDocs].map((d) => d.lang));
  for (const a of deletes) {
    if (!PUBLIC_ID.test(a.pieceId ?? '') || !(Number(a.at) >= cutoffMs)) continue;
    if (typeof a.date === 'string' && a.date < cutoffDate) continue;
    for (const lang of typeof a.lang === 'string' ? [a.lang] : langs) add(lang, a.pieceId, toMs(a.at), a.date);
  }
  return { pieces, profiles, authorIds, withdrawn: [...withdrawn.values()].sort((x, y) => x.id.localeCompare(y.id)) };
}

// Profile fields a finished removal deletes (ADR 0051): everything but authorId and the
// removal marker {at, pieces, by, done}, which the publisher still needs (pieces: anon or
// withdraw for pieces met later; at: a stable `generated`; done: the 90-day withdrawnAuthors
// window). The audit records stay. The legacy flat line goes too.
export const ERASED_PROFILE_FIELDS = ['draft', 'live', 'consent', 'review', 'approved', 'takedown', 'name', 'role', 'ministry', 'place'];

const sameAuthor = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * The Firestore writes that finish writer removals (ADR 0051, steps 2 and 5).
 * pieces: the approved pieces read this run (with docId and authorUid).
 * Each writer's writes form one group, committed together: the profile erasure comes
 * first with the profile's updateTime from the same read as its precondition, so a
 * removal cancelled after the read wins and none of that writer's writes land.
 * Pure; returns { writes, done: [{ authorId, withdrawn, anon, writes }] }.
 */
export function removalWrites({ project, pieces, profiles, now }) {
  const root = `projects/${project}/databases/(default)/documents`;
  const nowMs = now.getTime();
  const writes = [];
  const done = [];
  for (const p of profiles) {
    const r = p.removal;
    if (r === null || typeof r !== 'object' || Array.isArray(r) || typeof p.uid !== 'string' || !AUTHOR_ID.test(p.authorId ?? '')) continue;
    const choice = r.pieces === 'anon' ? 'anon' : 'withdraw'; // a missing or unknown choice means withdraw
    const at = clampMs(r.at, nowMs) || nowMs; // writer-set: never in the future
    const group = [];
    const pending = r.done === undefined || r.done === null;
    if (pending) {
      const erased = ERASED_PROFILE_FIELDS.filter((f) => f in p);
      group.push({ update: { name: `${root}/profiles/${p.uid}`, fields: encodeValue({ removal: { done: nowMs } }).mapValue.fields },
        updateMask: { fieldPaths: [...ERASED_PROFILE_FIELDS, 'removal.done'] },
        currentDocument: typeof p.updateTime === 'string' ? { updateTime: p.updateTime } : { exists: true } });
      group.push({ update: { name: `${root}/profiles/${p.uid}/audit/publisher-removal-${nowMs}`,
        fields: encodeValue({ at: nowMs, by: 'publisher', action: 'removal-done', fields: erased }).mapValue.fields },
      currentDocument: { exists: false } });
    }
    let withdrawn = 0;
    let anon = 0;
    for (const piece of pieces) {
      if (piece.authorUid !== p.uid || typeof piece.docId !== 'string') continue;
      const author = { id: 'anon', name: ANON_NAME[piece.lang] ?? ANON_NAME.en };
      const name = `${root}/pieces/${piece.docId}`;
      if (choice === 'withdraw') {
        group.push({ update: { name, fields: encodeValue({ status: 'withdrawn', updatedAt: at, author }).mapValue.fields },
          updateMask: { fieldPaths: ['status', 'updatedAt', 'author'] }, currentDocument: { exists: true } });
        withdrawn++;
      } else if (!sameAuthor(piece.author, author)) {
        group.push({ update: { name, fields: encodeValue({ author }).mapValue.fields },
          updateMask: { fieldPaths: ['author'] }, currentDocument: { exists: true } });
        anon++;
      }
    }
    writes.push(...group);
    if (withdrawn || anon || pending) done.push({ authorId: p.authorId, withdrawn, anon, writes: group });
  }
  return { writes, done };
}

/**
 * Commits one writer's writes atomically, in batches (Firestore allows 500 per commit;
 * the first batch holds the profile erasure and its precondition). Returns false when a
 * precondition no longer holds (the profile changed after the read); throws on other errors.
 */
async function commit({ fetchFn, project, token, writes }) {
  const url = `${FIRESTORE}/projects/${project}/databases/(default)/documents:commit`;
  for (let i = 0; i < writes.length; i += 400) {
    const res = await fetchFn(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ writes: writes.slice(i, i + 400) }),
    });
    if (res.ok) continue;
    let status = '';
    try { status = (await res.json())?.error?.status ?? ''; } catch { /* no body */ }
    if (i === 0 && (status === 'FAILED_PRECONDITION' || status === 'ABORTED')) return false;
    throw new Error(`Firestore commit failed: HTTP ${res.status} (the site was built; removals finish next run)`);
  }
  return true;
}

/** The deployed files, by path; a missing or unreadable file is just left out. */
export async function readDeployed({ fetchFn, baseUrl, paths, log }) {
  const previous = new Map();
  if (!baseUrl) return previous;
  const base = baseUrl.replace(/\/+$/, '');
  if (!/^https:\/\/[a-z0-9.-]+$/.test(base)) throw new Error('MANNA_FILES_BASE_URL must be https://<host> with no path');
  let missing = 0;
  await Promise.all(paths.map(async (path) => {
    try {
      const res = await fetchFn(`${base}/${path}`, { method: 'GET', redirect: 'error', cache: 'no-store' });
      if (res.ok) previous.set(path, await res.text()); else missing++;
    } catch {
      missing++;
    }
  }));
  log(`read ${previous.size} deployed files (${missing} new or unreadable)`);
  return previous;
}

/** Writes outDir/public/... and outDir/firebase.json. Returns the counts. */
export async function run({ env, fetchFn = fetch, outDir, now = new Date(), log = console.log }) {
  const token = env.GOOGLE_OAUTH_ACCESS_TOKEN;
  const pem = env.MANNA_SIGNING_KEY;
  if (!token) throw new Error('GOOGLE_OAUTH_ACCESS_TOKEN is not set');
  if (!pem) throw new Error('MANNA_SIGNING_KEY is not set');
  let key;
  try {
    key = createPrivateKey(pem);
  } catch {
    throw new Error('MANNA_SIGNING_KEY is not a readable private key'); // never echo the value
  }
  if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') {
    throw new Error('MANNA_SIGNING_KEY must be an EC P-256 key');
  }
  const project = env.MANNA_FIRESTORE_PROJECT || 'aelsha-manna';
  const keyId = env.MANNA_KEY_ID || 'k1';
  const site = checkSiteId(env.MANNA_FILES_SITE);

  const { pieces, withdrawn, profiles, authorIds } = await readDesk({ fetchFn, project, token, now });
  const paths = [...buildPayloads(pieces, { now, withdrawn, profiles, authorIds }).payloads.keys()];
  const previous = await readDeployed({ fetchFn, baseUrl: env.MANNA_FILES_BASE_URL, paths, log });
  let built;
  try {
    built = buildFiles(pieces, { now, keyId, privateKeyPem: pem, withdrawn, previous, profiles, authorIds });
  } catch (e) {
    if (e.code === 'MANNA_TOO_BIG') throw e; // names the language and month, no key material
    throw new Error('Signing failed (check MANNA_SIGNING_KEY)');
  }
  const { files, skipped, authorProblems } = built;

  const out = resolve(outDir);
  if (out === resolve('.') || out === dirname(out)) throw new Error('outDir must be a dedicated folder');
  await rm(out, { recursive: true, force: true });
  const pub = join(out, 'public');
  await mkdir(pub, { recursive: true });
  await writeFile(join(pub, 'index.html'), '<!DOCTYPE html><title></title>\n');
  for (const [path, text] of files) {
    const target = join(pub, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, text);
  }
  await writeFile(join(out, 'firebase.json'), JSON.stringify(filesSiteConfig(site), null, 2) + '\n');

  for (const s of skipped) log(`skipped ${s.id}: ${s.problems.join('; ')}`);
  for (const a of authorProblems) log(`no author entry for ${a.id}: ${a.problems.join('; ')}`);
  log(`built ${files.size} files from ${pieces.length} approved pieces; ${withdrawn.length} withdrawn ids; ${skipped.length} skipped`);

  // Finish removals only after the site is written; a failed run leaves Firestore as it was
  // or half done, and the next run completes it (every step is idempotent).
  // Each writer's removal commits on its own, guarded by the profile's updateTime.
  const { done } = removalWrites({ project, pieces, profiles, now });
  let removals = 0;
  for (const d of done) {
    if (d.writes.length && !(await commit({ fetchFn, project, token, writes: d.writes }))) {
      log(`removal of ${d.authorId}: the profile changed after it was read (e.g. cancelled); nothing written, next run decides`);
      continue;
    }
    removals++;
    log(`removal of ${d.authorId}: ${d.withdrawn} pieces withdrawn, ${d.anon} made anonymous`);
  }
  return { files: files.size, pieces: pieces.length, withdrawn: withdrawn.length, skipped: skipped.length, removals };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  run({ env: process.env, outDir: process.argv[2] ?? 'site' }).catch((e) => {
    console.error(`publish failed: ${e.message}`);
    process.exit(1);
  });
}
