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
  ['js/calculations.js', 'js/database.js', 'js/accounts.js', 'js/transactions.js', 'js/installments.js', 'js/debts.js', 'js/capital.js', 'js/categories.js', 'js/backup.js', 'js/reports.js', 'js/dashboard.js'].forEach(f => {
    vm.runInContext(read(f), sandbox, { filename: f });
  });
  return vm.runInContext("({ DB, Calc, Accounts, Tx, Inst, Debts, Capital, Cats, Backup, Rep, Dash })", sandbox);
}

(async () => {
  let ok = 0;
  const test = async (name, fn) => { await fn(); ok++; console.log('✓ ' + name); };

  await test('V41-1: هیچ inline style یا .style. در index.html و js/ وجود ندارد', () => {
    const files = ['index.html', ...fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js')).map(f => 'js/' + f)];
    for (const f of files) {
      assert.doesNotMatch(read(f), /style=|\.style\./, f + ' نباید inline style داشته باشد');
    }
  });

  await test('V41-2: validate تخفیف قسط را در مقایسه sumP لحاظ می‌کند', () => {
    const sb = makeSandbox();
    const s = sb.DB.empty();
    s.accounts.push({ id: 'a1', name: 'بانک', type: 'bank', opening: 0, archived: false });
    s.contracts.push({
      id: 'c1', title: 'C', party: 'P', direction: 'receive', period: 'monthly', total: 1000,
      installments: [{ n: 1, amount: 1000, due: '2026-01-01', penalty: 0, discount: 200, cancelled: false, payments: [{ id: 'p1', amount: 900, date: '2026-01-01' }] }]
    });
    const errs = sb.DB.validate(s, { strict: true });
    assert.ok(errs.some(e => e.includes('بیشتر است')), 'باید اضافه‌پرداخت نسبت به مبلغ پس از تخفیف را تشخیص دهد');
  });

  await test('V41-3: جریمه و تغییر سررسید روی قسط لغوشده مسدود است', () => {
    const sb = makeSandbox();
    sb.Accounts.add('بانک', 'bank', 0);
    const acc = sb.DB.get().accounts[0].id;
    const today = sb.Calc.todayIso();
    sb.Inst.create({ title: 'C', party: 'P', direction: 'receive', total: 1000, prepay: 0, count: 1, amount: 1000, startDate: today, firstDue: today, period: 'monthly' });
    const cid = sb.DB.get().contracts[0].id;
    sb.Inst.cancelInst(cid, 1);
    assert.throws(() => sb.Inst.penalty(cid, 1, 100), /لغوشده/);
    assert.throws(() => sb.Inst.setDue(cid, 1, sb.Calc.addDays(today, 5)), /لغوشده/);
  });

  await test('V41-4: Capital.summary(asOf) بدهی و اقساط را بر اساس asOf محاسبه می‌کند', () => {
    const sb = makeSandbox();
    sb.Accounts.add('بانک', 'bank', 10000);
    const acc = sb.DB.get().accounts[0].id;
    const today = sb.Calc.todayIso();
    const past = sb.Calc.addDays(today, -10);
    sb.Debts.add('recv', 'علی', 5000, '', '');
    const did = sb.DB.get().debts[0].id;
    sb.Debts.pay(did, 3000, acc, today);
    const sumToday = sb.Capital.summary(today);
    const sumPast = sb.Capital.summary(past);
    assert.strictEqual(sumToday.recv, 2000);
    assert.strictEqual(sumPast.recv, 5000);
  });

  await test('V41-5: دسته‌بندی تکراری با حروف عربی/فارسی مسدود می‌شود', () => {
    const sb = makeSandbox();
    sb.Cats.add('expense', 'خوراک');
    assert.throws(() => sb.Cats.add('expense', 'خوراك'), /قبلاً وجود دارد/);
  });

  await test('V41-6: Backup SHA-256 checksum داده سالم را تأیید و داده دستکاری‌شده را رد می‌کند', async () => {
    const sb = makeSandbox();
    const data = sb.DB.empty();
    const env = await sb.Backup.buildBackupEnvelopeAsync(data);
    assert.strictEqual(env._checksumAlg, 'SHA-256');
    assert.strictEqual(await sb.Backup.verifyChecksumAsync(env), true);
    const tampered = { ...env, seq: 99 };
    assert.strictEqual(await sb.Backup.verifyChecksumAsync(tampered), false);
  });

  await test('V41-7: sw.js نسخه v65.2.2 است و همه جداول اصلی views.js دارای thead/tbody هستند', () => {
    assert.match(read('sw.js'), /CACHE_PREFIX \+ 'v65.2.2'/);
    const views = read('js/views.js');
    assert.match(views, /<table><thead>/);
    assert.match(views, /<\/tbody><\/table>/);
    assert.match(views, /scope="col"/);
  });

  await test('V41-8: Dash.monthly و Dash.compare تک‌گذره و صحیح کار می‌کنند', () => {
    const sb = makeSandbox();
    sb.Accounts.add('بانک', 'bank', 10000);
    const acc = sb.DB.get().accounts[0].id;
    const today = sb.Calc.todayIso();
    sb.Tx.add({ type: 'income', title: 'in', amount: 3000, date: today, accountId: acc });
    sb.Tx.add({ type: 'expense', title: 'ex', amount: 1200, date: today, accountId: acc });
    const m = sb.Dash.monthly(6);
    assert.strictEqual(m.at(-1).i, 3000);
    assert.strictEqual(m.at(-1).e, 1200);
    const cmp = sb.Dash.compare();
    assert.strictEqual(cmp.cur.n, 1800);
  });

  await test('DASH-01: بازه‌های ۳/۶/۱۲ ماهه با کلید ماه شمسی و ماه‌های بدون تراکنش', () => {
    const sb = makeSandbox();
    sb.Accounts.add('بانک', 'bank', 100000);
    const acc = sb.DB.get().accounts[0].id, today = sb.Calc.todayIso();
    sb.Tx.add({ type: 'expense', title: 'خرید', amount: 2500, date: today, accountId: acc, category: 'خوراک' });
    assert.strictEqual(sb.Dash.monthly(3).length, 3);
    assert.strictEqual(sb.Dash.monthly(6).length, 6);
    assert.strictEqual(sb.Dash.monthly(12).length, 12);
    assert.strictEqual(sb.Dash.monthly(6).at(-1).e, 2500);
    assert.strictEqual(sb.Dash.categorySpend(1)[0].label, 'خوراک');
  });

  await test('DASH-02: تعهدات آینده از مدل اقساط و بدهی استخراج می‌شوند و با تراکنش نقدی دوباره‌شماری نمی‌شوند', () => {
    const sb = makeSandbox();
    sb.Accounts.add('بانک', 'bank', 100000);
    const due = sb.Calc.addDays(sb.Calc.todayIso(), 4);
    sb.Inst.create({ title: 'قرارداد پرداختی', party: 'طرف', direction: 'pay', total: 12000, prepay: 0, count: 1, amount: 12000, startDate: sb.Calc.todayIso(), firstDue: due, period: 'monthly' });
    sb.Debts.add('pay', 'بدهی جداگانه', 5000, due, '');
    const list = sb.Dash.commitments(7);
    assert.strictEqual(list.length, 2);
    assert.strictEqual(list.reduce((a, x) => a + x.amount, 0), 17000);
  });

  console.log(`\nنتیجه P12 (v65 audit): ${ok} موفق، 0 ناموفق`);
})().catch(e => { console.error(e); process.exit(1); });
