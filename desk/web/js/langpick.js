// Language choices in the Desk (design/manna/languages-panel.md): a writer sees their own
// languages first, every piece list can be narrowed to one language, and the order is
// always LANGS, the same 10 codes and order as the app and aelsha.in.
import { LANGS } from './format.js';

/** The writer's languages, in LANGS order: their stories, their pieces and their review roles. */
export function writerLangs(profile, pieceLangs = [], roles = {}) {
  const have = new Set([
    ...Object.keys(profile?.bios ?? {}).filter((l) => (profile.bios[l] ?? '').trim()),
    ...pieceLangs, ...(roles.editor ?? []), ...(roles.doctrine ?? []),
  ]);
  return LANGS.filter((l) => have.has(l));
}

/** The piece editor's list: the writer's languages, then the rest; which one starts chosen. */
export function langChoices(mine, current) {
  const others = LANGS.filter((l) => !mine.includes(l));
  const selected = LANGS.includes(current) ? current : mine[0] ?? 'en';
  return { mine, others, selected };
}

/** Filter choices for a list of pieces: "all", then each language present, in LANGS order. */
export function langFilters(pieces) {
  const present = new Set(pieces.map((p) => p.lang));
  return ['all', ...LANGS.filter((l) => present.has(l))];
}

export const byLang = (pieces, lang) => (lang === 'all' ? pieces : pieces.filter((p) => p.lang === lang));
