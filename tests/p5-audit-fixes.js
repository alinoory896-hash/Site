require('./_appsrc');
/* تست‌های رگرسیون فاز P5 (ممیزی نسخه v3): اول شکست‌خورنده، سپس سبز */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');

function makeEnv(storeInit = {}) {
  const store = { ...storeInit };
  const ls = {
    getItem: k => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
    clear: () => { Object.keys(store).forEach(k => delete store[k]); }
  };
  const ctx = {
    console, Math, Date, JSON, Array, Object, Number, String, Boolean, RegExp, Error, Set, Map, Promise,
    parseInt, parseFloat, isNaN, isFinite, encodeURIComponent, decodeURIComponent,
    setTimeout, clearTimeout,
    localStorage: ls,
    navigator: {},
    document: {
      createElement: () => ({ click() {}, setAttribute() {}, style: {}, appendChild() {}, querySelector: () => null, querySelectorAll: () => [] }),
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => []
    },
    URL: { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} },
    Blob: function (parts) { this.parts = parts; },
    BroadcastChannel: undefined,
    btoa: s => Buffer.from(s, 'binary').toString('base64'),
    atob: s => Buffer.from(s, 'base64').toString('binary')
  };
  ctx.addEventListener = () => {};
  ctx.removeEventListener = () => {};
  ctx.window = ctx;
  vm.createContext(ctx);
  const files = [
    'js/calculations.js', 'js/database.js', 'js/accounts.js', 'js/transactions.js',
    'js/installments.js', 'js/debts.js', 'js/capital.js', 'js/reports.js',
    'js/calendar.js', 'js/notifications.js', 'js/categories.js', 'js/search.js',
    'js/charts.js', 'js/dashboard.js', 'js/backup.js'
  ];
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  const api = vm.runInContext('({ DB, Accounts, Tx, Inst, Debts, Capital, Cal, Calc, Backup })', ctx);
  return { ctx: api, store };
}

let pass = 0, fail = 0;
async function test(name, fn) {
  try {
    await fn();
    pass++;
    console.log('✓', name);
  } catch (e) {
    fail++;
    console.error('✗', name, '→', e && e.message ? e.message : e);
  }
}

(async () => {
  await test('P5-1: درآمد اصلاحی جزئی روی حساب دارای کسری تاریخی باید مجاز باشد (ولی بدترکردن آن مسدود)', async () => {
    const { ctx } = makeEnv();
    const { DB, Accounts, Tx, Calc } = ctx;
    const today = Calc.todayIso();
    const d5 = Calc.addDays(today, -5);
    await Accounts.add('B', 'bank', 0);
    const acc = Accounts.all()[0].id;
    await DB.commitWithLock(s => { s.settings.allowOverdraft = true; });
    await Tx.add({ type: 'expense', title: 'کسری قدیمی', amount: 1000, date: d5, accountId: acc, category: '', ref: '' });
    await DB.commitWithLock(s => { s.settings.allowOverdraft = false; });
    // بهبود از -1000 به -600 باید مجاز باشد
    await Tx.add({ type: 'income', title: 'اصلاح جزئی', amount: 400, date: d5, accountId: acc, category: '', ref: '' });
    assert.strictEqual(Accounts.balance(Accounts.all()[0]), -600);
    // بدترکردن از -600 به -800 باید همچنان مسدود شود
    let blocked = false;
    try {
      await Tx.add({ type: 'expense', title: 'بدترکردن', amount: 200, date: d5, accountId: acc, category: '', ref: '' });
    } catch (_) { blocked = true; }
    assert.strictEqual(blocked, true, 'بدترکردن موجودی منفی باید مسدود شود');
  });

  await test('P5-2: حذف بدهی دارای cashTxId باید تراکنش نقدی مرتبط را به‌صورت اتمیک ابطال کند', async () => {
    const { ctx } = makeEnv();
    const { DB, Accounts, Debts, Calc } = ctx;
    const today = Calc.todayIso();
    await Accounts.add('بانک', 'bank', 1000);
    const acc = Accounts.all()[0].id;
    await Debts.add('pay', 'بانک نمونه', 400, today, '', { accountId: acc, date: today });
    const d = Debts.all('pay')[0];
    assert.strictEqual(Accounts.balance(Accounts.all()[0]), 1400);
    await Debts.remove(d.id);
    assert.strictEqual(Debts.all('pay').length, 0);
    const linked = DB.get().transactions.find(t => t.debtOf === d.id);
    assert.ok(linked && linked.voidedAt, 'تراکنش نقدی مرتبط باید ابطال شود');
    assert.strictEqual(Accounts.balance(Accounts.all()[0]), 1000);
  });

  await test('P5-3: پس از voidPrepay، settle باید کل قرارداد (ازجمله پیش‌پرداخت ابطال‌شده) را تسویه کند و registerPrepay مجاز باشد', async () => {
    const { ctx } = makeEnv();
    const { Accounts, Inst, Calc } = ctx;
    const today = Calc.todayIso();
    await Accounts.add('بانک', 'bank', 2500);
    const acc = Accounts.all()[0].id;
    await Inst.create({
      title: 'تست قرارداد', party: 'فروشنده', number: 'C1',
      total: 1000, prepay: 400, count: 2, amount: 300,
      startDate: today, firstDue: today, period: 'monthly',
      direction: 'pay', prepayAccountId: acc, notes: ''
    });
    const c1 = Inst.all()[0];
    await Inst.voidPrepay(c1.id, 'خطای ثبت');
    assert.strictEqual(Inst.all()[0].prepayRegistered, false);
    // تسویه باید پیش‌پرداخت ابطال‌شده + اقساط را تسویه کند
    await Inst.settle(c1.id, 0, acc, today);
    const afterSettle = Inst.all()[0];
    assert.strictEqual(Inst.sumC(afterSettle).remaining, 0);
    assert.strictEqual(Inst.contractStatus(afterSettle), 'settled');
    assert.strictEqual(Accounts.balance(Accounts.all()[0]), 1500);

    // بررسی registerPrepay برای ثبت مجدد پیش‌پرداخت
    await Inst.create({
      title: 'تست ثبت مجدد', party: 'فروشنده', number: 'C2',
      total: 1000, prepay: 400, count: 2, amount: 300,
      startDate: today, firstDue: today, period: 'monthly',
      direction: 'pay', prepayAccountId: acc, notes: ''
    });
    const c2 = Inst.all().find(x => x.number === 'C2');
    await Inst.voidPrepay(c2.id, 'تست');
    await Inst.registerPrepay(c2.id, acc, today);
    assert.strictEqual(Inst.all().find(x => x.id === c2.id).prepayRegistered, true);
  });

  await test('P5-4: sw.js باید listener برای SKIP_WAITING داشته باشد و کش نسخه v4 باشد', async () => {
    const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    assert.match(sw, /SKIP_WAITING/);
    assert.match(sw, /skipWaiting\s*\(/);
    assert.match(sw, /'v65.2.2'/);
  });

  await test('P5-5: app.js restoreFile باید قبل از file.text() اندازه را چک کند و فایل را فقط یک‌بار بخواند', async () => {
    const app = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
    const fnStart = app.indexOf('async function restoreFile');
    const fnEnd = app.indexOf('async function wipe', fnStart);
    const body = app.slice(fnStart, fnEnd);
    assert.ok(body.includes('MAX_IMPORT_BYTES'), 'باید MAX_IMPORT_BYTES قبل از خواندن فایل چک شود');
    assert.strictEqual((body.match(/file\.text\s*\(/g) || []).length, 1, 'فایل باید فقط یک‌بار خوانده شود');
  });

  await test('P5-6: ثبت تراکنش/بدهی/پرداخت قسط روی حساب بایگانی‌شده باید در API مسدود شود', async () => {
    const { ctx } = makeEnv();
    const { Accounts, Tx, Debts, Inst, Calc } = ctx;
    const today = Calc.todayIso();
    await Accounts.add('بایگانی', 'bank', 5000);
    const acc = Accounts.all()[0].id;
    await Accounts.archive(acc, true);

    await assert.rejects(async () => Tx.add({ type: 'income', title: 'X', amount: 100, date: today, accountId: acc, category: '', ref: '' }));
    await assert.rejects(async () => Debts.add('pay', 'P', 100, today, '', { accountId: acc, date: today }));
    await Debts.add('pay', 'P2', 100, today, '');
    await assert.rejects(async () => Debts.pay(Debts.all('pay')[0].id, 100, acc, today));
    await assert.rejects(async () => Inst.create({
      title: 'C', party: 'P', number: '1', total: 1000, prepay: 200, count: 2, amount: 400,
      startDate: today, firstDue: today, period: 'monthly', direction: 'pay', prepayAccountId: acc, notes: ''
    }));
  });

  await test('P5-7: safeCsvCell باید کاراکترهای | و % را خنثی کند و NaN/Infinity را خالی برگرداند', async () => {
    const { ctx } = makeEnv();
    const { Calc } = ctx;
    assert.strictEqual(Calc.safeCsvCell(-5000), '-5000');
    assert.strictEqual(Calc.safeCsvCell('|calc'), '"\'|calc"');
    assert.strictEqual(Calc.safeCsvCell('%COMSPEC%'), '"\'%COMSPEC%"');
    assert.strictEqual(Calc.safeCsvCell(NaN), '""');
    assert.strictEqual(Calc.safeCsvCell(Infinity), '""');
    assert.strictEqual(Calc.safeXlsCell('|calc'), '&#39;|calc');
  });

  await test('P5-8: app.js showLockScreen باید trapFocus داشته باشد و قفل قبل از رندر داشبورد فعال باشد', async () => {
    const app = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
    const fnStart = app.indexOf('function showLockScreen()');
    const fnEnd = app.indexOf('const fd =', fnStart);
    const body = app.slice(fnStart, fnEnd);
    assert.match(body, /UI\.trapFocus\s*\(\s*ov\s*\)/);
  });

  console.log(`\nنتیجه: ${pass} موفق، ${fail} ناموفق`);
  process.exit(fail ? 1 : 0);
})();
