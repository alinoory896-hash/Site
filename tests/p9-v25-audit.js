require('./_appsrc');
/* تست‌های رفتاری ممیزی نسخه v25: تراکنش یک‌به‌یک اقساط، ارزش خالص اهداف پس‌انداز، تبدیل اتمیک واحد پول، اعتبارسنجی txId، آمار حافظه تمام کلیدها، سخت‌سازی crypto/b64 بکاپ و فیلتر تاریخ گزارش‌ها */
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
    console, Date, Math, JSON, Object, Array, Number, String, Set, Map, RegExp, Error,
    Uint8Array, Promise, isNaN, parseInt, parseFloat, encodeURIComponent, decodeURIComponent,
    btoa: s => Buffer.from(s, 'binary').toString('base64'),
    atob: s => Buffer.from(s, 'base64').toString('binary'),
    setTimeout: () => 0,
    clearTimeout: () => {},
    localStorage: {
      get length() { return Object.keys(store).length; },
      key: i => Object.keys(store)[i] ?? null,
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; }
    },
    window: { addEventListener: () => {} },
    navigator: {},
    crypto: {
      getRandomValues: arr => { for (let i = 0; i < arr.length; i++) arr[i] = (i * 37 + 13) & 255; return arr; },
      randomUUID: () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = Math.random() * 16 | 0;
        return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
      })
    },
    _store: store
  };
  vm.createContext(ctx);
  for (const f of [
    'js/calculations.js',
    'js/database.js',
    'js/accounts.js',
    'js/transactions.js',
    'js/debts.js',
    'js/installments.js',
    'js/capital.js',
    'js/reports.js',
    'js/backup.js'
  ]) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  const mods = vm.runInContext('({ DB, Accounts, Tx, Debts, Inst, Capital, Rep, Calc, Backup })', ctx);
  mods._store = store;
  return mods;
}

test('P9-1: applyPay چند قسط برای هر تخصیص تراکنش 1:1 با payGroupId مشترک می‌سازد و voidPay تکی بقیه را ابطال نمی‌کند', () => {
  const { DB, Inst } = makeSandbox();
  const s = DB.empty();
  s.accounts.push({ id: 'a1', name: 'بانک', type: 'bank', opening: 1000000, archived: false });
  s.contracts.push({
    id: 'c1', direction: 'receive', title: 'فروش اقساطی', party: 'مشتری', total: 300000,
    profit: 0, prepay: 0, prepayRegistered: false, startDate: '2026-01-01', period: 'monthly', count: 3,
    installments: [
      { n: 1, due: '2026-02-01', amount: 100000, penalty: 0, discount: 0, cancelled: false, payments: [] },
      { n: 2, due: '2026-03-01', amount: 100000, penalty: 0, discount: 0, cancelled: false, payments: [] },
      { n: 3, due: '2026-04-01', amount: 100000, penalty: 0, discount: 0, cancelled: false, payments: [] }
    ]
  });
  DB.replace(s);
  Inst.pay('c1', 250000, 'a1', '2026-02-05');
  const st = DB.get();
  const c = st.contracts[0];
  const p1 = c.installments[0].payments[0];
  const p2 = c.installments[1].payments[0];
  const p3 = c.installments[2].payments[0];
  assert.ok(p1 && p2 && p3, 'هر ۳ قسط باید پرداخت داشته باشند');
  assert.strictEqual(p1.amount, 100000);
  assert.strictEqual(p2.amount, 100000);
  assert.strictEqual(p3.amount, 50000);
  assert.notStrictEqual(p1.txId, p2.txId);
  assert.notStrictEqual(p2.txId, p3.txId);
  assert.ok(p1.payGroupId && p1.payGroupId === p2.payGroupId && p2.payGroupId === p3.payGroupId);
  assert.strictEqual(st.transactions.filter(t => t.payGroupId === p1.payGroupId).length, 3);
  // ابطال فقط قسط ۲ نباید قسط ۱ و ۳ را ابطال کند
  Inst.voidPay('c1', 2, p2.id, 'تست ابطال تکی');
  const st2 = DB.get();
  const c2 = st2.contracts[0];
  assert.ok(!c2.installments[0].payments[0].voidedAt, 'قسط ۱ نباید ابطال شود');
  assert.ok(c2.installments[1].payments[0].voidedAt, 'قسط ۲ باید ابطال شود');
  assert.ok(!c2.installments[2].payments[0].voidedAt, 'قسط ۳ نباید ابطال شود');
  assert.strictEqual(st2.transactions.find(t => t.id === p1.txId).voidedAt, undefined);
  assert.ok(st2.transactions.find(t => t.id === p2.txId).voidedAt);
  assert.strictEqual(st2.transactions.find(t => t.id === p3.txId).voidedAt, undefined);
});

test('P9-2: voidPay روی بکاپ قدیمی با txId مشترک تمام تخصیص‌های هم‌تراکنش را اتمیک ابطال می‌کند', () => {
  const { DB, Inst } = makeSandbox();
  const s = DB.empty();
  s.accounts.push({ id: 'a1', name: 'بانک', type: 'bank', opening: 0, archived: false });
  s.transactions.push({
    id: 'txshared1', type: 'income', amount: 200000, date: '2026-02-01', accountId: 'a1',
    title: 'پرداخت قدیمی گروهی', category: 'اقساط'
  });
  s.contracts.push({
    id: 'cleg1', direction: 'receive', title: 'قدیمی', party: 'مشتری', total: 200000,
    profit: 0, prepay: 0, prepayRegistered: false, startDate: '2026-01-01', period: 'monthly', count: 2,
    installments: [
      { n: 1, due: '2026-02-01', amount: 100000, penalty: 0, discount: 0, cancelled: false, payments: [{ id: 'pleg1', date: '2026-02-01', amount: 100000, txId: 'txshared1' }] },
      { n: 2, due: '2026-03-01', amount: 100000, penalty: 0, discount: 0, cancelled: false, payments: [{ id: 'pleg2', date: '2026-02-01', amount: 100000, txId: 'txshared1' }] }
    ]
  });
  DB.replace(s);
  Inst.voidPay('cleg1', 1, 'pleg1', 'ابطال قدیمی');
  const st = DB.get();
  assert.ok(st.contracts[0].installments[0].payments[0].voidedAt, 'پرداخت ۱ باید ابطال شود');
  assert.ok(st.contracts[0].installments[1].payments[0].voidedAt, 'پرداخت هم‌تراکنش ۲ باید اتمیک ابطال شود');
  assert.ok(st.transactions.find(t => t.id === 'txshared1').voidedAt, 'تراکنش مشترک باید ابطال شود');
});

test('P9-3: Capital.summary اهداف پس‌انداز را در netWorth لحاظ می‌کند و انتقال به هدف ارزش خالص را تغییر نمی‌دهد', () => {
  const { DB, Capital } = makeSandbox();
  const s = DB.empty();
  s.accounts.push({ id: 'a1', name: 'بانک', type: 'bank', opening: 10000000, archived: false });
  DB.replace(s);
  const before = Capital.summary('2026-05-01');
  assert.strictEqual(before.cash, 10000000);
  assert.strictEqual(before.goals, 0);
  assert.strictEqual(before.netWorth, 10000000);

  DB.commitWithLock(st => {
    st.goals.push({ id: 'g1', title: 'سفر', target: 5000000, saved: 3000000, createdAt: '2026-05-01T00:00:00.000Z' });
    st.transactions.push({
      id: 't_goal_1', type: 'withdraw', amount: 3000000, date: '2026-05-01', accountId: 'a1',
      title: 'افزودن پس‌انداز: سفر', category: 'پس‌انداز', goalOf: 'g1'
    });
  });
  const after = Capital.summary('2026-05-01');
  assert.strictEqual(after.cash, 7000000);
  assert.strictEqual(after.goals, 3000000);
  assert.strictEqual(after.netWorth, 10000000, 'ارزش خالص پس از انتقال به پس‌انداز باید ثابت بماند');
});

test('P9-4: DB.validate(strict) وجود txId در payments اقساط و بدهی‌ها را بررسی می‌کند', () => {
  const { DB } = makeSandbox();
  const s1 = DB.empty();
  s1.accounts.push({ id: 'a1', name: 'بانک', type: 'bank', opening: 0, archived: false });
  s1.contracts.push({
    id: 'c1', direction: 'receive', title: 'تست', party: 'علی', total: 100, profit: 0, prepay: 0,
    startDate: '2026-01-01', period: 'monthly', count: 1,
    installments: [{ n: 1, due: '2026-02-01', amount: 100, penalty: 0, discount: 0, cancelled: false, payments: [{ id: 'p1', date: '2026-02-01', amount: 100, txId: 'MISSING_TX' }] }]
  });
  assert.ok(DB.validate(s1, { strict: true }).some(e => e.includes('MISSING_TX')), 'باید خطای txId گم‌شده قسط بدهد');

  const s2 = DB.empty();
  s2.accounts.push({ id: 'a1', name: 'بانک', type: 'bank', opening: 0, archived: false });
  s2.debts.push({
    id: 'd1', dir: 'pay', party: 'رضا', total: 500, due: '2026-03-01',
    payments: [{ id: 'dp1', date: '2026-02-01', amount: 100, txId: 'MISSING_DEBT_TX' }]
  });
  assert.ok(DB.validate(s2, { strict: true }).some(e => e.includes('MISSING_DEBT_TX')), 'باید خطای txId گم‌شده بدهی بدهد');
});

test('P9-5: DB.storageStats تمام کلیدهای capital-manager* در localStorage را جمع می‌زند', () => {
  const { DB, _store } = makeSandbox();
  _store['capital-manager-v1'] = 'a'.repeat(100);
  _store['capital-manager-autosnap'] = 'b'.repeat(250);
  _store['unrelated-key'] = 'c'.repeat(1000);
  const st = DB.storageStats();
  assert.strictEqual(st.keys, 2);
  assert.strictEqual(st.bytes, ('capital-manager-v1'.length + 100 + 'capital-manager-autosnap'.length + 250) * 2);
});

test('P9-6: DB.convertCurrencyUnit تبدیل تومان→ریال (×10) و ریال→تومان (÷10 دقیق) و رد باقیمانده غیرمضرب ۱۰', () => {
  const { DB } = makeSandbox();
  const s = DB.empty();
  s.settings.unit = 'تومان';
  s.accounts.push({ id: 'a1', name: 'بانک', type: 'bank', opening: 1000, archived: false });
  s.transactions.push({ id: 't1', type: 'income', amount: 500, date: '2026-01-01', accountId: 'a1', title: 'تست', category: 'حقوق' });
  s.budgets = { 'خوراک': 200 };
  s.goals = [{ id: 'g1', title: 'سفر', target: 1000, saved: 300, createdAt: '2026-01-01T00:00:00.000Z' }];
  s.recurring = [{ id: 'r1', kind: 'expense', title: 'اجاره', amount: 400, period: 'monthly', accountId: 'a1', category: 'مسکن', nextDate: '2026-02-01' }];
  s.assets = [{ id: 'as1', title: 'لپ‌تاپ', type: 'equipment', initial: 700, current: 800, date: '2026-01-01' }];
  s.debts = [{ id: 'd1', dir: 'pay', party: 'سارا', total: 250, due: '2026-03-01', payments: [{ id: 'p1', date: '2026-02-01', amount: 50, txId: 't1' }] }];

  DB.convertCurrencyUnit(s, 'تومان', 'ریال');
  assert.strictEqual(s.settings.unit, 'ریال');
  assert.strictEqual(s.accounts[0].opening, 10000);
  assert.strictEqual(s.transactions[0].amount, 5000);
  assert.strictEqual(s.budgets['خوراک'], 2000);
  assert.strictEqual(s.goals[0].target, 10000);
  assert.strictEqual(s.goals[0].saved, 3000);
  assert.strictEqual(s.recurring[0].amount, 4000);
  assert.strictEqual(s.assets[0].initial, 7000); assert.strictEqual(s.assets[0].current, 8000);
  assert.strictEqual(s.debts[0].total, 2500);
  assert.strictEqual(s.debts[0].payments[0].amount, 500);
  assert.ok(s.audit.some(e => e.action === 'currency_convert'));

  DB.convertCurrencyUnit(s, 'ریال', 'تومان');
  assert.strictEqual(s.accounts[0].opening, 1000);
  assert.strictEqual(s.transactions[0].amount, 500);

  s.settings.unit = 'ریال';
  s.transactions[0].amount = 505;
  assert.throws(() => DB.convertCurrencyUnit(s, 'ریال', 'تومان'), /بدون از دست رفتن رقم/);
  assert.strictEqual(s.transactions[0].amount, 505);
});

test('P9-7: گزارش‌های contract و party فیلتر تاریخ F.from/F.to را رعایت می‌کنند', () => {
  const { DB, Rep } = makeSandbox();
  const s = DB.empty();
  s.accounts.push({ id: 'a1', name: 'بانک', type: 'bank', opening: 0, archived: false });
  s.contracts.push(
    { id: 'cold1', direction: 'receive', title: 'قدیمی', party: 'الف', total: 100, profit: 0, prepay: 0, startDate: '2025-01-10', period: 'monthly', count: 1, installments: [] },
    { id: 'cnew1', direction: 'receive', title: 'جدید', party: 'ب', total: 200, profit: 0, prepay: 0, startDate: '2026-06-10', period: 'monthly', count: 1, installments: [] }
  );
  s.debts.push(
    { id: 'dold1', kind: 'pay', party: 'الف', total: 50, due: '2025-02-01', date: '2025-01-01', payments: [] },
    { id: 'dnew1', kind: 'pay', party: 'ب', total: 75, due: '2026-07-01', date: '2026-06-01', payments: [] }
  );
  DB.replace(s);
  const rContract = Rep.run('contract', { from: '2026-01-01', to: '2026-12-31' });
  assert.strictEqual(rContract.rows.length, 1);
  assert.ok(String(rContract.rows[0][0]).includes('جدید'));

  const rParty = Rep.run('party', { from: '2026-01-01', to: '2026-12-31' });
  assert.strictEqual(rParty.rows.length, 1);
  assert.strictEqual(rParty.rows[0][0], 'ب');
});

test('P9-8: سخت‌سازی backup.js (chunked Base64 و محدودیت alg/iterations/salt/iv در decryptText)', () => {
  const bkSrc = read('js/backup.js');
  assert.ok(bkSrc.includes('step = 0x8000'), 'Base64 باید chunked باشد');
  assert.ok(bkSrc.includes("alg !== 'AES-GCM-PBKDF2'"), 'باید alg را اعتبارسنجی کند');
  assert.ok(bkSrc.includes('iters < 100000') && bkSrc.includes('iters > 1000000'), 'باید محدوده iters را بررسی کند');
  assert.ok(bkSrc.includes('salt.length < 16'), 'باید حداقل طول salt را بررسی کند');
  assert.ok(bkSrc.includes('iv.length !== 12'), 'باید طول دقیق iv=12 را بررسی کند');
});

console.log('\nنتیجه P9 (v25): ' + pass + ' موفق، ' + fail + ' ناموفق');
process.exit(fail ? 1 : 0);
