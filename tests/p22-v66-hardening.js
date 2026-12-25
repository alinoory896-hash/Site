/* آزمون‌های سخت‌سازی ذخیره‌سازی و محاسبات تجمیعی — commit باید پس از persistence تأیید شود. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

function makeStorageSandbox(withIDB = true) {
  const data = new Map();
  let rejectMainWrite = false;
  const sandbox = {
    console, Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp, Error, Map, Set, Promise, BigInt,
    Uint8Array, TextEncoder, TextDecoder, setTimeout, clearTimeout, setImmediate,
    indexedDB: withIDB ? { open() { throw new Error('test replaces putWithRev; native open not expected'); } } : undefined,
    navigator: {},
    location: { hash: '' },
    localStorage: {
      get length() { return data.size; },
      key(i) { return [...data.keys()][i] || null; },
      getItem(k) { return data.has(k) ? data.get(k) : null; },
      setItem(k, v) {
        if (rejectMainWrite && k === 'capital-manager-v1') throw Object.assign(new Error('quota'), { name: 'QuotaExceededError', code: 22 });
        data.set(k, String(v));
      },
      removeItem(k) { data.delete(k); }
    }
  };
  vm.createContext(sandbox);
  for (const file of ['js/calculations.js', 'js/storage-idb.js', 'js/database.js', 'js/accounts.js', 'js/transactions.js', 'js/installments.js', 'js/debts.js', 'js/capital.js', 'js/savings.js', 'js/reports.js', 'js/dashboard.js', 'js/charts.js', 'js/notifications.js', 'js/views.js']) {
    vm.runInContext(read(file), sandbox, { filename: file });
  }
  const modules = vm.runInContext('({ DB, Calc, IDBStore, Accounts, Tx, Inst, Debts, Capital, Savings, Rep, Dash, Charts, Notif })', sandbox);
  return {
    ...modules,
    data,
    failLocalStorage(value = true) { rejectMainWrite = value; },
    source: sandbox
  };
}

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log('✓', name); }
  catch (e) { fail++; console.error('✗', name, '—', e.message); }
}

(async () => {
  await test('شکست IndexedDB پس از quota باعث rollback و عدم انتشار commit می‌شود', async () => {
    const x = makeStorageSandbox(true);
    x.failLocalStorage(true);
    x.IDBStore.putWithRev = () => Promise.reject(new Error('injected IDB write failure'));
    let commits = 0;
    x.DB.onChange(ev => { if (ev.type === 'commit') commits++; });
    const before = x.DB.get().rev;
    await assert.rejects(x.DB.commitWithLock(s => s.accounts.push({ id: 'a1', name: 'A', type: 'bank', opening: 1, archived: false })), /injected IDB write failure/);
    assert.strictEqual(x.DB.get().accounts.length, 0);
    assert.strictEqual(x.DB.get().rev, before);
    assert.strictEqual(commits, 0);
    assert.strictEqual(x.DB.storageMode(), 'error');
  });

  await test('تعارض revision در IndexedDB به rollback می‌انجامد', async () => {
    const x = makeStorageSandbox(true);
    x.failLocalStorage(true);
    x.IDBStore.putWithRev = () => Promise.resolve({ ok: false, conflict: true, actualRev: 8 });
    let commits = 0;
    x.DB.onChange(ev => { if (ev.type === 'commit') commits++; });
    await assert.rejects(x.DB.commitWithLock(s => s.accounts.push({ id: 'a1', name: 'A', type: 'bank', opening: 1, archived: false })), /تعارض ذخیره‌سازی/);
    assert.strictEqual(x.DB.get().accounts.length, 0);
    assert.strictEqual(commits, 0);
  });

  await test('رویداد commit پیش از transaction کامل‌شده منتشر نمی‌شود', async () => {
    const x = makeStorageSandbox(true);
    let release;
    x.IDBStore.putWithRev = () => new Promise(resolve => { release = resolve; });
    let commits = 0;
    x.DB.onChange(ev => { if (ev.type === 'commit') commits++; });
    const pending = x.DB.commitWithLock(s => s.accounts.push({ id: 'a1', name: 'A', type: 'bank', opening: 10, archived: false }));
    assert.ok(pending && typeof pending.then === 'function');
    await new Promise(resolve => setImmediate(resolve));
    assert.strictEqual(commits, 0);
    release({ ok: true, rev: 1 });
    await pending;
    assert.strictEqual(commits, 1);
    assert.strictEqual(x.DB.storageMode(), 'dual-write');
    assert.strictEqual(x.DB.storageHealth().lastPersistedRev, 1);
  });

  await test('quota با نوشتن IndexedDB موفق به حالت IndexedDB-only می‌رود و ثبت را تأیید می‌کند', async () => {
    const x = makeStorageSandbox(true);
    x.failLocalStorage(true);
    x.IDBStore.putWithRev = (key, payload, revKey, expectedRev, nextRev) => Promise.resolve({ ok: true, rev: nextRev });
    await x.DB.commitWithLock(s => s.accounts.push({ id: 'a1', name: 'A', type: 'bank', opening: 10, archived: false }));
    assert.strictEqual(x.DB.get().accounts.length, 1);
    assert.strictEqual(x.DB.storageMode(), 'IndexedDB-only');
    assert.strictEqual(x.DB.storageHealth().lastPersistedRev, 1);
  });

  await test('بدون IndexedDB و با شکست localStorage، عملیات رد و state حفظ می‌شود', () => {
    const x = makeStorageSandbox(false);
    x.failLocalStorage(true);
    const before = x.DB.get().rev;
    assert.throws(() => x.DB.commitWithLock(s => s.accounts.push({ id: 'a1', name: 'A', type: 'bank', opening: 10, archived: false })), /quota/);
    assert.strictEqual(x.DB.get().accounts.length, 0);
    assert.strictEqual(x.DB.get().rev, before);
  });

  await test('مرورگر واقعی فاقد Web Locks و IndexedDB نوشتن مالی را با پیام روشن متوقف می‌کند', () => {
    const x = makeStorageSandbox(false);
    x.source.window = x.source;
    x.source.document = {};
    x.source.navigator = { userAgent: 'TestBrowser/1.0' };
    assert.throws(() => x.DB.commitWithLock(s => s.settings.theme = 'dark'), /قفل اتمیک چندتب ندارد/);
  });

  await test('safeAdd و safeSum سرریز عدد صحیح امن را صریحاً رد می‌کنند', () => {
    const x = makeStorageSandbox(false);
    assert.strictEqual(x.Calc.safeAdd(100, 200), 300);
    assert.throws(() => x.Calc.safeAdd(Number.MAX_SAFE_INTEGER, 1), /محدوده عدد صحیح امن/);
    assert.throws(() => x.Calc.safeSum([Number.MAX_SAFE_INTEGER, 1]), /محدوده عدد صحیح امن/);
  });

  await test('موجودی چندحسابی و جمع گزارش/داشبورد در عبور از MAX_SAFE_INTEGER متوقف می‌شود', async () => {
    const x = makeStorageSandbox(false);
    const today = x.Calc.todayIso();
    await x.Accounts.add('حساب اول', 'bank', 0);
    await x.Accounts.add('حساب دوم', 'bank', 0);
    const [a, b] = x.DB.get().accounts;
    await x.Tx.add({ type: 'income', title: 'درآمد اول', amount: Number.MAX_SAFE_INTEGER, date: today, accountId: a.id });
    await x.Tx.add({ type: 'income', title: 'درآمد دوم', amount: 1, date: today, accountId: b.id });
    assert.throws(() => x.Capital.summary(), /جمع موجودی حساب‌ها/);
    assert.throws(() => x.Dash.stats(), /جمع درآمد داشبورد|جمع هزینه داشبورد|جمع موجودی داشبورد/);
    assert.throws(() => x.Rep.run('pl', {}), /جمع دسته‌بندی گزارش|درآمد گزارش سود و زیان/);
  });

  await test('نمودارها، نقدینگی اعلان‌ها و اعتبارسنجی پرداخت قسط نیز سرریز را رد می‌کنند', async () => {
    const x = makeStorageSandbox(false);
    assert.throws(() => x.Charts.donut([{ label: 'A', value: Number.MAX_SAFE_INTEGER }, { label: 'B', value: 1 }]), /جمع نمودار/);
    await x.Accounts.add('حساب بسیار بزرگ', 'bank', Number.MAX_SAFE_INTEGER);
    await x.Accounts.add('حساب دوم', 'bank', 1);
    assert.throws(() => x.Notif.cashAt(x.Calc.todayIso()), /جمع نقدینگی اعلان‌ها/);
    const bad = x.DB.empty();
    bad.contracts.push({ id: 'c-overflow', direction: 'receive', period: 'monthly', total: Number.MAX_SAFE_INTEGER, installments: [{ amount: Number.MAX_SAFE_INTEGER, payments: [{ amount: Number.MAX_SAFE_INTEGER }, { amount: 1 }] }] });
    const errors = x.DB.validate(bad, { strict: false });
    assert.ok(errors.some(e => e.includes('جمع پرداخت‌های قسط از محدوده عدد صحیح امن')));
    const today = x.Calc.todayIso();
    x.DB.get().budgets = { 'آزمایشی': Number.MAX_SAFE_INTEGER };
    x.DB.get().transactions = [{ type: 'expense', category: 'آزمایشی', amount: Number.MAX_SAFE_INTEGER, date: today }, { type: 'expense', category: 'آزمایشی', amount: 1, date: today }];
    assert.throws(() => vm.runInContext('budgetSummary()', x.source), /جمع هزینه بودجه ماهانه/);
  });

  console.log(`\nنتیجه p22-hardening: ${pass} موفق، ${fail} ناموفق`);
  if (fail) process.exit(1);
})();
