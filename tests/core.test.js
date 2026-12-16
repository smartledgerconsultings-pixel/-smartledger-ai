const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../js/parser.js');
const L = require('../js/ledger.js');

const ctx = { date: '2026-12-07', sender: 'Ibiba' };
const one = (text) => P.parseMessage(text, ctx)[0];

test('amount shorthand: k, m, commas and naira sign', () => {
  assert.equal(P.resolveAmount('sold pap 12.5k').amount, 12500);
  assert.equal(P.resolveAmount('sold pap ₦12,500').amount, 12500);
  assert.equal(P.resolveAmount('sold rice 1.2m').amount, 1200000);
  assert.equal(P.resolveAmount('sold pap 12500 naira').amount, 12500);
});

test('quantity times price when "each" is said', () => {
  const r = P.resolveAmount('Sold 3 bags of garri 45k each');
  assert.equal(r.amount, 135000);
  assert.equal(r.ambiguousQty, false);
});

test('quantity without "each" is flagged as ambiguous', () => {
  const e = one('Sold 2 tin milk 15k');
  assert.equal(e.type, 'sale');
  assert.equal(e.soft.length, 1);
});

test('classifies English and Pidgin messages', () => {
  assert.equal(one('I don sell pap 12,500 cash').type, 'sale');
  assert.equal(one('Sold garri 20k to Mama Joy, she will pay later').type, 'credit_sale');
  assert.equal(one('Emeka collect 2 bags rice 80k, e no pay').type, 'credit_sale');
  assert.equal(one('Mama Joy don pay 50k').type, 'receipt');
  assert.equal(one('Emeka paid 30k cash').type, 'receipt');
  assert.equal(one('Paid transport 3k').type, 'expense');
  assert.equal(one('Paid transport 3k').category, 'Transport');
  assert.equal(one('Paid rent 50k').category, 'Rent');
  assert.equal(one('Bought groundnut oil 36k').type, 'purchase');
  assert.equal(one('Bought data 5k').category, 'Data and airtime');
  assert.equal(one('Took 20k for house').type, 'drawings');
});

test('picks up customer names and payment method', () => {
  assert.equal(one('Sold garri 20k to Mama Joy, she will pay later').party, 'Mama Joy');
  assert.equal(one('Emeka paid 30k cash').party, 'Emeka');
  assert.equal(one('Sold soya mix 18,000 transfer').method, 'Bank');
  assert.equal(one('Sold pap 14,000 cash').method, 'Cash');
});

test('chatter is skipped; WhatsApp system lines are skipped', () => {
  const r = P.parseChat('07/12/2026, 9:00 am - Messages and calls are end-to-end encrypted.\n07/12/2026, 9:10 am - Ibiba: Good evening ma\n07/12/2026, 9:11 am - Ibiba: Sold pap 5k', { defaultDate: '2026-12-01' });
  assert.equal(r.entries.length, 1);
  assert.equal(r.entries[0].date, '2026-12-07');
});

test('two items in one message become two entries', () => {
  const r = P.parseMessage('Sold pap 10k, sold soya mix 5k', ctx);
  assert.equal(r.length, 2);
});

test('sample chat produces a balanced set of books', () => {
  const text = fs.readFileSync(path.join(__dirname, '..', 'sample', 'sample-chat.txt'), 'utf8');
  const { entries } = P.parseChat(text, { defaultDate: '2026-12-07' });
  L.evaluate(entries, 50000);
  const books = L.buildBooks(entries, 50000);
  assert.ok(books.trial.balanced, 'trial balance must balance');
  assert.ok(books.balance.balanced, 'balance sheet must balance');
  assert.ok(entries.some((e) => e.status === 'needs_owner'), 'unclear entries are held for the owner');
  assert.ok(entries.some((e) => e.flags.some((f) => /duplicate/i.test(f.text))), 'duplicate caught');
  assert.ok(entries.some((e) => e.flags.some((f) => /large/i.test(f.text))), 'outlier caught');
  assert.ok(entries.some((e) => e.flags.some((f) => /more than the/.test(f.text))), 'over-payment caught');
});

test('owner confirmation moves a held entry into the books', () => {
  const e = one('Sold 2 tin milk 15k');
  L.evaluate([e], 0);
  assert.equal(L.isPosted(e), false);
  e.amount = 30000; e.confirmed = true;
  L.evaluate([e], 0);
  assert.equal(L.isPosted(e), true);
  assert.equal(L.buildBooks([e], 0).income.sales, 30000);
});

test('debtors list shows what is still owed', () => {
  const a = one('Sold garri 100k to Mama Joy, she will pay later');
  const b = one('Mama Joy paid 40k');
  L.evaluate([a, b], 0);
  const books = L.buildBooks([a, b], 0);
  assert.equal(books.debtors[0].owed, 60000);
});
