// Manna piece format: one rule set shared by the Writer's Desk pages, the
// publisher and the format check (ADR 0049 and 0050 in aelsha-firstfruits).
// Plain JavaScript module, no dependencies; runs in browsers and Node 20+.

export const LANGS = ['en', 'ta', 'es', 'pt-BR', 'fr', 'ru', 'zh-Hans', 'de', 'te', 'ml'];
export const CADENCES = ['daily', 'weekly', 'monthly'];

// USFM book codes, in canon order, as :core:scripture uses them.
export const BOOKS = ('GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ' +
  'ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL ' +
  'MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS ' +
  '1PE 2PE 1JN 2JN 3JN JUD REV').split(' ');

// How each script is measured. "words" splits on spaces; "chars" counts letters
// (grapheme-ish: code points minus spaces and punctuation).
const INDIC = { unit: 'chars', reflection: [1300, 2400], prayer: [150, 650], perMinute: 650 };
const CJK = { unit: 'chars', reflection: [350, 700], prayer: [50, 180], perMinute: 250 };
const WORDS = { unit: 'words', reflection: [200, 350], prayer: [25, 90], perMinute: 200 };
export const MEASURE = { ta: INDIC, te: INDIC, ml: INDIC, 'zh-Hans': CJK };
export const measureFor = (lang) => MEASURE[lang] ?? WORDS;

export const THOUGHT_MAX = (lang) => (lang === 'zh-Hans' ? 60 : 120);
export const SERIES_MAX = 60; // characters (code points); the app mirrors this

export function countWords(text) {
  const t = text.trim();
  return t === '' ? 0 : t.split(/\s+/u).length;
}

export function countChars(text) {
  return [...text.replace(/[\s\p{P}]/gu, '')].length;
}

export function size(text, lang) {
  return measureFor(lang).unit === 'chars' ? countChars(text) : countWords(text);
}

/** Reading time in whole minutes (at least 1) for title + reflection + prayer + thought. */
export function minutes(piece) {
  const m = measureFor(piece.lang);
  const all = [piece.title, piece.reflection, piece.prayer, piece.thought].join('\n');
  return Math.max(1, Math.round(size(all, piece.lang) / m.perMinute));
}

// "PHP 4:6-7", "PSA 23:1", "PSA 23", "GEN 1-2"
const REF = /^([1-3]?[A-Z]{2,3}) (\d{1,3})(?::(\d{1,3})(?:-(\d{1,3}))?|-(\d{1,3}))?$/;

export function parseRef(ref) {
  const m = REF.exec(ref ?? '');
  if (!m || !BOOKS.includes(m[1])) return null;
  const chapter = +m[2];
  const verseFrom = m[3] ? +m[3] : null;
  const verseTo = m[4] ? +m[4] : verseFrom;
  const chapterTo = m[5] ? +m[5] : chapter;
  if (chapter < 1 || chapterTo < chapter || (verseFrom !== null && (verseFrom < 1 || verseTo < verseFrom))) return null;
  return { book: m[1], chapter, chapterTo, verseFrom, verseTo };
}

const BAD_CHARS = /[\u0000-\u0008\u000B-\u001F\u007F‎‏‪-‮⁦-⁩]/u;
const URL_LIKE = /(https?:\/\/|www\.|\b[\w-]+\.(com|org|net|in|io|app|info|me)\b)/iu;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/u;
const PHONE = /(\+?\d[\d\s-]{6,}\d)/u;
const HTML = /<[^>]+>/u;

function plainTextProblems(field, text) {
  const out = [];
  if (BAD_CHARS.test(text)) out.push(`${field}: contains hidden control or direction characters`);
  if (HTML.test(text)) out.push(`${field}: no HTML tags`);
  if (URL_LIKE.test(text)) out.push(`${field}: no web links`);
  if (EMAIL.test(text)) out.push(`${field}: no email addresses`);
  if (PHONE.test(text)) out.push(`${field}: no phone numbers`);
  return out;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function validDate(s) {
  if (!DATE.test(s ?? '')) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/**
 * Checks a piece against the Manna format. Returns a list of plain-English
 * problems; an empty list means the piece is publishable as far as format goes
 * (reviewers still decide everything else).
 */
export function validate(piece) {
  const p = [];
  const lang = piece.lang;
  if (!LANGS.includes(lang)) p.push('lang: not one of the ten app languages');
  if (!CADENCES.includes(piece.cadence)) p.push('cadence: daily, weekly or monthly');
  if (!validDate(piece.date)) p.push('date: a real date as YYYY-MM-DD');
  else if (piece.cadence === 'weekly' && new Date(`${piece.date}T00:00:00Z`).getUTCDay() !== 1) p.push('date: weekly pieces start on a Monday');
  else if (piece.cadence === 'monthly' && !piece.date.endsWith('-01')) p.push('date: monthly pieces start on the 1st');

  const title = (piece.title ?? '').trim();
  if (lang === 'zh-Hans') {
    if (countChars(title) < 2 || countChars(title) > 16) p.push('title: 2 to 16 characters');
  } else if (countWords(title) < 2 || countWords(title) > 8) {
    p.push('title: 2 to 8 words');
  }

  const verse = parseRef(piece.verse);
  if (!verse) p.push('verse: a reference like "PHP 4:6-7"');
  else if (verse.verseFrom === null || verse.chapterTo !== verse.chapter || verse.verseTo - verse.verseFrom > 2) {
    p.push('verse: 1 to 3 verses in one chapter');
  }
  if (piece.passage) {
    const pass = parseRef(piece.passage);
    if (!pass) p.push('passage: a reference like "PHP 4:4-9" or "PSA 23"');
    else if (pass.chapterTo - pass.chapter > 1) p.push('passage: at most 2 chapters');
  }

  const m = measureFor(lang);
  const unit = m.unit === 'chars' ? 'characters' : 'words';
  for (const [field, [lo, hi]] of [['reflection', m.reflection], ['prayer', m.prayer]]) {
    const n = size(piece[field] ?? '', lang);
    if (n < lo || n > hi) p.push(`${field}: ${lo} to ${hi} ${unit} (now ${n})`);
  }

  const thought = piece.thought ?? '';
  if (thought.trim() === '') p.push('thought: one line is needed');
  if (/\n/u.test(thought)) p.push('thought: one line only');
  if ([...thought].length > THOUGHT_MAX(lang)) p.push(`thought: at most ${THOUGHT_MAX(lang)} characters`);

  const series = piece.series ?? '';
  if (typeof series !== 'string') p.push('series: plain text');
  else if (series !== '') {
    if (/\n/u.test(series)) p.push('series: one line only');
    if ([...series].length > SERIES_MAX) p.push(`series: at most ${SERIES_MAX} characters`);
  }

  for (const f of ['title', 'reflection', 'prayer', 'thought']) p.push(...plainTextProblems(f, piece[f] ?? ''));
  if (typeof series === 'string') p.push(...plainTextProblems('series', series));

  const a = piece.author ?? {};
  if (!a.id || !/^[a-z0-9]{4,32}$/u.test(a.id)) p.push('author.id: an opaque id');
  if (!(a.name ?? '').trim()) p.push('author.name: needed');
  for (const f of ['name', 'role', 'ministry', 'place']) {
    if ((a[f] ?? '').length > 80) p.push(`author.${f}: at most 80 characters`);
    p.push(...plainTextProblems(`author.${f}`, a[f] ?? ''));
  }
  return p;
}
