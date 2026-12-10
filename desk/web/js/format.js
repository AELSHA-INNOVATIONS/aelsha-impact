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

// Verses in each chapter, KJV numbering (the numbering Manna references use).
// Counts only, from eBible's public-domain eng-kjv; 1,189 chapters, 31,102 verses.
export const VERSE_COUNTS = {
  GEN:[31,25,24,26,32,22,24,22,29,32,32,20,18,24,21,16,27,33,38,18,34,24,20,67,34,35,46,22,35,43,55,32,20,31,29,43,36,30,23,23,57,38,34,34,28,34,31,22,33,26],
  EXO:[22,25,22,31,23,30,25,32,35,29,10,51,22,31,27,36,16,27,25,26,36,31,33,18,40,37,21,43,46,38,18,35,23,35,35,38,29,31,43,38],
  LEV:[17,16,17,35,19,30,38,36,24,20,47,8,59,57,33,34,16,30,37,27,24,33,44,23,55,46,34],
  NUM:[54,34,51,49,31,27,89,26,23,36,35,16,33,45,41,50,13,32,22,29,35,41,30,25,18,65,23,31,40,16,54,42,56,29,34,13],
  DEU:[46,37,29,49,33,25,26,20,29,22,32,32,18,29,23,22,20,22,21,20,23,30,25,22,19,19,26,68,29,20,30,52,29,12],
  JOS:[18,24,17,24,15,27,26,35,27,43,23,24,33,15,63,10,18,28,51,9,45,34,16,33],
  JDG:[36,23,31,24,31,40,25,35,57,18,40,15,25,20,20,31,13,31,30,48,25],
  RUT:[22,23,18,22],
  '1SA':[28,36,21,22,12,21,17,22,27,27,15,25,23,52,35,23,58,30,24,42,15,23,29,22,44,25,12,25,11,31,13],
  '2SA':[27,32,39,12,25,23,29,18,13,19,27,31,39,33,37,23,29,33,43,26,22,51,39,25],
  '1KI':[53,46,28,34,18,38,51,66,28,29,43,33,34,31,34,34,24,46,21,43,29,53],
  '2KI':[18,25,27,44,27,33,20,29,37,36,21,21,25,29,38,20,41,37,37,21,26,20,37,20,30],
  '1CH':[54,55,24,43,26,81,40,40,44,14,47,40,14,17,29,43,27,17,19,8,30,19,32,31,31,32,34,21,30],
  '2CH':[17,18,17,22,14,42,22,18,31,19,23,16,22,15,19,14,19,34,11,37,20,12,21,27,28,23,9,27,36,27,21,33,25,33,27,23],
  EZR:[11,70,13,24,17,22,28,36,15,44],
  NEH:[11,20,32,23,19,19,73,18,38,39,36,47,31],
  EST:[22,23,15,17,14,14,10,17,32,3],
  JOB:[22,13,26,21,27,30,21,22,35,22,20,25,28,22,35,22,16,21,29,29,34,30,17,25,6,14,23,28,25,31,40,22,33,37,16,33,24,41,30,24,34,17],
  PSA:[6,12,8,8,12,10,17,9,20,18,7,8,6,7,5,11,15,50,14,9,13,31,6,10,22,12,14,9,11,12,24,11,22,22,28,12,40,22,13,17,13,11,5,26,17,11,9,14,20,23,19,9,6,7,23,13,11,11,17,12,8,12,11,10,13,20,7,35,36,5,24,20,28,23,10,12,20,72,13,19,16,8,18,12,13,17,7,18,52,17,16,15,5,23,11,13,12,9,9,5,8,28,22,35,45,48,43,13,31,7,10,10,9,8,18,19,2,29,176,7,8,9,4,8,5,6,5,6,8,8,3,18,3,3,21,26,9,8,24,13,10,7,12,15,21,10,20,14,9,6],
  PRO:[33,22,35,27,23,35,27,36,18,32,31,28,25,35,33,33,28,24,29,30,31,29,35,34,28,28,27,28,27,33,31],
  ECC:[18,26,22,16,20,12,29,17,18,20,10,14],
  SNG:[17,17,11,16,16,13,13,14],
  ISA:[31,22,26,6,30,13,25,22,21,34,16,6,22,32,9,14,14,7,25,6,17,25,18,23,12,21,13,29,24,33,9,20,24,17,10,22,38,22,8,31,29,25,28,28,25,13,15,22,26,11,23,15,12,17,13,12,21,14,21,22,11,12,19,12,25,24],
  JER:[19,37,25,31,31,30,34,22,26,25,23,17,27,22,21,21,27,23,15,18,14,30,40,10,38,24,22,17,32,24,40,44,26,22,19,32,21,28,18,16,18,22,13,30,5,28,7,47,39,46,64,34],
  LAM:[22,22,66,22,22],
  EZK:[28,10,27,17,17,14,27,18,11,22,25,28,23,23,8,63,24,32,14,49,32,31,49,27,17,21,36,26,21,26,18,32,33,31,15,38,28,23,29,49,26,20,27,31,25,24,23,35],
  DAN:[21,49,30,37,31,28,28,27,27,21,45,13],
  HOS:[11,23,5,19,15,11,16,14,17,15,12,14,16,9],
  JOL:[20,32,21],
  AMO:[15,16,15,13,27,14,17,14,15],
  OBA:[21],
  JON:[17,10,10,11],
  MIC:[16,13,12,13,15,16,20],
  NAM:[15,13,19],
  HAB:[17,20,19],
  ZEP:[18,15,20],
  HAG:[15,23],
  ZEC:[21,13,10,14,11,15,14,23,17,12,17,14,9,21],
  MAL:[14,17,18,6],
  MAT:[25,23,17,25,48,34,29,34,38,42,30,50,58,36,39,28,27,35,30,34,46,46,39,51,46,75,66,20],
  MRK:[45,28,35,41,43,56,37,38,50,52,33,44,37,72,47,20],
  LUK:[80,52,38,44,39,49,50,56,62,42,54,59,35,35,32,31,37,43,48,47,38,71,56,53],
  JHN:[51,25,36,54,47,71,53,59,41,42,57,50,38,31,27,33,26,40,42,31,25],
  ACT:[26,47,26,37,42,15,60,40,43,48,30,25,52,28,41,40,34,28,41,38,40,30,35,27,27,32,44,31],
  ROM:[32,29,31,25,21,23,25,39,33,21,36,21,14,23,33,27],
  '1CO':[31,16,23,21,13,20,40,13,27,33,34,31,13,40,58,24],
  '2CO':[24,17,18,18,21,18,16,24,15,18,33,21,14],
  GAL:[24,21,29,31,26,18],
  EPH:[23,22,21,32,33,24],
  PHP:[30,30,21,23],
  COL:[29,23,25,18],
  '1TH':[10,20,13,18,28],
  '2TH':[12,17,18],
  '1TI':[20,15,16,16,25,21],
  '2TI':[18,26,17,22],
  TIT:[16,15,15],
  PHM:[25],
  HEB:[14,18,19,16,14,20,28,13,28,39,40,29,25],
  JAS:[27,26,18,17,20],
  '1PE':[25,25,22,19,14],
  '2PE':[21,22,18],
  '1JN':[10,29,24,21,21],
  '2JN':[13],
  '3JN':[14],
  JUD:[25],
  REV:[20,29,22,11,14,17,17,13,21,11,19,17,18,20,8,21,18,24,21,15,27,21],
};

/** Chapters in [book]; 0 for an unknown code. */
export const chapterCount = (book) => VERSE_COUNTS[book]?.length ?? 0;

/** Verses in [book] [chapter] (KJV numbering); 0 when there is no such chapter. */
export const verseCount = (book, chapter) => VERSE_COUNTS[book]?.[chapter - 1] ?? 0;

/** At most this many "More verses" on one piece (the app's MannaFormat.MORE_MAX). */
export const MORE_MAX = 5;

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
  // Only chapters and verses that exist (KJV numbering), so every reference opens a real place.
  if (chapterTo > chapterCount(m[1]) || (verseFrom !== null && verseTo > verseCount(m[1], chapter))) return null;
  return { book: m[1], chapter, chapterTo, verseFrom, verseTo };
}

/** Why a key verse is not 1 to 3 consecutive verses of one chapter ("PHP 4:6-7"), or null. */
export function verseProblem(ref) {
  const v = parseRef(ref);
  if (!v) return 'a reference like "PHP 4:6-7"';
  if (v.verseFrom === null || v.chapterTo !== v.chapter || v.verseTo - v.verseFrom > 2) return '1 to 3 verses in one chapter';
  return null;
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

  const vp = verseProblem(piece.verse);
  if (vp) p.push(`verse: ${vp}`);
  if (piece.more !== undefined && piece.more !== null) {
    if (!Array.isArray(piece.more)) p.push('more: a list of verses');
    else {
      if (piece.more.length > MORE_MAX) p.push(`more: at most ${MORE_MAX} verses`);
      piece.more.forEach((r, i) => {
        const mp = typeof r === 'string' ? verseProblem(r) : 'a reference like "ROM 8:28"';
        if (mp) p.push(`more verse ${i + 1}: ${mp}`);
      });
      if (new Set(piece.more).size !== piece.more.length) p.push('more: each verse once');
    }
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
  // The snapshot is {id, name, role?, ministry?} (ADR 0051); `place` is no longer
  // written. 80 stays the limit here so snapshots of legacy profiles still pass.
  for (const f of ['name', 'role', 'ministry']) {
    if ((a[f] ?? '').length > 80) p.push(`author.${f}: at most 80 characters`);
    p.push(...plainTextProblems(`author.${f}`, a[f] ?? ''));
  }
  return p;
}

// ---- Author profiles (ADR 0051) -------------------------------------------
// One rule set for the Desk's About me page, the reviewer card and the
// publisher. The app mirrors these rules in Kotlin (MannaFormat).

/** The author line of a piece kept anonymously after its writer left. Same text as the
 *  app string manna_author_anonymous. Drafts: every language but en needs native review. */
export const ANON_NAME = {
  en: 'A Manna writer',
  ta: 'ஒரு மன்னா எழுத்தாளர்',
  es: 'Un escritor de Maná',
  'pt-BR': 'Um escritor do Maná',
  fr: 'Un auteur de Manne',
  ru: 'Автор Манны',
  'zh-Hans': '一位吗哪作者',
  de: 'Ein Manna-Autor',
  te: 'ఒక మన్నా రచయిత',
  ml: 'മന്നാ എഴുത്തുകാരിൽ ഒരാൾ', // gender-neutral: "one of the Manna writers"
};

/** The consent text version a writer must have agreed to before sending a draft for review.
 *  firestore.rules holds the same value (currentPolicy()); change both together. */
export const PROFILE_POLICY = '2026-12-08';

export const AUTHOR_ID = /^[a-z0-9]{4,32}$/u;
export const RESERVED_AUTHOR_IDS = ['anon', 'aelsha'];
export const TITLES = ['pastor', 'rev', 'bro', 'sis', 'evangelist', 'elder', 'fr'];
export const PROFILE_FIELDS = ['name', 'title', 'role', 'ministry', 'country', 'verse', 'bios', 'colour'];
export const ENTRY_FIELDS = ['id', 'name', 'title', 'role', 'ministry', 'country', 'verse', 'bio', 'colour', 'writesIn'];
export const NAME_MAX = 60;
export const LINE_MAX = 60; // role and ministry
export const COLOURS = 8; // palette indexes 0..7
export const BIO_MAX = { en: 500, ta: 750, es: 500, 'pt-BR': 500, fr: 500, ru: 500, 'zh-Hans': 200, de: 500, te: 750, ml: 750 };

// Officially assigned ISO 3166-1 alpha-2 codes.
export const COUNTRIES = ('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ '
  + 'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR '
  + 'GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP '
  + 'KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT '
  + 'MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW '
  + 'SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ '
  + 'UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW').split(' ');

// The script a bio must mostly use; other languages use Latin letters only.
const OWN_SCRIPT = {
  ta: [/\p{Script=Tamil}/u, 'Tamil'],
  te: [/\p{Script=Telugu}/u, 'Telugu'],
  ml: [/\p{Script=Malayalam}/u, 'Malayalam'],
  ru: [/\p{Script=Cyrillic}/u, 'Cyrillic'],
  'zh-Hans': [/\p{Script=Han}/u, 'Chinese'],
};

// Plain-text rules (ADR 0051). Exported so the Desk can explain them; the app mirrors them.
export const PLAIN = {
  link: /https?:\/\/|www\./iu,
  // word.tld; case-sensitive so "B.Th." or "Chennai.Then" are not mistaken for links
  domain: /(?<![\p{L}\p{N}])[A-Za-z0-9-]+\.[a-z]{2,24}(?![\p{L}\p{N}])/u,
  at: /[@＠]/u,
  digits: /\p{Nd}(?:[ .-]?\p{Nd}){5,}/u, // 6 or more digits; one space, - or . may separate them
  angle: /[<>＜＞]/u,
  bidi: /[‎‏‪-‮⁦-⁩]/u,
  control: /\p{Cc}/u,
  controlButNewline: /(?!\n)\p{Cc}/u,
};

const cps = (s) => [...s].length;

/**
 * Plain-text problems in one profile field: no web address, no @, no run of 6
 * or more digits, no < or >, no control or direction character (a bio may
 * hold \n). Returns "field: problem" strings.
 */
export function plainProblems(field, text, { multiline = false } = {}) {
  const out = [];
  if (typeof text !== 'string') return out;
  if (PLAIN.bidi.test(text) || (multiline ? PLAIN.controlButNewline : PLAIN.control).test(text)) {
    out.push(`${field}: contains hidden control or direction characters`);
  }
  if (PLAIN.link.test(text) || PLAIN.domain.test(text)) out.push(`${field}: no web addresses`);
  if (PLAIN.at.test(text)) out.push(`${field}: no @ (no emails or handles)`);
  if (PLAIN.digits.test(text)) out.push(`${field}: no phone or long numbers (6 or more digits)`);
  if (PLAIN.angle.test(text)) out.push(`${field}: no < or >`);
  return out;
}

/** A bio for one language: 1-3 paragraphs joined by a single \n, the length limit, the script and plain text. */
export function bioProblems(text, lang, field = 'bio') {
  const p = [];
  if (typeof text !== 'string') return [`${field}: plain text`];
  const t = text.trim();
  if (t === '') return [`${field}: empty; leave the language out instead`];
  const max = BIO_MAX[lang];
  if (max === undefined) return [`${field}: ${lang} is not an app language`];
  if (cps(t) > max) p.push(`${field}: at most ${max} characters (now ${cps(t)})`);
  const paras = t.split('\n');
  if (paras.some((x) => x.trim() === '')) p.push(`${field}: paragraphs are separated by a single line break, with no empty lines`);
  else if (paras.length > 3) p.push(`${field}: 1 to 3 paragraphs`);
  const letters = t.match(/\p{L}/gu) ?? [];
  const own = OWN_SCRIPT[lang];
  const latin = /\p{Script=Latin}/u;
  if (!own) {
    if (letters.some((c) => !latin.test(c))) p.push(`${field}: please use only Latin letters in this language`);
  } else {
    const [re, name] = own;
    if (letters.some((c) => !latin.test(c) && !re.test(c))) p.push(`${field}: letters must be Latin or ${name}`);
    else if (letters.filter((c) => re.test(c)).length * 2 < letters.length) p.push(`${field}: please write mostly in ${name}; a few Latin words are fine`);
  }
  p.push(...plainProblems(field, t, { multiline: true }));
  return p;
}

const blank = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

function lineProblems(field, v, { max, required = false }) {
  if (blank(v)) return required ? [`${field}: needed`] : [];
  if (typeof v !== 'string') return [`${field}: plain text or empty`];
  const p = [];
  const t = v.trim();
  if (/[\n\r]/u.test(t)) p.push(`${field}: one line only`);
  if (cps(t) > max) p.push(`${field}: at most ${max} characters (now ${cps(t)})`);
  p.push(...plainProblems(field, t));
  return p;
}

function fieldProblems(d, bioField) {
  const p = [];
  p.push(...lineProblems('name', d.name, { max: NAME_MAX, required: true }));
  if (!blank(d.title) && !TITLES.includes(d.title)) p.push(`title: one of ${TITLES.join(', ')}, or none`);
  p.push(...lineProblems('role', d.role, { max: LINE_MAX }));
  p.push(...lineProblems('ministry', d.ministry, { max: LINE_MAX }));
  if (!blank(d.country) && !COUNTRIES.includes(d.country)) p.push('country: a two-letter country code such as IN, or none');
  if (!blank(d.verse)) {
    const vp = typeof d.verse === 'string' ? verseProblem(d.verse) : 'a reference like "JHN 3:30"';
    if (vp) p.push(`verse: ${vp}`);
  }
  if (!Number.isInteger(d.colour) || d.colour < 0 || d.colour >= COLOURS) p.push(`colour: a whole number from 0 to ${COLOURS - 1}`);
  p.push(...bioField());
  return p;
}

/**
 * A profile `draft` or `live` ({name, title, role, ministry, country, verse,
 * bios: {<lang>: text}, colour}). Optional fields are a string or null (empty
 * means none). Returns "field: problem" strings; [] means it may be sent for
 * review (the reviewer still decides). Lengths are code points after trim.
 */
export function validateProfile(d) {
  if (d === null || typeof d !== 'object' || Array.isArray(d)) return ['profile: missing'];
  const p = [];
  for (const k of Object.keys(d)) if (!PROFILE_FIELDS.includes(k)) p.push(`${k}: not a profile field`);
  p.push(...fieldProblems(d, () => {
    const bios = d.bios ?? {};
    if (typeof bios !== 'object' || Array.isArray(bios)) return ['bios: one text per language'];
    const out = [];
    for (const [lang, text] of Object.entries(bios)) {
      if (!LANGS.includes(lang)) { out.push(`bios: ${lang} is not one of the ten app languages`); continue; }
      out.push(...bioProblems(text, lang, `bios.${lang}`));
    }
    return out;
  }));
  return p;
}

/** ADR 0051 names it profileProblems. */
export const profileProblems = validateProfile;

/**
 * One entry of manna/<lang>/authors.json as the publisher writes it: keys in
 * ENTRY_FIELDS order, empty optional fields left out, bio in `lang`, writesIn
 * unique v1 codes in LANGS order including `lang`.
 */
export function validateAuthorEntry(e, lang) {
  if (e === null || typeof e !== 'object' || Array.isArray(e)) return ['entry: not an object'];
  const p = [];
  const keys = Object.keys(e);
  for (const k of keys) if (!ENTRY_FIELDS.includes(k)) p.push(`${k}: not an author field`);
  const known = keys.filter((k) => ENTRY_FIELDS.includes(k));
  if (known.some((k, i) => i > 0 && ENTRY_FIELDS.indexOf(k) < ENTRY_FIELDS.indexOf(known[i - 1]))) p.push('entry: keys out of order');
  if (typeof e.id !== 'string' || !AUTHOR_ID.test(e.id) || RESERVED_AUTHOR_IDS.includes(e.id)) p.push('id: an opaque author id (not anon or aelsha)');
  for (const k of ['title', 'role', 'ministry', 'country', 'verse', 'bio']) {
    if (k in e && blank(e[k])) p.push(`${k}: left out when empty, never null or ""`);
  }
  p.push(...fieldProblems(e, () => (blank(e.bio) ? [] : bioProblems(e.bio, lang, 'bio'))));
  const w = e.writesIn;
  if (!Array.isArray(w) || !w.includes(lang) || w.some((c) => !LANGS.includes(c))
    || w.some((c, i) => i > 0 && LANGS.indexOf(c) <= LANGS.indexOf(w[i - 1]))) {
    p.push(`writesIn: unique app languages in app order, including ${lang}`);
  }
  return p;
}

// ---- Emphasis (MN-36) -------------------------------------------------------------------------
// The only markup a piece may carry: a word or phrase between single asterisks, *Restoreth*,
// inside one paragraph of the reflection. The app shows it in italic (semibold in Tamil, Telugu,
// Malayalam and Chinese) and aelsha.in in italic; the asterisks never show. A lone asterisk is
// shown as written, and **double** is read as the same emphasis. Same pattern as the app's
// MannaText.kt and the site's renderer.
export const EMPHASIS = /\*\*?([^*\s](?:[^*]*[^*\s])?)\*\*?/g;

/** A paragraph as [{ text, em }] runs, asterisks removed from emphasised runs. */
export function emphasisParts(para) {
  const out = [];
  let at = 0;
  for (const m of para.matchAll(EMPHASIS)) {
    if (m.index > at) out.push({ text: para.slice(at, m.index), em: false });
    out.push({ text: m[1], em: true });
    at = m.index + m[0].length;
  }
  if (at < para.length) out.push({ text: para.slice(at), em: false });
  return out;
}

/** Friendly notes for the editor (never a reason to refuse a piece). */
export function emphasisHints(piece) {
  const hints = [];
  const left = (t) => (t ?? '').split(/\n\s*\n/).some((para) => para.replace(EMPHASIS, '').includes('*'));
  if (left(piece.reflection)) hints.push('Reflection: an asterisk without its pair shows as written. To emphasise a word, put one asterisk on each side, like *Restoreth*, in the same paragraph.');
  if (/\*\*/.test(piece.reflection ?? '')) hints.push('Reflection: use one asterisk on each side (*word*); there is no bold.');
  for (const k of ['title', 'prayer', 'thought']) if ((piece[k] ?? '').includes('*')) hints.push(`${k[0].toUpperCase()}${k.slice(1)}: emphasis works only in the reflection; asterisks here show as written.`);
  return hints;
}
