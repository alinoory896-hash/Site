/* تست‌های رگرسیون اصلاحات نسخه v65 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto').webcrypto;

const ROOT = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

function makeSandbox() {
  const store = new Map();
  let lastCsv = '';
  const sandbox = {
    console: { log() {}, warn() {}, debug() {}, error() {} },
    Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp, Error, Map, Set, Promise, BigInt, Uint8Array, TextEncoder, TextDecoder, crypto,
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
    URL: { createObjectURL: blob => { lastCsv = blob._text || ''; return 'blob:test'; }, revokeObjectURL: () => {} },
    Blob: class Blob { constructor(parts) { this._text = parts.join(''); } },
    getLastCsv: () => lastCsv
  };
  vm.createContext(sandbox);
  for (const f of ['js/calculations.js', 'js/database.js', 'js/accounts.js', 'js/transactions.js', 'js/installments.js', 'js/debts.js', 'js/capital.js', 'js/savings.js', 'js/search.js', 'js/backup.js']) {
    vm.runInContext(read(f), sandbox, { filename: f });
  }
  return vm.runInContext('({ DB, Calc, Accounts, Tx, Search, Backup, getLastCsv })', sandbox);
}

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log('✓', name); }
  catch (e) { fail++; console.error('✗', name, '—', e.message); }
}

(async () => {
  const sb = makeSandbox();
  await sb.Accounts.add('حساب اصلی', 'bank', 5000000);
  const accId = sb.Accounts.all()[0].id;
  await sb.Tx.add({
    type: 'expense',
    title: 'خرید تجهیزات',
    amount: 300000,
    date: sb.Calc.todayIso(),
    accountId: accId,
    toAccountId: '',
    category: 'کار',
    ref: 'REF-1',
    tags: ['دفتر', 'فوری']
  });

  await test('Search.run تراکنش را بر اساس برچسب (tags) پیدا می‌کند', () => {
    const groups = sb.Search.run('فوری');
    assert.ok(groups.length > 0, 'باید حداقل یک گروه یافت شود');
    const exp = groups.find(g => g.title === 'هزینه‌ها');
    assert.ok(exp && exp.items.some(it => it.text.includes('خرید تجهیزات')), 'باید تراکنش با تگ «فوری» پیدا شود');
  });

  await test('Backup.exportCSV ستون برچسب‌ها و مقدار تگ‌ها را شامل می‌شود', () => {
    sb.Backup.exportCSV();
    const csv = sb.getLastCsv();
    assert.ok(csv.includes('برچسب‌ها'), 'سرآیند ستون برچسب‌ها در CSV موجود نیست');
    assert.ok(csv.includes('دفتر | فوری'), 'مقدار برچسب‌ها در CSV موجود نیست');
  });

  await test('database.js و فایل‌های js/esm فاقد catch (_) {} خاموش هستند', () => {
    for (const f of ['js/database.js', 'js/esm/idb-primary.mjs', 'js/esm/vault.mjs']) {
      const src = read(f);
      assert.ok(!/catch\s*\(_\)\s*\{\s*\}/.test(src), `${f} هنوز catch خاموش دارد`);
    }
  });

  await test('css/style.css دارای تعریف یکتای .tag و پشتیبانی prefers-color-scheme: dark است', () => {
    const css = read('css/style.css');
    const tagDefs = css.match(/(^|\n)\.tag\{/g) || [];
    assert.strictEqual(tagDefs.length, 1, `باید دقیقاً یک تعریف .tag وجود داشته باشد، اما ${tagDefs.length} یافت شد`);
    assert.ok(!css.includes('.tag,.txf-badge{'), 'قاعده تکراری .tag,.txf-badge باید حذف شده باشد');
    assert.ok(css.includes('@media(prefers-color-scheme:dark)'), 'پشتیبانی خودکار تم تیره سیستم‌عامل موجود نیست');
  });

  await test('قرارداد اعتبارسنجی js/database.js با js/esm/schema.mjs همخوان است', async () => {
    const schemaMod = await import('../js/esm/schema.mjs');
    assert.ok(typeof schemaMod.SCHEMA_VERSION === 'number' && schemaMod.SCHEMA_VERSION > 0);
    assert.strictEqual(schemaMod.SCHEMA_VERSION, sb.DB.SCHEMA_VERSION, 'نسخه اسکیما در ESM و کلاسیک باید برابر باشد');
  });

  await test('نسخه sw.js برابر v65.2.2 و package.json برابر 65.2.2 است', () => {
    assert.ok(read('sw.js').includes("CACHE_PREFIX + 'v65.2.2'"));
    assert.ok(read('package.json').includes('"version": "65.2.2"'));
  });

  console.log(`\nنتیجه p21-v65-audit: ${pass} موفق، ${fail} ناموفق`);
  if (fail > 0) process.exit(1);
})();
