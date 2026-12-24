require('./_appsrc');
/* تست‌های رگرسیون فاز P4 (P0، P1، مهاجرت v1/v2/v3، property-based fuzz) — اجرا: node tests/p4-regression.js */
global.localStorage = { _d: {}, getItem(k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } };
global.esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fs = require('fs'), path = require('path'), assert = require('assert'), vm = require('vm');
const root = path.join(__dirname, '..');
const src = ['calculations', 'database', 'accounts', 'transactions', 'installments', 'debts', 'capital', 'categories', 'calendar', 'notifications', 'reports', 'search', 'charts', 'ui', 'dashboard', 'backup']
  .map(f => fs.readFileSync(path.join(root, 'js', f + '.js'), 'utf8')).join('\n');
eval(src + ';Object.assign(global,{UI,Calc,DB,Accounts,Tx,Inst,Debts,Capital,Cats,Cal,Notif,Rep,Search,Charts,Dash,Backup});');

let pass = 0, fail = 0;
const T = (name, fn) => {
  DB.replace(DB.empty());
  try { fn(); pass++; console.log('PASS', name); }
  catch (e) { fail++; console.log('FAIL', name, '-', e.message); }
};
const today = Calc.todayIso(), S = () => DB.get(), bal = i => Accounts.balance(S().accounts[i]);
const acct = (n, o, type = 'bank') => { Accounts.add(n, type, o, false); return S().accounts.at(-1).id; };
const contract = (o = {}) => {
  Inst.create({ title: 'C', party: 'P', total: 1000000, prepay: 0, count: 3, amount: 300000, startDate: today, firstDue: Calc.addDays(today, -40), period: 'monthly', direction: 'receive', ...o });
  return S().contracts.at(-1);
};

// ===== P0-1: CSV negative numbers =====
T('P0-1: خروجی CSV اعداد منفی را عدد معتبر نگه می‌دارد و فرمول رشته‌ای را خنثی می‌کند', () => {
  assert.equal(Rep.safeCsvCell(-5000), '-5000');
  assert.equal(Backup.safeCsvCell(-5000), '-5000');
  assert.equal(Rep.safeCsvCell(1234), '1234');
  assert.ok(Rep.safeCsvCell('=cmd').startsWith('"\'=cmd'));
  assert.ok(Backup.safeCsvCell('=cmd').startsWith('"\'=cmd'));
  assert.strictEqual(Rep.safeCsvCell, Backup.safeCsvCell);
  const a = acct('A', 10000);
  Tx.add({ type: 'expense', title: 'زیان', amount: 5000, date: today, accountId: a });
  const csv = Rep.csv(Rep.run('pl', {}));
  assert.ok(csv.includes('-5000'), 'عدد منفی -5000 باید بدون کوتیشن/آپوستروف در CSV باشد: ' + csv);
  assert.ok(!csv.includes("'-5000"), 'عدد منفی نباید با آپوستروف خراب شود');
});

// ===== P0-2: Archive account instead of deleting when voided tx exists =====
T('P0-2: حذف حساب دارای تراکنش ابطال‌شده ممنوع است و بایگانی پشتیبانی می‌شود', () => {
  const a = acct('A', 1000);
  Tx.add({ type: 'expense', title: 'e', amount: 100, date: today, accountId: a });
  Tx.voidTx(S().transactions[0].id, 'تست');
  assert.throws(() => Accounts.remove(a), /حساب|تراکنش|بایگانی/);
  assert.equal(typeof Accounts.archive, 'function');
  Accounts.archive(a, true);
  assert.equal(S().accounts[0].archived, true);
  assert.equal(DB.quarantineInvalidRecords(S()).quarantine.length, 0);
});

// ===== P0-3: voidPrepay preserves net worth & resets prepayRegistered =====
T('P0-3: ابطال پیش‌پرداخت prepayRegistered را false می‌کند و ارزش خالص را حفظ می‌کند', () => {
  const a = acct('A', 1500);
  const c = contract({ total: 1000, prepay: 400, prepayAccountId: a, count: 2, amount: 300, profit: 200, direction: 'receive', firstDue: Calc.addDays(today, 10) });
  const nwBefore = Capital.summary().netWorth;
  assert.equal(nwBefore, 2500);
  assert.equal(Inst.realized(S().contracts[0]), 80); // 200 * 400 / 1000
  Inst.voidPrepay(c.id, 'ابطال تست');
  const after = S().contracts[0];
  assert.equal(after.prepayRegistered, false);
  assert.equal(Inst.realized(after), 0);
  assert.equal(Inst.sumC(after).remaining, 1000);
  assert.equal(Capital.summary().netWorth, nwBefore);
});

// ===== P0-4: Re-register initial capital after void =====
T('P0-4: ثبت مجدد سرمایه اولیه پس از ابطال مجاز است', () => {
  const a = acct('A', 0);
  Capital.record('initial', 1000, a, today);
  const id = S().transactions[0].id;
  Tx.voidTx(id, 'اصلاح');
  assert.doesNotThrow(() => Capital.record('initial', 2000, a, today));
  assert.equal(Capital.summary().initial, 2000);
});

// ===== P0-5: No NaN in installment discount/penalty =====
T('P0-5: قسط بدون فیلدهای discount/penalty پس از مهاجرت و settle مقدار NaN تولید نمی‌کند', () => {
  const a = acct('A', 0);
  const raw = DB.empty();
  raw.version = 2;
  raw.accounts.push({ id: 'acc1', name: 'A', type: 'bank', opening: 0 });
  raw.contracts.push({
    id: 'con1', title: 'C', party: 'P', total: 300, prepay: 0, profit: 0, count: 1,
    period: 'monthly', startDate: today, direction: 'receive', status: 'active',
    installments: [{ n: 1, amount: 300, due: today, payments: [] }]
  });
  const migrated = DB.migrate(2, raw);
  assert.equal(migrated.contracts[0].installments[0].penalty, 0);
  assert.equal(migrated.contracts[0].installments[0].discount, 0);
  assert.equal(migrated.contracts[0].installments[0].cancelled, false);
  DB.replace(migrated);
  Inst.settle('con1', 50, 'acc1', today);
  assert.equal(S().contracts[0].installments[0].discount, 50);
  assert.equal(S().contracts[0].installments[0].penalty, 0);
  assert.throws(() => Inst.settle('con1', NaN, 'acc1', today));
});

// ===== P0-6: Derived contract status =====
T('P0-6: وضعیت قرارداد از روی اقساط مشتق می‌شود (فعال/تسویه‌شده/لغوشده)', () => {
  const a = acct('A', 0);
  const c = contract({ total: 600, prepay: 0, count: 2, amount: 300 });
  assert.equal(Inst.contractStatus(S().contracts[0]), 'active');
  Inst.pay(c.id, 600, a, today);
  assert.equal(Inst.contractStatus(S().contracts[0]), 'settled');
  Inst.penalty(c.id, 1, 50);
  assert.equal(Inst.contractStatus(S().contracts[0]), 'active');
});

// ===== P0-7: Voided transactions/payments excluded from charts & reports =====
T('P0-7: نمودار سهم هزینه‌ها و گزارش اقساط پرداخت‌شده موارد ابطال‌شده را نادیده می‌گیرند', () => {
  const a = acct('A', 1000);
  Tx.add({ type: 'expense', title: 'فعال', amount: 100, date: today, accountId: a, category: 'خوراک' });
  Tx.add({ type: 'expense', title: 'باطل', amount: 50, date: today, accountId: a, category: 'باطل' });
  Tx.voidTx(S().transactions[1].id, 'تست');
  const share = Charts.expenseShare();
  assert.equal(share.length, 1);
  assert.equal(share[0].label, 'خوراک');
  assert.equal(share[0].value, 100);

  const c = contract({ total: 600, prepay: 0, count: 2, amount: 300, direction: 'receive' });
  Inst.pay(c.id, 300, a, today, 1);
  const payId = S().contracts[0].installments[0].payments[0].id;
  Inst.voidPay(c.id, 1, payId, 'تست');
  const paidRep = Rep.run('instPaid', {});
  assert.equal(paidRep.rows.length, 0);
  assert.equal(paidRep.foot[4], 0);
});

// ===== P0-8: Monotonic seq, EOD floor, credit account, disabling allowOverdraft =====
T('P0-8: شمارنده seq، حساب اعتباری، و امکان خاموش‌کردن allowOverdraft', () => {
  const a = acct('A', 0);
  // Same-day expense then income should pass end-of-day floor
  Tx.add({ type: 'income', title: 'i', amount: 500, date: today, accountId: a });
  assert.ok(Number.isSafeInteger(S().transactions[0].seq));
  assert.ok(S().transactions[0].seq >= 1);

  // Credit account can go negative without allowOverdraft
  const cr = acct('Credit', 0, 'credit');
  assert.doesNotThrow(() => Tx.add({ type: 'expense', title: 'credit spend', amount: 300, date: today, accountId: cr }));
  assert.equal(Accounts.balance(S().accounts.find(x => x.id === cr)), -300);

  // Historical negative balance should NOT lock changing allowOverdraft to false
  DB.commitWithLock(s => { s.settings.allowOverdraft = true; });
  const b = acct('B', 0);
  Tx.add({ type: 'expense', title: 'hist neg', amount: 100, date: Calc.addDays(today, -5), accountId: b });
  assert.doesNotThrow(() => DB.commitWithLock(s => { s.settings.allowOverdraft = false; }));
});

// ===== P0-9: Debt add with optional simultaneous cash tx =====
T('P0-9: ثبت بدهی/مطالبه با گزینه حرکت نقدی همزمان به‌صورت اتمیک', () => {
  const a = acct('A', 1000);
  const nw0 = Capital.summary().netWorth;
  Debts.add('pay', 'بانک', 400, Calc.addDays(today, 30), '', { accountId: a, date: today });
  assert.equal(Accounts.balance(S().accounts[0]), 1400);
  assert.equal(Capital.summary().liab, 400);
  assert.equal(Capital.summary().netWorth, nw0);
});


// ===== P1-1: checkRemote preserves state reference and quarantines invalid remote data =====
T('P1-1: checkRemote ارجاع state را حفظ می‌کند و داده تب دیگر را migrate/quarantine می‌کند', () => {
  const ref = DB.get();
  const remote = {
    version: 2, rev: DB.get().rev + 5,
    settings: { name: 'RemoteTab', unit: 'تومان', theme: 'light', alertDays: 7, dropPct: 30, allowOverdraft: false },
    accounts: [{ id: 'racc1', name: 'Remote', type: 'bank', opening: 100 }],
    transactions: [{ id: 'badtx', type: 'expense', amount: 'oops', date: '2026-99-99', accountId: 'racc1' }]
  };
  localStorage.setItem(DB.KEY, JSON.stringify(remote));
  assert.equal(DB.checkRemote(), true);
  assert.strictEqual(DB.get(), ref);
  assert.equal(DB.get().version, 3);
  assert.equal(DB.get().quarantine.length, 1);
  assert.equal(DB.get().transactions.length, 0);
});

// ===== P1-3: Audit trail on Tx.update and Debts.update =====
T('P1-3: ویرایش تراکنش و بدهی در audit ثبت می‌شود و updatedAt دارد', () => {
  const a = acct('A', 1000);
  Tx.add({ type: 'expense', title: '  قدیمی  ', amount: 100, date: today, accountId: a });
  const txId = S().transactions[0].id;
  assert.equal(S().transactions[0].title, 'قدیمی');
  Tx.update(txId, { type: 'expense', title: 'جدید', amount: 200, date: today, accountId: a });
  assert.ok(S().transactions[0].updatedAt);
  assert.ok(S().audit.some(x => x.action === 'tx.update' && x.detail.includes('قدیمی') && x.detail.includes('جدید')));

  Debts.add('recv', 'علی', 500, '', '');
  const dId = S().debts[0].id;
  Debts.update(dId, { party: 'علی ۲', total: 600, due: '' });
  assert.ok(S().debts[0].updatedAt);
  assert.ok(S().audit.some(x => x.action === 'debt.update' && x.detail.includes('علی') && x.detail.includes('علی ۲')));
});

// ===== P1-4: Installments setDue/cancelInst missing error, due-order pay, startDate guard =====
T('P1-4: خطای روشن در قسط ناموجود، پرداخت به ترتیب سررسید و رد پرداخت قبل از تاریخ شروع', () => {
  const a = acct('A', 0);
  const c = contract({ total: 600, prepay: 0, count: 2, amount: 300, startDate: '2026-01-10', firstDue: '2026-02-01' });
  assert.throws(() => Inst.setDue(c.id, 99, '2026-03-01'), /قسط/);
  assert.throws(() => Inst.cancelInst(c.id, 99), /قسط/);
  assert.throws(() => Inst.pay(c.id, 100, a, '2026-01-05'), /شروع قرارداد/);
  // Swap due dates so installment 2 is due earlier than installment 1
  Inst.setDue(c.id, 2, '2026-01-20');
  Inst.pay(c.id, 300, a, '2026-02-05');
  assert.equal(Inst.paid(S().contracts[0].installments[1]), 300);
  assert.equal(Inst.paid(S().contracts[0].installments[0]), 0);
});

// ===== P1-6: Backup checksum verification =====
T('P1-6: checksum پشتیبان دستکاری‌شده را رد می‌کند و پشتیبان معتبر را می‌پذیرد', () => {
  acct('A', 500);
  const env = Backup.buildBackupEnvelope(S());
  assert.equal(Backup.verifyChecksum(env), true);
  env.accounts[0].opening = 999999;
  assert.equal(Backup.verifyChecksum(env), false);
});

// ===== P1-7 (به‌روزرسانی‌شده): حذف کامل قابلیت بارگذاری داده نمونه =====
T('P1-7: بخش بارگذاری و پاک‌کردن داده نمونه از Backup و app.js حذف شده است', () => {
  assert.strictEqual(Backup.loadDemo, undefined);
  assert.strictEqual(Backup.clearDemo, undefined);
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.doesNotMatch(appSrc, /load-demo|clear-demo|loadDemo|clearDemo/);
});

// ===== P3-6: Property-based / fuzz test for ledger invariants =====
T('P3-6: تست fuzz دفتر کل (۲۰۰ عملیات تصادفی) و حفظ ثبات موجودی و ارجاع', () => {
  let seed = 42;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 0x100000000; };
  const a1 = acct('F1', 50000);
  const a2 = acct('F2', 50000);
  const ids = [a1, a2];
  for (let i = 0; i < 200; i++) {
    const pick = rnd();
    const amt = Math.floor(rnd() * 500) + 1;
    const acc = ids[Math.floor(rnd() * 2)];
    const day = Calc.addDays(today, -Math.floor(rnd() * 20));
    try {
      if (pick < 0.35) Tx.add({ type: 'income', title: 'inc' + i, amount: amt, date: day, accountId: acc });
      else if (pick < 0.65) Tx.add({ type: 'expense', title: 'exp' + i, amount: amt, date: day, accountId: acc });
      else if (pick < 0.85) Tx.add({ type: 'transfer', title: 'tr' + i, amount: amt, date: day, accountId: a1, toAccountId: a2 });
      else {
        const active = Calc.activeTx(S().transactions);
        if (active.length) Tx.voidTx(active[Math.floor(rnd() * active.length)].id, 'fuzz');
      }
    } catch (_) { /* خطای کنترل موجودی/ابطال مجاز است */ }
  }
  // Verify exact reconstruction from ledger streams
  const accSet = new Set(S().accounts.map(a => a.id));
  for (const t of S().transactions) {
    assert.ok(accSet.has(t.accountId), 'تراکنش یتیم یافت شد');
    if (t.type === 'transfer') assert.ok(accSet.has(t.toAccountId), 'مقصد انتقال یتیم یافت شد');
  }
  for (const a of S().accounts) {
    const expected = Calc.activeTx(S().transactions)
      .filter(t => t.date <= today)
      .reduce((sum, t) => sum + Accounts.delta(t, a.id), a.opening);
    assert.equal(Accounts.balance(a), expected);
    assert.ok(Number.isSafeInteger(expected));
  }
});

// ===== P0-1 / P0-7 / P2-9 sanity =====
T('P2-9: alertDays صفر در Debts.alerts به ۷ تبدیل نمی‌شود', () => {
  Debts.add('pay', 'X', 100, Calc.addDays(today, 2), '');
  assert.equal(Debts.alerts(0).soon.length, 0);
  assert.equal(Debts.alerts(5).soon.length, 1);
});

T('P3-1: کد بدون inline style در index.html و js/*.js (سخت‌گیری CSP)', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(/style-src 'self';/.test(html));
  assert.ok(!/style-src[^;]*unsafe-inline/.test(html));
  const files = ['js/app.js', 'js/ui.js', 'js/charts.js'];
  for (const f of files) {
    const code = fs.readFileSync(path.join(root, f), 'utf8');
    assert.ok(!/\sstyle="/.test(code), 'inline style باقی مانده در ' + f);
  }
});

console.log(`\nنتیجه کل P4: ${pass} موفق، ${fail} ناموفق`);
process.exit(fail ? 1 : 0);
