import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validate, parseRef, minutes, countChars } from '../web/js/format.js';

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
