require('./_appsrc');
/* تست‌های فاز P7: قفل تراکنش وابسته به بدهی، چک یکتایی خروج از بایگانی، آیکون‌های SVG چشم، پوشش حریم خصوصی و SW v6 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');

function makeEnv() {
  const store = {};
  const ctx = {
    console, Math, Date, JSON, Array, Object, Number, String, Boolean, RegExp, Error, Set, Map, Promise,
    parseInt, parseFloat, isNaN, isFinite, encodeURIComponent, decodeURIComponent,
    setTimeout, clearTimeout, addEventListener: () => {}, removeEventListener: () => {},
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; },
      clear: () => { Object.keys(store).forEach(k => delete store[k]); }
    },
    navigator: {},
    document: {
      createElement: () => ({ click() {}, setAttribute() {}, style: {}, appendChild() {}, querySelector: () => null, querySelectorAll: () => [] }),
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => []
    },
    URL: { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} },
    Blob: function (p) { this.parts = p; },
    BroadcastChannel: undefined,
    btoa: s => Buffer.from(s, 'binary').toString('base64'),
    atob: s => Buffer.from(s, 'base64').toString('binary')
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  [
    'js/calculations.js', 'js/database.js', 'js/accounts.js', 'js/transactions.js',
    'js/installments.js', 'js/debts.js', 'js/capital.js', 'js/reports.js',
    'js/calendar.js', 'js/notifications.js', 'js/categories.js', 'js/search.js',
    'js/charts.js', 'js/dashboard.js', 'js/backup.js'
  ].forEach(f => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f }));
  return vm.runInContext('({ DB, Accounts, Tx, Debts, Calc })', ctx);
}

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log('✓', name); }
  catch (e) { fail++; console.error('✗', name, '→', e && e.message ? e.message : e); }
}

(async () => {
  await test('P7-1: تراکنش نقدی وابسته به بدهی (debtOf) نباید از صفحه تراکنش‌ها قابل ویرایش یا ابطال باشد', async () => {
    const { DB, Accounts, Tx, Debts, Calc } = makeEnv();
    const today = Calc.todayIso();
    await Accounts.add('بانک', 'bank', 1000);
    const acc = Accounts.all()[0].id;
    await Debts.add('pay', 'طرف', 400, today, '', { accountId: acc, date: today });
    const dTx = DB.get().transactions.find(t => t.debtOf);
    assert.strictEqual(Tx.editable(dTx), false);
    assert.strictEqual(Tx.canVoid(dTx), false);
    await assert.rejects(async () => Tx.voidTx(dTx.id, 'تلاش ابطال مستقیم'));
    await assert.rejects(async () => Tx.update(dTx.id, { type: 'deposit', title: 'تغییر', amount: 1, date: today, accountId: acc, toAccountId: '', category: '', ref: '' }));
  });

  await test('P7-2: خروج حساب از بایگانی با نام تکراری حساب فعال مسدود می‌شود', async () => {
    const { Accounts } = makeEnv();
    await Accounts.add('آرشیو', 'bank', 1000);
    const id1 = Accounts.all()[0].id;
    await Accounts.archive(id1, true);
    await Accounts.add('آرشیو', 'bank', 500);
    await assert.rejects(async () => Accounts.archive(id1, false));
  });

  await test('P7-3: js/ui.js دارای آیکون‌های SVG eye و eyeOff است', () => {
    const ui = fs.readFileSync(path.join(ROOT, 'js/ui.js'), 'utf8');
    assert.match(ui, /"eye":\s*"</);
    assert.match(ui, /"eyeOff":\s*"</);
  });

  await test('P7-4: حالت privacy-on مبالغ جداول و ارزش خالص Hero را هم تار می‌کند', () => {
    const css = fs.readFileSync(path.join(ROOT, 'css/style.css'), 'utf8');
    assert.match(css, /\.privacy-on \.hero b/);
    assert.match(css, /\.privacy-on table td/);
    assert.doesNotMatch(css, /\.privacy-on table th\{/);
  });

  await test('P7-5: کامنت و نسخه کش sw.js هر دو v65.2 هستند', () => {
    const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    assert.match(sw, /Service Worker نسخه‌دار v65/);
    assert.match(sw, /CACHE_PREFIX \+ 'v65.2.2'/);
  });

  console.log(`\nنتیجه P7: ${pass} موفق، ${fail} ناموفق`);
  process.exit(fail ? 1 : 0);
})();
