// Author profile rules (ADR 0051): format.js validateProfile, validateAuthorEntry
// and the shared plain-text checks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateProfile, profileProblems, validateAuthorEntry, plainProblems, bioProblems,
  ANON_NAME, TITLES, COUNTRIES, BIO_MAX, LANGS, AUTHOR_ID, RESERVED_AUTHOR_IDS, validate,
} from '../web/js/format.js';

const draft = (over = {}) => ({
  name: 'Anitha Joseph', title: 'sis', role: 'Pastor', ministry: 'Bethel Church', country: 'IN',
  verse: 'JHN 3:30', bios: { en: 'I came to faith at nineteen.\nNow I teach a small group on Sundays.', ta: 'நான் பத்தொன்பது வயதில் விசுவாசத்திற்கு வந்தேன்.' },
  colour: 3, ...over,
});
const has = (list, re) => assert.ok(list.some((x) => re.test(x)), `${re} not in ${JSON.stringify(list)}`);

test('a full profile and a minimal one (name and colour only) pass', () => {
  assert.deepEqual(validateProfile(draft()), []);
  assert.deepEqual(validateProfile({ name: 'Anitha', title: null, role: null, ministry: null, country: null, verse: null, bios: {}, colour: 0 }), []);
  assert.deepEqual(validateProfile({ name: 'Anitha', colour: 7 }), []);
  assert.equal(profileProblems, validateProfile);
});

test('name 1 to 60, role and ministry up to 60 code points after trim, one line', () => {
  has(validateProfile(draft({ name: '   ' })), /^name: needed/);
  has(validateProfile(draft({ name: undefined })), /^name: needed/);
  assert.deepEqual(validateProfile(draft({ name: `  ${'அ'.repeat(60)}  ` })), []);
  has(validateProfile(draft({ name: 'x'.repeat(61) })), /^name: at most 60/);
  has(validateProfile(draft({ role: 'x'.repeat(61) })), /^role: at most 60/);
  has(validateProfile(draft({ ministry: 'x'.repeat(61) })), /^ministry: at most 60/);
  assert.deepEqual(validateProfile(draft({ ministry: '😀'.repeat(60) })), []); // code points, not UTF-16 units
  has(validateProfile(draft({ role: 'Pastor\nTeacher' })), /^role: one line only/);
  has(validateProfile(draft({ role: 42 })), /^role: plain text or empty/);
});

test('titles are a fixed list: no Dr., Apostle, Prophet or Bishop', () => {
  assert.deepEqual(TITLES, ['pastor', 'rev', 'bro', 'sis', 'evangelist', 'elder', 'fr']);
  for (const t of TITLES) assert.deepEqual(validateProfile(draft({ title: t })), []);
  for (const t of ['dr', 'apostle', 'prophet', 'bishop', 'Pastor', '']) {
    if (t === '') assert.deepEqual(validateProfile(draft({ title: t })), []);
    else has(validateProfile(draft({ title: t })), /^title: /);
  }
});

test('country is an assigned ISO 3166-1 alpha-2 code in upper case', () => {
  assert.equal(COUNTRIES.length, 249);
  for (const c of ['IN', 'LK', 'US', 'BR', 'CN']) assert.deepEqual(validateProfile(draft({ country: c })), []);
  for (const c of ['in', 'IND', 'XX', 'UK', 'Madurai']) has(validateProfile(draft({ country: c })), /^country: /);
});

test('colour is an integer 0 to 7 and is required', () => {
  for (const c of [0, 7]) assert.deepEqual(validateProfile(draft({ colour: c })), []);
  for (const c of [-1, 8, 2.5, '3', null, undefined]) has(validateProfile(draft({ colour: c })), /^colour: /);
});

test('verse is 1 to 3 consecutive verses of one chapter', () => {
  for (const v of ['JHN 3:30', 'PHP 4:6-7', 'PSA 23:1-3']) assert.deepEqual(validateProfile(draft({ verse: v })), []);
  has(validateProfile(draft({ verse: 'PSA 23' })), /^verse: 1 to 3 verses/);
  has(validateProfile(draft({ verse: 'PSA 23:1-4' })), /^verse: 1 to 3 verses/);
  has(validateProfile(draft({ verse: 'GEN 1-2' })), /^verse: 1 to 3 verses/);
  has(validateProfile(draft({ verse: 'John 3:30' })), /^verse: a reference/);
});

test('bios: v1 language keys, limits by script, 1 to 3 paragraphs', () => {
  assert.deepEqual(BIO_MAX, { en: 500, ta: 750, es: 500, 'pt-BR': 500, fr: 500, ru: 500, 'zh-Hans': 200, de: 500, te: 750, ml: 750 });
  has(validateProfile(draft({ bios: { xx: 'Hello there' } })), /^bios: xx is not/);
  has(validateProfile(draft({ bios: ['en'] })), /^bios: /);
  assert.deepEqual(bioProblems('a'.repeat(500), 'en'), []);
  has(bioProblems('a'.repeat(501), 'en'), /at most 500/);
  assert.deepEqual(bioProblems('த'.repeat(750), 'ta'), []);
  has(bioProblems('த'.repeat(751), 'ta'), /at most 750/);
  has(bioProblems('主'.repeat(201), 'zh-Hans'), /at most 200/);
  assert.deepEqual(bioProblems('One.\nTwo.\nThree.', 'en'), []);
  has(bioProblems('One.\nTwo.\nThree.\nFour.', 'en'), /1 to 3 paragraphs/);
  has(bioProblems('One.\n\nTwo.', 'en'), /single line break/);
  has(bioProblems('One.\n \nTwo.', 'en'), /single line break/);
  has(bioProblems('   ', 'en'), /empty/);
  has(validateProfile(draft({ bios: { en: '' } })), /^bios\.en: /);
  has(bioProblems('One.\r\nTwo.', 'en'), /hidden control/);
});

test('bio letters are Latin or the language\'s own script, and mostly that script for ta, te, ml, ru and zh-Hans', () => {
  assert.deepEqual(bioProblems('Je suis pasteur à Lyon. Ça va.', 'fr'), []);
  has(bioProblems('I am a pastor in Чита.', 'en'), /Latin letters/);
  assert.deepEqual(bioProblems('நான் Chennai இல் போதகர்.', 'ta'), []);
  has(bioProblems('I serve in Chennai with my family, நன்றி.', 'ta'), /mostly in Tamil/);
  has(bioProblems('நான் Москва', 'ta'), /Latin or Tamil/);
  assert.deepEqual(bioProblems('Я служу в Москве.', 'ru'), []);
  has(bioProblems('I serve in Moscow, спасибо.', 'ru'), /mostly in Cyrillic/);
  assert.deepEqual(bioProblems('我在上海教会服事。', 'zh-Hans'), []);
  has(bioProblems('私は東京で', 'zh-Hans'), /Latin or Chinese/);
  assert.deepEqual(bioProblems('నేను హైదరాబాద్‌లో సేవ చేస్తున్నాను.', 'te'), []);
  assert.deepEqual(bioProblems('ഞാൻ കൊച്ചിയിൽ ശുശ്രൂഷ ചെയ്യുന്നു.', 'ml'), []);
});

test('plain text: no links, no @, no long numbers, no < or >, no control or bidi characters', () => {
  const bad = {
    'see https://x.y': /web address/, 'www.example': /web address/, 'bethel.org': /web address/, 'mychurch.in now': /web address/,
    'me@x': /@/, 'me＠x': /@/, '98400 12345': /long numbers/, '984001': /long numbers/, '98-40-01': /long numbers/, '12 34 56': /long numbers/,
    '1.2.3.4.5.6': /long numbers/, '९८४००१': /long numbers/, '<b>': /< or >/, 'a > b': /< or >/,
    'a\u0007b': /hidden control/, 'a\tb': /hidden control/, 'a‮b': /hidden control/, 'a‏b': /hidden control/, 'a⁦b': /hidden control/,
  };
  for (const [text, re] of Object.entries(bad)) has(plainProblems('role', text), re);
  for (const ok of ['Pastor since 1998', 'B.Th., M.Div.', 'Ps 23', 'born 1975, saved 1994', '12345', '98--4001', '1, 2, 3', 'e.g. this', 'Chennai.Then']) {
    assert.deepEqual(plainProblems('role', ok), [], ok);
  }
  has(plainProblems('name', 'a\nb'), /hidden control|one line/);
  assert.deepEqual(plainProblems('bio', 'a\nb', { multiline: true }), []);
  has(validateProfile(draft({ ministry: 'Bethel www.bethel.org' })), /^ministry: no web address/);
  has(validateProfile(draft({ bios: { en: 'Call me on 98400 12345.' } })), /^bios\.en: no phone or long numbers/);
});

test('unknown draft keys are refused', () => {
  has(validateProfile({ ...draft(), place: 'Madurai' }), /^place: not a profile field/);
  has(validateProfile(null), /profile: /);
});

const entry = (over = {}) => ({
  id: 'k3j9x2ab', name: 'Anitha Joseph', title: 'sis', role: 'Pastor', ministry: 'Bethel Church', country: 'IN',
  verse: 'JHN 3:30', bio: 'நான் பத்தொன்பது வயதில் விசுவாசத்திற்கு வந்தேன்.', colour: 3, writesIn: ['en', 'ta'], ...over,
});

test('an authors.json entry: keys in order, no empty optional fields, writesIn includes lang in LANGS order', () => {
  assert.deepEqual(validateAuthorEntry(entry(), 'ta'), []);
  assert.deepEqual(validateAuthorEntry({ id: 'abcd', name: 'A', colour: 0, writesIn: ['en'] }, 'en'), []);
  has(validateAuthorEntry(entry({ id: 'anon' }), 'ta'), /^id: /);
  has(validateAuthorEntry(entry({ id: 'aelsha' }), 'ta'), /^id: /);
  has(validateAuthorEntry(entry({ id: 'AB12' }), 'ta'), /^id: /);
  has(validateAuthorEntry(entry({ role: '' }), 'ta'), /^role: left out when empty/);
  has(validateAuthorEntry(entry({ role: null }), 'ta'), /^role: left out when empty/);
  has(validateAuthorEntry(entry({ writesIn: ['en'] }), 'ta'), /^writesIn: /);
  has(validateAuthorEntry(entry({ writesIn: ['ta', 'en'] }), 'ta'), /^writesIn: /);
  has(validateAuthorEntry(entry({ writesIn: ['en', 'ta', 'ta'] }), 'ta'), /^writesIn: /);
  has(validateAuthorEntry(entry({ bio: 'I came to faith at nineteen.' }), 'ta'), /^bio: .*mostly in Tamil/);
  has(validateAuthorEntry({ name: 'A', id: 'abcd', colour: 0, writesIn: ['en'] }, 'en'), /order/);
  has(validateAuthorEntry(entry({ photo: 'x' }), 'ta'), /^photo: /);
  has(validateAuthorEntry(entry({ colour: 8 }), 'ta'), /^colour: /);
});

test('ANON_NAME has the app string manna_author_anonymous for every v1 language', () => {
  assert.deepEqual(Object.keys(ANON_NAME), LANGS);
  assert.equal(ANON_NAME.en, 'A Manna writer');
  assert.equal(ANON_NAME.ta, 'ஒரு மன்னா எழுத்தாளர்');
  for (const lang of LANGS) assert.deepEqual(plainProblems('name', ANON_NAME[lang]), [], lang);
  // an anonymous snapshot is a valid piece author
  const words = (n) => Array.from({ length: n }, () => 'peace').join(' ');
  const piece = {
    lang: 'en', cadence: 'daily', date: '2027-01-05', title: 'Peace that stands guard', verse: 'PHP 4:6-7',
    reflection: words(250), prayer: words(40), thought: 'Worry knocks.', author: { id: 'anon', name: ANON_NAME.en },
  };
  assert.deepEqual(validate(piece), []);
});

test('author ids: opaque, 4 to 32 lowercase letters or digits; anon and aelsha reserved', () => {
  assert.ok(AUTHOR_ID.test('k3j9') && AUTHOR_ID.test('a'.repeat(32)));
  assert.ok(!AUTHOR_ID.test('abc') && !AUTHOR_ID.test('a'.repeat(33)) && !AUTHOR_ID.test('Abcd'));
  assert.deepEqual(RESERVED_AUTHOR_IDS, ['anon', 'aelsha']);
});
