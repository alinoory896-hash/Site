/* تست‌های ES Modules و IndexedDB اصلی (نسخه v65) */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

function makeMockIDB() {
  const data = new Map();
  return {
    data,
    open() {
      const req = {};
      setImmediate(() => {
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => {},
          transaction: () => {
            const tx = { oncomplete: null, onerror: null, onabort: null };
            let aborted = false;
            tx.abort = () => { aborted = true; setImmediate(() => tx.onabort && tx.onabort()); };
            tx.objectStore = () => ({
              get: k => {
                const r = {};
                setImmediate(() => { r.result = data.has(k) ? data.get(k) : undefined; if (r.onsuccess) r.onsuccess(); });
                return r;
              },
              put: (v, k) => { if (!aborted) data.set(k, v); },
              delete: k => { if (!aborted) data.delete(k); }
            });
            setTimeout(() => { if (!aborted && tx.oncomplete) tx.oncomplete(); }, 0);
            return tx;
          }
        };
        req.result = db;
        if (req.onsuccess) req.onsuccess();
      });
      return req;
    }
  };
}

(async () => {
  let pass = 0, fail = 0;
  async function test(name, fn) {
    try { await fn(); pass++; console.log('✓', name); }
    catch (e) { fail++; console.error('✗', name, '—', e.message); }
  }

  await test('ES Modules از js/esm/index.mjs به‌صورت بومی import می‌شوند', async () => {
    const esm = await import('../js/esm/index.mjs');
    assert.strictEqual(esm.SCHEMA_VERSION, 3);
    assert.ok(esm.validIso('2026-12-25'));
    assert.strictEqual(esm.validIso('2026-02-30'), false);
    assert.ok(esm.idOk('acc_1-ok'));
    assert.strictEqual(esm.idOk('bad id!'), false);
    assert.strictEqual(typeof esm.createVault, 'function');
    assert.strictEqual(typeof esm.IDBPrimary.putWithRev, 'function');
  });

  await test('IDBPrimary.putWithRev تعارض revision را به‌صورت اتمیک رد می‌کند', async () => {
    const { createIDBPrimary } = await import('../js/esm/idb-primary.mjs');
    const mockIdb = makeMockIDB();
    const idb = createIDBPrimary(mockIdb);
    assert.strictEqual(idb.mode(), 'idb-primary');
    const r1 = await idb.putWithRev('k', '{"rev":1}', 'k:rev', 0, 1);
    assert.strictEqual(r1.ok, true);
    assert.strictEqual(r1.rev, 1);
    const r2 = await idb.putWithRev('k', '{"rev":1-stale}', 'k:rev', 0, 1);
    assert.strictEqual(r2.ok, false);
    assert.strictEqual(r2.conflict, true);
    assert.strictEqual(r2.actualRev, 1);
  });

  await test('DB.commit در خطای QuotaExceededError فقط پس از تأیید تراکنش IndexedDB موفق اعلام می‌شود', async () => {
    const mockIdb = makeMockIDB();
    const ls = {
      getItem: () => null,
      setItem: k => {
        if (k === 'capital-manager-v1') throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' });
      },
      removeItem: () => {}
    };
    const sandbox = {
      console, Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp, Error, Map, Set, Promise, BigInt, Uint8Array, TextEncoder, TextDecoder,
      indexedDB: mockIdb,
      localStorage: ls,
      navigator: {},
      setTimeout, clearTimeout, setInterval, clearInterval
    };
    vm.createContext(sandbox);
    vm.runInContext(read('js/calculations.js'), sandbox);
    vm.runInContext(read('js/storage-idb.js'), sandbox);
    vm.runInContext(read('js/database.js'), sandbox);
    const DB = vm.runInContext('DB', sandbox);
    assert.strictEqual(DB.storageMode(), 'degraded');
    await DB.commit(s => s.accounts.push({ id: 'a1', name: 'بانک IDB', type: 'bank', opening: 1000, archived: false }));
    assert.strictEqual(DB.get().accounts.length, 1);
    assert.strictEqual(DB.storageMode(), 'IndexedDB-only');
    assert.strictEqual(DB.storageHealth().lastPersistedRev, 1);
  });

  await test('نسخه sw.js برابر v65.2.3 و package.json برابر 65.2.3 است', () => {
    assert.ok(read('sw.js').includes("CACHE_PREFIX + 'v65.2.3'"));
    assert.ok(read('package.json').includes('"version": "65.2.3"'));
  });

  console.log(`\nنتیجه p16-v65-esm-idb: ${pass} موفق، ${fail} ناموفق`);
  if (fail > 0) process.exit(1);
})();
