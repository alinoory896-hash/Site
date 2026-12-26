/* تست‌های رگرسیون ممیزی نسخه v65 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto').webcrypto;

const ROOT = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

function makeSandbox() {
  const store = new Map();
  const sandbox = {
    console, Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp, Error, Map, Set, Promise, BigInt, Uint8Array, TextEncoder, TextDecoder, crypto,
    btoa: s => Buffer.from(s, 'binary').toString('base64'),
    atob: s => Buffer.from(s, 'base64').toString('binary'),
    setTimeout, clearTimeout, setInterval, clearInterval,
    localStorage: {
      getItem: k => store.has(k) ? store.get(k) : null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k),
      get length() { return store.size; },
      key: i => [...store.keys()][i] || null
    },
    navigator: {},
    document: { createElement: () => ({ click() {}, setAttribute() {}, style: {} }) },
    URL: { createObjectURL: () => 'blob:test', revokeObjectURL: () => {} },
    Blob: class Blob {}
  };
  vm.createContext(sandbox);
  [
    'js/calculations.js', 'js/database.js', 'js/accounts.js',
    'js/transactions.js', 'js/installments.js', 'js/debts.js',
    'js/capital.js', 'js/savings.js', 'js/charts.js',
    'js/categories.js', 'js/backup.js', 'js/reports.js', 'js/dashboard.js'
  ].forEach(f => vm.runInContext(read(f), sandbox, { filename: f }));
  return vm.runInContext('({ DB, Calc, Accounts, Savings, Charts, Capital })', sandbox);
}

let pass = 0;
let fail = 0;

function test(name, fn) {
  try {
    fn();
    pass++;
    console.log('✓', name);
  } catch (e) {
    fail++;
    console.error('✗', name, '—', e.message);
  }
}

const { DB, Accounts, Savings, Charts, Capital, Calc } = makeSandbox();

test('موجودی اولیه منفی برای حساب غیر اعتباری در Accounts.add رد می‌شود', () => {
  assert.throws(() => Accounts.add('بانک تست منفی', 'bank', -50000), /اعتباری/);
  assert.throws(() => Accounts.add('نقدی تست منفی', 'cash', -1), /اعتباری/);
  Accounts.add('کارت اعتباری تست', 'credit', -100000);
  const acc = DB.get().accounts.find(a => a.name === 'کارت اعتباری تست');
  assert.ok(acc && acc.opening === -100000);
});

test('DB.validate موجودی اولیه منفی برای حساب غیر اعتباری را رد می‌کند', () => {
  const s = JSON.parse(JSON.stringify(DB.get()));
  s.accounts.push({ id: 'neg-bank-1', name: 'بانک خراب', type: 'bank', opening: -10, archived: false });
  const errs = DB.validate(s, { strict: true });
  assert.ok(errs.some(e => e.includes('منفی') && e.includes('اعتباری')), 'خطای موجودی منفی باید گزارش شود');
});

test('حذف هدف پس‌انداز پس از تسویه، ارجاع goalOf را به‌صورت امن جدا می‌کند', () => {
  Accounts.add('بانک هدف', 'bank', 500000);
  const acc = DB.get().accounts.find(a => a.name === 'بانک هدف');
  Savings.addGoal('سفر', 1000000, 0, '');
  const g = DB.get().goals.find(x => x.title === 'سفر');
  const today = Calc.todayIso();
  Savings.topup(g.id, 200000, acc.id, today);
  const topupTx = DB.get().transactions.find(t => t.goalOf === g.id);
  Savings.withdraw(g.id, 200000, acc.id, today);
  assert.strictEqual(DB.get().goals.find(x => x.id === g.id).saved, 0);
  Savings.removeGoal(g.id);
  const detached = DB.get().transactions.find(t => t.id === topupTx.id);
  assert.strictEqual(detached.goalOf, undefined);
  assert.strictEqual(detached.deletedGoalId, g.id);
  assert.strictEqual(detached.deletedGoalTitle, 'سفر');
  assert.throws(() => Savings.voidTx(topupTx.id), /حذف شده/);
});

test('DB.commit ارجاع شکسته goalOf را رد می‌کند', () => {
  assert.throws(() => {
    DB.commit(s => {
      const acc = s.accounts[0];
      s.transactions.push({
        id: 'orphan-goal-tx',
        type: 'withdraw',
        title: 'تراکنش هدف ناموجود',
        amount: 1000,
        date: Calc.todayIso(),
        accountId: acc.id,
        goalOf: 'missing-goal-id'
      });
    });
  }, /هدف پس‌انداز/);
});

test('Charts.capitalSeries تراکنش‌های آینده را وارد سری تاریخی نمی‌کند', () => {
  const futureDate = Calc.addDays(Calc.todayIso(), 60);
  const futureMonth = Calc.monthKey(futureDate);
  const before = Charts.capitalSeries(12);
  DB.commit(s => {
    const acc = s.accounts.find(a => a.name === 'بانک هدف');
    s.transactions.push({
      id: 'future-tx-1',
      type: 'income',
      title: 'درآمد آینده',
      amount: 9999999,
      date: futureDate,
      accountId: acc.id
    });
  });
  const after = Charts.capitalSeries(12);
  assert.ok(!after.some(p => p.label === futureMonth), 'ماه آینده نباید در capitalSeries ظاهر شود');
  assert.deepStrictEqual(after, before);
});

test('Capital.summary(asOf) حساب‌های بازشده بعد از asOf را در نقدینگی لحاظ نمی‌کند', () => {
  const past = Calc.addDays(Calc.todayIso(), -30);
  const sum = Capital.summary(past);
  assert.strictEqual(sum.partialHistorical, false);
  assert.strictEqual(sum.cash, 0);
  const todaySum = Capital.summary(Calc.todayIso());
  assert.strictEqual(todaySum.partialHistorical, false);
});

test('sw.js در به‌روزرسانی کش از event.waitUntil و نسخه v65.2.3 استفاده می‌کند', () => {
  const sw = read('sw.js');
  assert.ok(sw.includes("CACHE_PREFIX + 'v65.2.3'"), 'نسخه کش باید v65 باشد');
  assert.ok(sw.includes('event.waitUntil(p)'), 'cache.put باید داخل event.waitUntil باشد');
});

test('Vault.enable و Vault.disable و DB.locked شامل مکانیزم rollback هستند', () => {
  const dbSrc = read('js/database.js');
  assert.ok(dbSrc.includes('const written = [];'), 'enable/disable باید کلیدهای نوشته‌شده را برای rollback نگه دارند');
  assert.ok(dbSrc.includes('restoreInPlace(snap);') && dbSrc.includes('await Vault.flush();'), 'locked() در خطای Vault.flush باید state حافظه را برگرداند');
});

console.log(`\nنتیجه p13-v65-audit: ${pass} موفق، ${fail} ناموفق`);
if (fail > 0) process.exit(1);
