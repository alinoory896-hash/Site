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
  return { api: vm.runInContext('({ DB, Calc, Accounts, Savings, Charts, Capital })', sandbox), store };
}

let pass = 0;
let fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('✓', name); }
  catch (e) { fail++; console.error('✗', name, '—', e.message); }
}

const { api: { DB, Accounts, Savings, Charts, Capital, Calc }, store } = makeSandbox();

test('Charts.capitalSeries موجودی افتتاحیه را فقط از ماه افتتاح حساب اضافه می‌کند', () => {
  const oldDate = Calc.addDays(Calc.todayIso(), -90);
  const oldMonth = Calc.monthKey(oldDate);
  const today = Calc.todayIso();
  const todayMonth = Calc.monthKey(today);
  DB.commit(s => {
    s.accounts.push({ id: 'acc-old', name: 'قدیمی', type: 'bank', opening: 100000, openedAt: oldDate, archived: false });
    s.accounts.push({ id: 'acc-new', name: 'جدید', type: 'bank', opening: 500000, openedAt: today, archived: false });
    s.transactions.push({ id: 'tx-old', type: 'income', title: 'درآمد قدیمی', amount: 50000, date: oldDate, accountId: 'acc-old' });
  });
  const pts = Charts.capitalSeries(12);
  const oldPt = pts.find(p => p.label === oldMonth);
  const newPt = pts.find(p => p.label === todayMonth);
  assert.ok(oldPt && oldPt.value === 150000, `مقدار ماه قدیمی باید 150000 باشد ولی ${oldPt && oldPt.value} است`);
  assert.ok(newPt && newPt.value === 650000, `مقدار ماه جدید باید 650000 باشد ولی ${newPt && newPt.value} است`);
});

test('Capital.addAsset و setValue تاریخچه ارزش‌گذاری می‌سازند و summary(asOf) از آن استفاده می‌کند', () => {
  const d1 = Calc.addDays(Calc.todayIso(), -60);
  const d2 = Calc.addDays(Calc.todayIso(), -30);
  const today = Calc.todayIso();
  Capital.addAsset('طلا تست', 'gold', 1000000, 1000000, d1, '');
  const a = DB.get().assets.find(x => x.title === 'طلا تست');
  Capital.setValue(a.id, 1400000, d2);
  Capital.setValue(a.id, 1800000, today);
  assert.strictEqual(Capital.summary(Calc.addDays(d1, -1)).assets, 0);
  assert.strictEqual(Capital.summary(d1).assets, 1000000);
  assert.strictEqual(Capital.summary(d2).assets, 1400000);
  assert.strictEqual(Capital.summary(today).assets, 1800000);
  assert.strictEqual(Capital.summary(d2).partialHistorical, false);
});

test('Capital.summary(asOf) موجودی اهداف پس‌انداز را از تراکنش‌های goalOf محاسبه می‌کند', () => {
  const d1 = Calc.addDays(Calc.todayIso(), -40);
  const d2 = Calc.addDays(Calc.todayIso(), -10);
  Savings.addGoal('هدف تاریخی', 1000000, 0, '');
  const g = DB.get().goals.find(x => x.title === 'هدف تاریخی');
  Savings.topup(g.id, 50000, 'acc-old', d1);
  Savings.topup(g.id, 40000, 'acc-old', d2);
  assert.strictEqual(Capital.summary(Calc.addDays(d1, -1)).goals, 0);
  assert.strictEqual(Capital.summary(d1).goals, 50000);
  assert.strictEqual(Capital.summary(d2).goals, 90000);
});

test('Savings.archiveGoal تراکنش‌ها و قابلیت voidTx را حفظ می‌کند', () => {
  const g = DB.get().goals.find(x => x.title === 'هدف تاریخی');
  const tx = DB.get().transactions.find(t => t.goalOf === g.id && t.amount === 40000);
  Savings.archiveGoal(g.id);
  assert.strictEqual(DB.get().goals.find(x => x.id === g.id).archived, true);
  assert.throws(() => Savings.topup(g.id, 1000, 'acc-old', Calc.todayIso()), /آرشیو/);
  assert.throws(() => Savings.withdraw(g.id, 1000, 'acc-old', Calc.todayIso()), /آرشیو/);
  // ابطال تراکنش همچنان ممکن است چون هدف آرشیو شده و goalOf سالم مانده
  Savings.voidTx(tx.id);
  assert.ok(DB.get().transactions.find(t => t.id === tx.id).voidedAt);
  Savings.unarchiveGoal(g.id);
  assert.strictEqual(DB.get().goals.find(x => x.id === g.id).archived, false);
});

test('قفل مشورتی localStorage در نبود Web Locks تداخل هم‌زمان را رد می‌کند', () => {
  store.set('capital-manager-v1:lease', 'other-tab:' + Date.now());
  assert.throws(() => DB.commitWithLock(() => {}), /تب دیگری/);
  store.delete('capital-manager-v1:lease');
  DB.commitWithLock(() => {});
  assert.strictEqual(store.has('capital-manager-v1:lease'), false);
});

test('.github/workflows/ci.yml شامل job اجرای Playwright E2E است', () => {
  const ci = read('.github/workflows/ci.yml');
  assert.ok(ci.includes('e2e:') && ci.includes('npm run test:e2e'));
});

console.log(`\nنتیجه p14-v65-audit: ${pass} موفق، ${fail} ناموفق`);
if (fail > 0) process.exit(1);
