import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validate, parseRef, minutes, countChars, chapterCount, verseCount, VERSE_COUNTS } from '../web/js/format.js';

const words = (n) => Array.from({ length: n }, () => 'peace').join(' ');
const good = (over = {}) => ({
  lang: 'en', cadence: 'weekly', date: '2027-01-04',
  title: 'Peace that stands guard', verse: 'PHP 4:6-7', passage: 'PHP 4:4-9',
  reflection: words(260), prayer: words(40), thought: 'Worry knocks; peace answers the door.',
  author: { id: 'a17x', name: 'Pr. Anitha Joseph', role: 'Pastor', ministry: 'Bethel Church', place: 'Madurai, India' },
  ...over,
});

test('a well-formed English piece passes', () => assert.deepEqual(validate(good()), []));

test('reflection length is enforced in words for English', () => {
  assert.match(validate(good({ reflection: words(150) })).join(), /reflection: 200 to 350 words \(now 150\)/);
  assert.match(validate(good({ reflection: words(351) })).join(), /reflection/);
});

test('Tamil is measured in characters, not words', () => {
  const ta = 'அமைதி'.repeat(400); // one "word", 2000 code points
  assert.deepEqual(validate(good({ lang: 'ta', reflection: ta, prayer: 'ஜெபம்'.repeat(60) })), []);
  assert.equal(countChars('அமைதி'), 5);
});

test('verse must be 1 to 3 verses of a real book', () => {
  assert.match(validate(good({ verse: 'PHP 4:1-9' })).join(), /1 to 3 verses/);
  assert.match(validate(good({ verse: 'XYZ 1:1' })).join(), /reference/);
  assert.match(validate(good({ verse: 'PHP 4' })).join(), /1 to 3 verses/);
  assert.equal(parseRef('1JN 4:8').book, '1JN');
  assert.equal(parseRef('GEN 1-2').chapterTo, 2);
});

test('only chapters and verses that exist (KJV numbering) are accepted', () => {
  assert.equal(Object.keys(VERSE_COUNTS).length, 66);
  assert.equal(Object.values(VERSE_COUNTS).flat().length, 1189);
  assert.equal(Object.values(VERSE_COUNTS).flat().reduce((a, b) => a + b, 0), 31102);
  assert.equal(chapterCount('PSA'), 150);
  assert.equal(verseCount('PSA', 119), 176);
  assert.equal(verseCount('3JN', 1), 14);
  assert.equal(parseRef('PSA 151'), null);
  assert.equal(parseRef('JHN 3:37'), null);
  assert.match(validate(good({ verse: 'JHN 3:36-38' })).join(), /verse/);
  assert.match(validate(good({ passage: 'JUD 1-2' })).join(), /passage/);
});

test('more verses: up to 5, each 1 to 3 verses, each once', () => { // app MN-34
  assert.deepEqual(validate(good({ more: ['ROM 8:28', 'ISA 41:10-11'] })), []);
  assert.deepEqual(validate(good({ more: [] })), []);
  assert.match(validate(good({ more: ['PSA 23:1', 'PSA 23:2', 'PSA 23:3', 'PSA 23:4', 'PSA 23:5', 'PSA 23:6'] })).join(), /at most 5/);
  assert.match(validate(good({ more: ['PSA 23:1-6'] })).join(), /more verse 1: 1 to 3 verses/);
  assert.match(validate(good({ more: ['ROM 8:28', 'ROM 8:28'] })).join(), /each verse once/);
  assert.match(validate(good({ more: 'ROM 8:28' })).join(), /a list of verses/);
  assert.match(validate(good({ more: [42] })).join(), /more verse 1/);
});

test('passage at most two chapters', () => {
  assert.match(validate(good({ passage: 'GEN 1-3' })).join(), /at most 2 chapters/);
});

test('links, emails, phone numbers, HTML and bidi overrides are refused', () => {
  const r = (t) => validate(good({ reflection: `${words(250)} ${t}` })).join();
  assert.match(r('see www.example.org'), /web links/);
  assert.match(r('mail me@x.org'), /email/);
  assert.match(r('call +91 98400 12345'), /phone/);
  assert.match(r('<b>bold</b>'), /HTML/);
  assert.match(r('‮evil'), /hidden control/);
});

test('thought is one short line', () => {
  assert.match(validate(good({ thought: 'a\nb' })).join(), /one line only/);
  assert.match(validate(good({ thought: 'x'.repeat(121) })).join(), /at most 120/);
});

test('dates must be real', () => {
  assert.match(validate(good({ date: '2027-02-30' })).join(), /date/);
});

test('reading time is about 3 minutes for a typical piece', () => {
  assert.equal(minutes(good({ reflection: words(300), prayer: words(60) })), 2);
  assert.ok(minutes(good({ reflection: words(350), prayer: words(90) })) >= 2);
});

test('weekly pieces start on Monday and monthly ones on the 1st', () => {
  assert.match(validate(good({ date: '2027-01-05' })).join(), /Monday/);
  assert.match(validate(good({ cadence: 'monthly', date: '2027-01-04' })).join(), /1st/);
  assert.deepEqual(validate(good({ cadence: 'monthly', date: '2027-02-01' })), []);
  assert.deepEqual(validate(good({ cadence: 'daily', date: '2027-01-05' })), []);
});

test('series is optional plain text of at most 60 characters', () => {
  assert.deepEqual(validate(good({ series: 'Psalms of trust' })), []);
  assert.deepEqual(validate(good({ series: '' })), []);
  assert.deepEqual(validate(good({ lang: 'ta', reflection: 'அமைதி'.repeat(400), prayer: 'ஜெபம்'.repeat(60), series: 'ந'.repeat(60) })), []);
  assert.match(validate(good({ series: 'x'.repeat(61) })).join(), /series: at most 60 characters/);
  assert.match(validate(good({ series: 'see www.example.org' })).join(), /series: no web links/);
  assert.match(validate(good({ series: '<i>Trust</i>' })).join(), /series: no HTML/);
  assert.match(validate(good({ series: 'mail me@x.org' })).join(), /series: no email/);
  assert.match(validate(good({ series: 'call +91 98400 12345' })).join(), /series: no phone/);
  assert.match(validate(good({ series: '\u202eevil' })).join(), /series: contains hidden/);
  assert.match(validate(good({ series: 'a\nb' })).join(), /series: one line only/);
  assert.match(validate(good({ series: 42 })).join(), /series: plain text/);
});

test('emphasis: *word* pairs inside a paragraph, asterisks dropped; same rule as the app (MN-36)', async () => {
  const { emphasisParts, emphasisHints } = await import('../web/js/format.js');
  assert.deepEqual(emphasisParts('soul." *Restoreth* means'), [{ text: 'soul." ', em: false }, { text: 'Restoreth', em: true }, { text: ' means', em: false }]);
  assert.deepEqual(emphasisParts('**All** of you'), [{ text: 'All', em: true }, { text: ' of you', em: false }]);
  assert.deepEqual(emphasisParts('5 * 3'), [{ text: '5 * 3', em: false }]);
  assert.deepEqual(emphasisHints({ reflection: '*Only begotten* and *whosoever*' }), []);
  assert.equal(emphasisHints({ reflection: 'Open *across\n\nparagraphs*' }).length, 1);
  assert.equal(emphasisHints({ reflection: '**bold**' }).length, 1);
  assert.equal(emphasisHints({ reflection: 'ok', prayer: 'Lord *hear*' }).length, 1);
});
