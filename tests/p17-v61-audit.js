/* تست‌های رگرسیون نسخه v65 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

(async () => {
  let pass = 0, fail = 0;
  async function test(name, fn) {
    try { await fn(); pass++; console.log('✓', name); }
    catch (e) { fail++; console.error('✗', name, '—', e.message); }
  }

  await test('database.js از IDBStore.putWithRev و پرچم idbOnly استفاده می‌کند', () => {
    const db = read('js/database.js');
    assert.ok(db.includes('IDBStore.putWithRev('));
    assert.ok(db.includes('let idbOnly = false;'));
    assert.ok(db.includes("storageHealth.mode === 'degraded'"));
    assert.ok(db.includes("'IndexedDB-only'"));
    assert.ok(db.includes('storageHealth.lastPersistedAt'));
  });

  await test('boot.js در میانبر Ctrl+K ابتدا #search را هدف می‌گیرد', () => {
    const boot = read('js/boot.js');
    assert.ok(boot.includes("document.querySelector('#search')"));
  });

  await test('js/esm/vault.mjs متدهای unlock و refresh را export می‌کند', async () => {
    const { createVault } = await import('../js/esm/vault.mjs');
    const mem = new Map();
    const ls = { getItem: k => mem.get(k) || null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) };
    const v = createVault(ls);
    assert.strictEqual(typeof v.unlock, 'function');
    assert.strictEqual(typeof v.refresh, 'function');
  });

  await test('views.js حالت storageMode و نمودار روند ارزش دارایی را نمایش می‌دهد', () => {
    const views = read('js/views.js');
    assert.ok(views.includes('DB.storageMode()'));
    assert.ok(views.includes('Charts.line(a.history.map'));
  });

  await test('نسخه sw.js برابر v65.2.3 و package.json برابر 65.2.3 است', () => {
    assert.ok(read('sw.js').includes("CACHE_PREFIX + 'v65.2.3'"));
    assert.ok(read('package.json').includes('"version": "65.2.3"'));
  });

  console.log(`\nنتیجه p17-v65-audit: ${pass} موفق، ${fail} ناموفق`);
  if (fail > 0) process.exit(1);
})();
