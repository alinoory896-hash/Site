/* تست‌های ویژگی‌های نسخه v21: بودجه ماهانه، تراکنش دوره‌ای، اهداف پس‌انداز، یادآوری بدهی و بهبودهای فیلتر/نمودار */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

let pass = 0, fail = 0;
function test(name, fn) {
  try {
    fn();
    console.log('✓', name);
    pass++;
  } catch (e) {
    console.error('✗', name, '—', e.message);
    fail++;
  }
}

function makeSandbox() {
  const store = {};
  const ctx = {
    console,
    Date,
    Math,
    JSON,
    Object,
    Array,
    Number,
    String,
    Set,
    Map,
    RegExp,
    Error,
    isNaN,
    parseInt,
    parseFloat,
    encodeURIComponent,
    decodeURIComponent,
    setTimeout: () => 0,
    clearTimeout: () => {},
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; }
    },
    window: { addEventListener: () => {} },
    navigator: {}
  };
  vm.createContext(ctx);
  vm.runInContext(read('js/calculations.js'), ctx, { filename: 'js/calculations.js' });
  vm.runInContext(read('js/database.js'), ctx, { filename: 'js/database.js' });
  return ctx;
}

const ctx = makeSandbox();
const DB = vm.runInContext('DB', ctx);
const Calc = vm.runInContext('Calc', ctx);
const appSrc = read('js/app.js');
const dbSrc = read('js/database.js');
const cssSrc = read('css/style.css');
const swSrc = read('sw.js');

test('P8-1: DB.empty شامل budgets، recurring و goals است', () => {
  const e = DB.empty();
  assert.strictEqual(JSON.stringify(e.budgets), '{}');
  assert.strictEqual(JSON.stringify(e.recurring), '[]');
  assert.strictEqual(JSON.stringify(e.goals), '[]');
});

test('P8-2: migrate برای بکاپ‌های قدیمی v1/v2/v3 مقادیر پیش‌فرض سازگار اضافه می‌کند', () => {
  const legacyV2 = { version: 2, accounts: [{ id: 'a1', name: 'بانک', type: 'bank', opening: 0 }], transactions: [], contracts: [], assets: [], debts: [], planned: [], audit: [] };
  const m = DB.migrate(2, legacyV2);
  assert.strictEqual(m.version, 3);
  assert.strictEqual(JSON.stringify(m.budgets), '{}');
  assert.strictEqual(JSON.stringify(m.recurring), '[]');
  assert.strictEqual(JSON.stringify(m.goals), '[]');
  assert.strictEqual(DB.validate(m, { strict: true }).length, 0);
});

test('P8-3: DB.validate ساختار budgets، recurring و goals معتبر و نامعتبر را تشخیص می‌دهد', () => {
  const base = DB.empty();
  base.accounts.push({ id: 'a1', name: 'بانک', type: 'bank', opening: 0, archived: false });
  base.budgets = { 'خوراک': 5000000 };
  base.recurring = [{ id: 'r1', kind: 'expense', title: 'اجاره', amount: 10000000, period: 'monthly', accountId: 'a1', category: 'مسکن', nextDate: '2026-04-01' }];
  base.goals = [{ id: 'g1', title: 'سفر', target: 50000000, saved: 10000000, createdAt: '2026-01-01T00:00:00.000Z' }];
  assert.strictEqual(DB.validate(base, { strict: true }).length, 0);

  const badBudget = JSON.parse(JSON.stringify(base));
  badBudget.budgets = { 'خوراک': -100 };
  assert.ok(DB.validate(badBudget, { strict: true }).length > 0);

  const badRec = JSON.parse(JSON.stringify(base));
  badRec.recurring[0].period = 'yearly';
  assert.ok(DB.validate(badRec, { strict: true }).length > 0);

  const badGoal = JSON.parse(JSON.stringify(base));
  badGoal.goals[0].saved = -1;
  assert.ok(DB.validate(badGoal, { strict: true }).length > 0);
});

test('P8-4: nextRecurringDate برای weekly و monthly (شامل پایان سال و ۳۰/۳۱ روزه) درست کار می‌کند', () => {
  const match = appSrc.match(/function nextRecurringDate[\s\S]*?\n\}/);
  assert.ok(match, 'nextRecurringDate باید در js/app.js موجود باشد');
  const nextFn = vm.runInContext('(' + match[0] + ')', ctx);

  // هفتگی
  assert.strictEqual(nextFn('2026-04-01', 'weekly'), '2026-04-08');
  // ماهانه عادی (۳۱ فروردین ← ۳۱ اردیبهشت)
  const f31 = Calc.jToIso('1405/01/31');
  const o31 = Calc.jToIso('1405/02/31');
  assert.strictEqual(nextFn(f31, 'monthly'), o31);
  // ماهانه clamp (۳۰ بهمن ← ۲۹ اسفند در سال غیرکبیسه 1405)
  const b30 = Calc.jToIso('1405/11/30');
  const e29 = Calc.jToIso('1405/12/29');
  assert.strictEqual(nextFn(b30, 'monthly'), e29);
  // عبور از سال (اسفند ← فروردین)
  const e15 = Calc.jToIso('1405/12/15');
  const f15 = Calc.jToIso('1406/01/15');
  assert.strictEqual(nextFn(e15, 'monthly'), f15);
});

test('P8-5: کنترل‌های بودجه، دوره‌ای، هدف پس‌انداز و کپی یادآوری در app.js پیاده‌سازی شده‌اند', () => {
  assert.match(appSrc, /function budgetsDashboardCard\(/);
  assert.match(appSrc, /function budgetSettingsCard\(/);
  assert.match(appSrc, /function recurringCard\(/);
  assert.match(appSrc, /function goalsCard\(/);
  assert.match(appSrc, /function debtReminderText\(/);
  assert.match(appSrc, /data-action="copy-debt"/);
  assert.match(appSrc, /data-action="record-recurring"/);
  assert.match(appSrc, /data-action="topup-goal"/);
  assert.match(appSrc, /data-submit="set-budget"/);
  assert.match(appSrc, /data-submit="add-recurring"/);
  assert.match(appSrc, /data-submit="add-goal"/);
});

test('P8-6: فیلتر حساب، مرتب‌سازی، انتخابگر شمسی from/to و tooltip میله‌ای موجود است', () => {
  assert.match(appSrc, /name="accountId"/);
  assert.match(appSrc, /name="sort"/);
  assert.match(appSrc, /amount_desc/);
  assert.match(appSrc, /amount_asc/);
  assert.match(appSrc, /name="from" data-kind="date" data-optional="1"/);
  assert.match(appSrc, /name="to" data-kind="date" data-optional="1"/);
  assert.match(appSrc, /<title>درآمد \$\{esc\(x\.k\)\}: \$\{Calc\.fmt\(x\.i\)\}<\/title>/);
  assert.match(appSrc, /<title>هزینه \$\{esc\(x\.k\)\}: \$\{Calc\.fmt\(x\.e\)\}<\/title>/);
});

test('P8-7: نسخه sw.js برابر v21 است و CSS جدید اضافه شده', () => {
  assert.match(swSrc, /Service Worker نسخه‌دار v21/);
  assert.match(swSrc, /CACHE_PREFIX \+ 'v21'/);
  assert.match(cssSrc, /\.budget-progress/);
  assert.match(cssSrc, /\.goal-item/);
  assert.match(cssSrc, /\.rec-item/);
});

test('P8-8: عدم وجود inline style و eval در تغییرات جدید', () => {
  assert.ok(!/\sstyle\s*=\s*["']/i.test(appSrc), 'inline style در app.js یافت شد');
  assert.ok(!/\beval\s*\(/.test(appSrc), 'eval در app.js یافت شد');
  assert.ok(!/\beval\s*\(/.test(dbSrc), 'eval در database.js یافت شد');
});

test('P8-9: .sr-only در CSS تعریف شده و limit دارای data-kind="money" و pct بدون سرریز ضرب است', () => {
  assert.match(cssSrc, /\.sr-only\{position:absolute/);
  assert.match(appSrc, /name="limit" data-kind="money"/);
  assert.ok(!appSrc.includes('(used * 100) / limit'), 'ضرب used * 100 نباید باقی بماند');
  assert.ok(!appSrc.includes('(g.saved * 100) / g.target'), 'ضرب g.saved * 100 نباید باقی بماند');
});

test('P8-10: quarantineInvalidRecords و validate(strict) رکوردهای ناسازگار budgets/recurring/goals را جدا می‌کنند', () => {
  const dirty = DB.empty();
  dirty.accounts.push({ id: 'a1', name: 'بانک', type: 'bank', opening: 0, archived: false });
  dirty.recurring.push({ id: 'rbad', kind: 'expense', title: 'اجاره', amount: 1000, period: 'monthly', accountId: 'missing', nextDate: '2026-04-01' });
  dirty.goals.push({ id: 'gbad', title: 'بد', target: -5, saved: 0 });
  dirty.budgets = { okCat: 5000, badCat: -1 };
  const q = DB.quarantineInvalidRecords(dirty);
  assert.strictEqual(q.recurring.length, 0);
  assert.strictEqual(q.goals.length, 0);
  assert.strictEqual(JSON.stringify(q.budgets), '{"okCat":5000}');
  assert.ok(q.quarantine.length >= 3);
  const badStrict = DB.empty();
  badStrict.accounts.push({ id: 'a1', name: 'بانک', type: 'bank', opening: 0, archived: false });
  badStrict.recurring.push({ id: 'r2', kind: 'expense', title: 'اجاره', amount: 1000, period: 'monthly', accountId: 'missing', nextDate: '2026-04-01' });
  assert.ok(DB.validate(badStrict, { strict: true }).some(e => e.includes('حساب تراکنش دوره‌ای یافت نشد')));
});

test('P8-11: حذف حساب متصل به تراکنش دوره‌ای و نقض ارجاعی در commit مسدود می‌شود', () => {
  const sctx = makeSandbox();
  vm.runInContext(read('js/accounts.js'), sctx, { filename: 'js/accounts.js' });
  const sDB = vm.runInContext('DB', sctx);
  const sAcc = vm.runInContext('Accounts', sctx);
  const id = sDB.uid();
  sDB.commitWithLock(s => {
    s.accounts.push({ id, name: 'تست', type: 'bank', opening: 0, archived: false });
    s.recurring.push({ id: 'rec1', kind: 'expense', title: 'اجاره', amount: 1000, period: 'monthly', accountId: id, category: '', nextDate: '2026-04-01' });
  });
  assert.throws(() => sAcc.remove(id), /تراکنش دوره‌ای/);
  assert.throws(() => sDB.commitWithLock(s => { s.accounts = []; }), /ثبات ارجاعی/);
});

test('P8-12: UI.ask اعتبارسنجی درون‌فرمی دارد و تا پر شدن فیلد الزامی مودال را نمی‌بندد', () => {
  const uiSrc = read('js/ui.js');
  assert.match(uiSrc, /class="ask-error"/);
  assert.match(uiSrc, /return showErr\(el,/);
  assert.match(uiSrc, /novalidate/);
  assert.match(cssSrc, /\.ask-error\{/);
  assert.match(appSrc, /name: 'category'[^}]*optional: true/);
  assert.match(appSrc, /name: 'cashAccountId'[^}]*optional: true/);
  assert.match(appSrc, /allowZero: true/);
});

test('P8-13: افزودن/برداشت پس‌انداز به حساب متصل است، goalOf دارد و در تراکنش‌ها قفل می‌شود', () => {
  const txSrc = read('js/transactions.js');
  assert.match(appSrc, /data-action="withdraw-goal"/);
  assert.match(appSrc, /'withdraw-goal':/);
  assert.match(appSrc, /goalOf: target\.id/);
  assert.match(appSrc, /type: 'withdraw', title: 'افزودن به پس‌انداز: '/);
  assert.match(appSrc, /type: 'deposit', title: 'برداشت از پس‌انداز: '/);
  assert.match(txSrc, /!t\.goalOf/);
});

test('P8-14: همه فراخوانی‌های Accounts.assertActive دو آرگومان (s, accountId) دارند و دکمه‌های پس‌انداز فشرده و هم‌اندازه‌اند', () => {
  const calls = appSrc.match(/Accounts\.assertActive\([^)]*\)/g) || [];
  assert.ok(calls.length >= 3, 'باید حداقل ۳ فراخوانی assertActive در app.js باشد');
  for (const c of calls) {
    assert.ok(c.includes(','), 'فراخوانی تک‌آرگومانی assertActive یافت شد: ' + c);
  }
  const sctx = makeSandbox();
  vm.runInContext(read('js/accounts.js'), sctx, { filename: 'js/accounts.js' });
  const sDB = vm.runInContext('DB', sctx);
  const sAcc = vm.runInContext('Accounts', sctx);
  const accId = sDB.uid();
  sDB.commitWithLock(s => { s.accounts.push({ id: accId, name: 'کارت تست', type: 'bank', opening: 100000, archived: false }); });
  assert.strictEqual(sAcc.assertActive(sDB.get(), accId).id, accId);
  assert.throws(() => sAcc.assertActive(accId), /حساب انتخاب نشده است/);
  assert.match(cssSrc, /\.goal-actions button\.p\{padding:6px 11px/);
});

console.log(`\nنتیجه: ${pass} موفق، ${fail} ناموفق`);
if (fail > 0) process.exit(1);
