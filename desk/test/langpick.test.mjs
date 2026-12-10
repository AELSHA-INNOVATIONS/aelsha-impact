import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writerLangs, langChoices, langFilters, byLang } from '../web/js/langpick.js';
import { LANGS } from '../web/js/format.js';

test('the Desk uses the same 10 language codes, in the same order, as the app and aelsha.in', () => {
  assert.deepEqual(LANGS, ['en', 'ta', 'es', 'pt-BR', 'fr', 'ru', 'zh-Hans', 'de', 'te', 'ml']);
});

test("a writer's languages come from their stories, pieces and review roles, in app order", () => {
  const profile = { bios: { ml: 'കഥ', en: 'My story', ta: '  ' } };
  assert.deepEqual(writerLangs(profile, ['ta', 'en'], { editor: ['fr'], doctrine: [] }), ['en', 'ta', 'fr', 'ml']);
  assert.deepEqual(writerLangs(null), []);
});

test('the editor lists their languages first and starts on the piece language or their first', () => {
  assert.deepEqual(langChoices(['ta', 'en'], undefined), { mine: ['ta', 'en'], others: LANGS.filter((l) => !['ta', 'en'].includes(l)), selected: 'ta' });
  assert.equal(langChoices(['ta'], 'de').selected, 'de');
  assert.equal(langChoices([], undefined).selected, 'en');
  assert.equal(langChoices([], 'xx').selected, 'en');
});

test('piece lists filter by the languages present, All first', () => {
  const ps = [{ lang: 'ml' }, { lang: 'en' }, { lang: 'ml' }];
  assert.deepEqual(langFilters(ps), ['all', 'en', 'ml']);
  assert.equal(byLang(ps, 'ml').length, 2);
  assert.equal(byLang(ps, 'all').length, 3);
});
