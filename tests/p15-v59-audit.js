/* تست‌های رگرسیون نسخه v65 (پوشش ویژگی‌های v57-v65) */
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
    atob: s => Buffer.from(s, 'binary').toString('base64'),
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
  ['js/calculations.js', 'js/database.js', 'js/accounts.js', 'js/capital.js', 'js/savings.js'].forEach(f =>
    vm.runInContext(read(f), sandbox, { filename: f })
  );
  return vm.runInContext('({ DB, Calc, Accounts, Capital, Savings })', sandbox);
}

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('✓', name); }
  catch (e) { fail++; console.error('✗', name, '—', e.message); }
}

const { DB, Calc } = makeSandbox();

test('DB.validate تاریخچه نامعتبر دارایی (asset.history) را رد می‌کند', () => {
  const base = DB.empty();
  base.assets.push({ id: 'as1', title: 'طلا', type: 'gold', initial: 100, current: 100, history: 'not-an-array' });
  assert.ok(DB.validate(base, { strict: true }).some(e => e.includes('آرایه')));

  const badVal = DB.empty();
  badVal.assets.push({ id: 'as2', title: 'طلا', type: 'gold', initial: 100, current: 100, history: [{ date: Calc.todayIso(), value: -5 }] });
  assert.ok(DB.validate(badVal, { strict: true }).some(e => e.includes('تاریخچه ارزش دارایی')));
});

test('DB.validate فیلدهای deletedGoalId، deletedGoalTitle و goal.archived را بررسی می‌کند', () => {
  const d = DB.empty();
  d.accounts.push({ id: 'a1', name: 'بانک', type: 'bank', opening: 0, archived: false });
  d.transactions.push({ id: 't1', type: 'withdraw', title: 'x', amount: 100, date: Calc.todayIso(), accountId: 'a1', deletedGoalId: 'bad id!', deletedGoalTitle: 123 });
  d.goals.push({ id: 'g1', title: 'هدف', target: 1000, saved: 0, archived: 'yes' });
  const errs = DB.validate(d, { strict: true });
  assert.ok(errs.some(e => e.includes('هدف حذف‌شده')));
  assert.ok(errs.some(e => e.includes('آرشیو هدف')));
});

test('views.js و actions.js تمام کنترل‌های جدید v57-v58 را متصل کرده‌اند', () => {
  const v = read('js/views.js');
  const a = read('js/actions.js');
  const b = read('js/boot.js');
  for (const k of ['archive-goal', 'unarchive-goal', 'dryrun-restore-file', 'dup-tx', 'partialHistorical', 'supportsAtomicLocks']) {
    assert.ok(v.includes(k), 'views.js missing: ' + k);
  }
  for (const k of ['archive-goal', 'unarchive-goal', 'dryrun-restore-file', 'dup-tx', 'تاریخ ارزش‌گذاری']) {
    assert.ok(a.includes(k), 'actions.js missing: ' + k);
  }
  assert.ok(b.includes("e.key.toLowerCase() === 'k'"), 'boot.js missing Ctrl+K shortcut');
});

test('سند نقشه راه معماری و نصب axe-core در CI موجود هستند', () => {
  assert.ok(fs.existsSync(path.join(ROOT, 'docs/ARCHITECTURE-ROADMAP.md')));
  assert.ok(read('.github/workflows/ci.yml').includes('@axe-core/playwright'));
});

test('نسخه sw.js برابر v65 است', () => {
  assert.ok(read('sw.js').includes("CACHE_PREFIX + 'v65.2.2'"));
});

console.log(`\nنتیجه p15-v65-audit: ${pass} موفق، ${fail} ناموفق`);
if (fail > 0) process.exit(1);
