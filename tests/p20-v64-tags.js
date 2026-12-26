/* تست‌های رگرسیون پشتیبانی سرتاسری برچسب‌ها (tags) — نسخه v65 */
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
  for (const f of ['js/calculations.js', 'js/database.js', 'js/accounts.js', 'js/transactions.js']) {
    vm.runInContext(read(f), sandbox, { filename: f });
  }
  return vm.runInContext('({ DB, Calc, Accounts, Tx })', sandbox);
}

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log('✓', name); }
  catch (e) { fail++; console.error('✗', name, '—', e.message); }
}

(async () => {
  const sb = makeSandbox();
  await sb.Accounts.add('حساب تست', 'bank', 1000000);
  const accId = sb.Accounts.all()[0].id;

  await test('Tx.cleanTags رشته‌های جداشده با ویرگول فارسی/انگلیسی را تمیز، یکتا و محدود می‌کند', () => {
    const res = sb.Tx.cleanTags(' ضروری ، پروژه, ضروری ;  خرید؛ ' + 'الف'.repeat(40));
    assert.strictEqual(res.length, 4);
    assert.strictEqual(res[0], 'ضروری');
    assert.strictEqual(res[1], 'پروژه');
    assert.strictEqual(res[2], 'خرید');
    assert.strictEqual(res[3].length, 32);

    const many = Array.from({ length: 15 }, (_, i) => `tag${i}`);
    assert.strictEqual(sb.Tx.cleanTags(many).length, 10);
  });

  await test('Tx.add و Tx.update برچسب‌ها را ذخیره و به‌روزرسانی می‌کنند', async () => {
    await sb.Tx.add({
      type: 'expense',
      title: 'خرید کتاب',
      amount: 250000,
      date: sb.Calc.todayIso(),
      accountId: accId,
      toAccountId: '',
      category: 'آموزش',
      ref: '',
      tags: 'آموزش، مهم, آموزش'
    });
    const tx = sb.DB.get().transactions[0];
    assert.deepStrictEqual(Array.from(tx.tags), ['آموزش', 'مهم']);

    await sb.Tx.update(tx.id, {
      type: 'expense',
      title: 'خرید کتاب',
      amount: 250000,
      date: sb.Calc.todayIso(),
      accountId: accId,
      toAccountId: '',
      category: 'آموزش',
      ref: '',
      tags: ['توسعه', 'مطالعه']
    });
    const updated = sb.DB.get().transactions[0];
    assert.deepStrictEqual(Array.from(updated.tags), ['توسعه', 'مطالعه']);
  });

  await test('DB.validate برچسب‌های نامعتبر (غیرآرایه، بیش از ۱۰ مورد، رشته خالی یا بلندتر از ۳۲ نویسه) را رد می‌کند', () => {
    const base = () => JSON.parse(JSON.stringify(sb.DB.get()));

    const s1 = base();
    s1.transactions[0].tags = 'not-an-array';
    assert.ok(sb.DB.validate(s1).length > 0, 'باید غیرآرایه رد شود');

    const s2 = base();
    s2.transactions[0].tags = Array.from({ length: 11 }, (_, i) => `t${i}`);
    assert.ok(sb.DB.validate(s2).length > 0, 'باید بیش از ۱۰ برچسب رد شود');

    const s3 = base();
    s3.transactions[0].tags = ['   '];
    assert.ok(sb.DB.validate(s3).length > 0, 'باید برچسب خالی رد شود');

    const s4 = base();
    s4.transactions[0].tags = ['x'.repeat(33)];
    assert.ok(sb.DB.validate(s4).length > 0, 'باید برچسب بلندتر از ۳۲ نویسه رد شود');
  });

  await test('فرم‌های views.js و هندلرهای actions.js به tags متصل هستند', () => {
    const views = read('js/views.js');
    const actions = read('js/actions.js');
    assert.ok(views.includes('name="tags"'), 'فیلد name="tags" در فرم ویرایش نیست');
    assert.ok(views.includes("name: 'tags'"), 'فیلد tags در ثبت سریع نیست');
    assert.ok(actions.includes("tags: v.tags || ''"), 'ارسال tags در ثبت/ویرایش نیست');
    assert.ok(actions.includes('tags: Array.isArray(t.tags)'), 'حفظ tags در dup-tx نیست');
  });

  await test('نسخه sw.js برابر v65.2.2 و package.json برابر 65.2.2 است', () => {
    assert.ok(read('sw.js').includes("CACHE_PREFIX + 'v65.2.2'"));
    assert.ok(read('package.json').includes('"version": "65.2.2"'));
  });

  console.log(`\nنتیجه p20-v65-tags: ${pass} موفق، ${fail} ناموفق`);
  if (fail > 0) process.exit(1);
})();
