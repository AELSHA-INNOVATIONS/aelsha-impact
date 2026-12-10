import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chapters, verses, counts, pickVerse, pickPassage, verseChoices, passageChoices, MORE_MAX,
} from '../web/js/versepick.js';

test('the lists offer only real chapters and verses (KJV numbering)', () => {
  assert.equal(chapters('PSA').length, 150);
  assert.deepEqual(chapters('XYZ'), []);
  assert.equal(verses('PSA', 119).at(-1), 176);
  assert.deepEqual(verses('JUD', 2), []);
  assert.deepEqual(counts('JHN', 3, 35), [1, 2]); // John 3 ends at 36
  assert.deepEqual(counts('PHP', 4, 6), [1, 2, 3]);
  assert.equal(MORE_MAX, 5);
});

test('a key verse or a more verse is 1 to 3 verses of one chapter', () => {
  assert.equal(pickVerse({ book: 'ROM', chapter: 8, from: 28 }), 'ROM 8:28');
  assert.equal(pickVerse({ book: 'ISA', chapter: '41', from: '10', count: '2' }), 'ISA 41:10-11');
  assert.equal(pickVerse({ book: '', chapter: 1, from: 1 }), '');
  assert.equal(pickVerse({ book: 'JHN', chapter: 3, from: 36, count: 2 }), null);
  assert.equal(pickVerse({ book: 'ROM', chapter: '', from: '' }), null);
});

test('a passage is a whole chapter, two chapters or a verse range', () => {
  assert.equal(pickPassage({ book: 'PSA', chapter: 23, from: 'whole' }), 'PSA 23');
  assert.equal(pickPassage({ book: 'GEN', chapter: 1, from: 'two' }), 'GEN 1-2');
  assert.equal(pickPassage({ book: 'JUD', chapter: 1, from: 'two' }), null);
  assert.equal(pickPassage({ book: 'PHP', chapter: 4, from: '4', to: '9' }), 'PHP 4:4-9');
  assert.equal(pickPassage({ book: 'PHP', chapter: 4, from: '4', to: '' }), 'PHP 4:4');
  assert.equal(pickPassage({ book: 'PHP', chapter: 4, from: '4', to: '30' }), null);
  assert.equal(pickPassage({ book: '' }), '');
});

test('stored references open the pickers where they were left', () => {
  assert.deepEqual(verseChoices('ISA 41:10-11'), { book: 'ISA', chapter: 41, from: 10, count: 2 });
  assert.deepEqual(verseChoices(''), { book: '', chapter: '', from: '', count: 1 });
  assert.deepEqual(passageChoices('GEN 1-2'), { book: 'GEN', chapter: 1, from: 'two', to: '' });
  assert.deepEqual(passageChoices('PSA 23'), { book: 'PSA', chapter: 23, from: 'whole', to: '' });
  assert.deepEqual(passageChoices('PHP 4:4-9'), { book: 'PHP', chapter: 4, from: 4, to: 9 });
  for (const r of ['ROM 8:28', 'ISA 41:10-11']) assert.equal(pickVerse(verseChoices(r)), r);
  for (const r of ['PSA 23', 'GEN 1-2', 'PHP 4:4-9']) assert.equal(pickPassage(passageChoices(r)), r);
});
