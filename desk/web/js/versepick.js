// Verse pickers for the piece editor: the writer chooses a book, a chapter and
// verses from lists, so every reference is a real place (KJV numbering) that
// the app and aelsha.in can open. Pure functions; app.js draws the selects.
import { BOOKS, chapterCount, verseCount, parseRef, verseProblem, MORE_MAX } from './format.js';

export { MORE_MAX };

/** The chapters of [book] as numbers, or none. */
export const chapters = (book) => Array.from({ length: chapterCount(book) }, (_, i) => i + 1);

/** The verses of [book] [chapter] as numbers, or none. */
export const verses = (book, chapter) => Array.from({ length: verseCount(book, Number(chapter)) }, (_, i) => i + 1);

/** How many verses a key verse may run to from [from]: 1 to 3, never past the chapter's end. */
export const counts = (book, chapter, from) => {
  const left = verseCount(book, Number(chapter)) - Number(from) + 1;
  return left > 0 ? Array.from({ length: Math.min(3, left) }, (_, i) => i + 1) : [];
};

/**
 * A key verse or a "More verses" entry from the picker's choices: "ROM 8:28" or "ISA 41:10-11".
 * '' while the book is not chosen yet; null when the choice is not a real place.
 */
export function pickVerse({ book, chapter, from, count = 1 }) {
  if (!book) return '';
  const c = Number(chapter); const v = Number(from); const n = Number(count);
  if (!BOOKS.includes(book) || !c || !v || !n) return null;
  const ref = n === 1 ? `${book} ${c}:${v}` : `${book} ${c}:${v}-${v + n - 1}`;
  return verseProblem(ref) ? null : ref;
}

/**
 * The passage from the picker's choices. [from] is 'whole' (the chapter), 'two' (this chapter and the next)
 * or a first verse, with [to] the last verse. '' with no book; null when not a real place.
 */
export function pickPassage({ book, chapter, from, to }) {
  if (!book) return '';
  const c = Number(chapter);
  if (!BOOKS.includes(book) || !c || c > chapterCount(book)) return null;
  if (from === 'whole') return `${book} ${c}`;
  if (from === 'two') return c + 1 <= chapterCount(book) ? `${book} ${c}-${c + 1}` : null;
  const v = Number(from); const w = Number(to || from);
  const ref = w > v ? `${book} ${c}:${v}-${w}` : `${book} ${c}:${v}`;
  return parseRef(ref) ? ref : null;
}

/** The picker's choices for a stored key verse (or a "More verses" entry); empty choices when there is none. */
export function verseChoices(ref) {
  const r = parseRef(ref);
  if (!r || r.verseFrom === null) return { book: '', chapter: '', from: '', count: 1 };
  return { book: r.book, chapter: r.chapter, from: r.verseFrom, count: r.verseTo - r.verseFrom + 1 };
}

/** The picker's choices for a stored passage. */
export function passageChoices(ref) {
  const r = parseRef(ref);
  if (!r) return { book: '', chapter: '', from: 'whole', to: '' };
  if (r.chapterTo > r.chapter) return { book: r.book, chapter: r.chapter, from: 'two', to: '' };
  if (r.verseFrom === null) return { book: r.book, chapter: r.chapter, from: 'whole', to: '' };
  return { book: r.book, chapter: r.chapter, from: r.verseFrom, to: r.verseTo };
}
