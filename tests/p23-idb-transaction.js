/* آزمون قرارداد تراکنش واقعی IndexedDB با شبیه‌ساز transactional deterministic. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

function makeIndexedDB(options = {}) {
  const data = new Map();
  let dbCreated = false;
  class FakeTransaction {
    constructor() { this.pending = 0; this.aborted = false; this.completed = false; this.error = null; this.staged = new Map(); }
    objectStore() {
      const tx = this;
      return {
        get(key) {
          const req = { result: undefined, error: null };
          tx.pending++;
          setTimeout(() => {
            if (tx.aborted) return;
            req.result = data.has(key) ? data.get(key) : undefined;
            if (typeof req.onsuccess === 'function') req.onsuccess();
            tx._requestDone();
          }, 0);
          return req;
        },
        put(value, key) {
          if (options.abortOnPut) {
            tx.error = new Error('injected transaction abort');
            tx.abort();
            return {};
          }
          tx.pending++;
          tx.staged.set(key, value);
          setTimeout(() => { if (!tx.aborted) tx._requestDone(); }, 0);
          return {};
        }
      };
    }
    _requestDone() {
      this.pending--;
      if (this.pending === 0 && !this.aborted) {
        setTimeout(() => {
          if (this.pending !== 0 || this.aborted || this.completed) return;
          this.staged.forEach((value, key) => data.set(key, value));
          this.completed = true;
          if (typeof this.oncomplete === 'function') this.oncomplete();
        }, 0);
      }
    }
    abort() {
      if (this.aborted || this.completed) return;
      this.aborted = true;
      setTimeout(() => { if (typeof this.onabort === 'function') this.onabort(); }, 0);
    }
  }
  class FakeDB {
    constructor() { this.objectStoreNames = { contains: name => name === 'kv' && dbCreated }; }
    createObjectStore() { dbCreated = true; }
    transaction() {
      const tx = new FakeTransaction();
      this.lastTransaction = tx;
      return tx;
    }
  }
  const database = new FakeDB();
  const idb = {
    open() {
      const req = {};
      setTimeout(() => {
        if (options.blocked) {
          if (typeof req.onblocked === 'function') req.onblocked();
          return;
        }
        req.result = database;
        if (!dbCreated && typeof req.onupgradeneeded === 'function') req.onupgradeneeded.call(req, {});
        if (typeof req.onsuccess === 'function') req.onsuccess();
      }, 0);
      return req;
    }
  };
  return { idb, data, database };
}

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log('✓', name); }
  catch (e) { fail++; console.error('✗', name, '—', e && e.message || e); }
}

(async () => {
  await test('payload و revision در یک transaction نوشته می‌شوند و Promise پس از oncomplete resolve می‌شود', async () => {
    const fake = makeIndexedDB();
    const sandbox = { indexedDB: fake.idb, Promise, Error, Number, Math, String, Object, setTimeout, clearTimeout };
    vm.createContext(sandbox);
    vm.runInContext(read('js/storage-idb.js'), sandbox);
    const IDBStore = vm.runInContext('IDBStore', sandbox);
    const result = await IDBStore.putWithRev('main', JSON.stringify({ rev: 1 }), 'main:rev', 0, 1);
    assert.deepStrictEqual({ ...result }, { ok: true, rev: 1 });
    assert.strictEqual(fake.data.get('main:rev'), 1);
    assert.strictEqual(JSON.parse(fake.data.get('main')).rev, 1);
    assert.strictEqual(fake.database.lastTransaction.completed, true);
  });

  await test('revision قدیمی در همان transaction به conflict تبدیل می‌شود و payload قبلی حفظ می‌شود', async () => {
    const fake = makeIndexedDB();
    fake.data.set('main:rev', 5);
    fake.data.set('main', JSON.stringify({ rev: 5, marker: 'newer' }));
    const sandbox = { indexedDB: fake.idb, Promise, Error, Number, Math, String, Object, setTimeout, clearTimeout };
    vm.createContext(sandbox);
    vm.runInContext(read('js/storage-idb.js'), sandbox);
    const IDBStore = vm.runInContext('IDBStore', sandbox);
    const result = await IDBStore.putWithRev('main', JSON.stringify({ rev: 2, marker: 'stale' }), 'main:rev', 1, 2);
    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.conflict, true);
    assert.strictEqual(result.actualRev, 5);
    assert.strictEqual(JSON.parse(fake.data.get('main')).marker, 'newer');
    assert.strictEqual(fake.data.get('main:rev'), 5);
  });

  await test('abort در میانهٔ نوشتن reject می‌شود و هیچ‌کدام از کلیدها partial-write نمی‌شوند', async () => {
    const fake = makeIndexedDB({ abortOnPut: true });
    const sandbox = { indexedDB: fake.idb, Promise, Error, Number, Math, String, Object, setTimeout, clearTimeout };
    vm.createContext(sandbox);
    vm.runInContext(read('js/storage-idb.js'), sandbox);
    const IDBStore = vm.runInContext('IDBStore', sandbox);
    await assert.rejects(IDBStore.putWithRev('main', JSON.stringify({ rev: 1 }), 'main:rev', 0, 1), /injected transaction abort/);
    assert.strictEqual(fake.data.has('main'), false);
    assert.strictEqual(fake.data.has('main:rev'), false);
  });

  await test('get فقط پس از تکمیل transaction مقدار را برمی‌گرداند', async () => {
    const fake = makeIndexedDB();
    fake.data.set('sample', 'stored');
    const sandbox = { indexedDB: fake.idb, Promise, Error, Number, Math, String, Object, setTimeout, clearTimeout };
    vm.createContext(sandbox);
    vm.runInContext(read('js/storage-idb.js'), sandbox);
    const IDBStore = vm.runInContext('IDBStore', sandbox);
    assert.strictEqual(await IDBStore.get('sample'), 'stored');
    assert.strictEqual(fake.database.lastTransaction.completed, true);
  });


  await test('دادهٔ commitشده پس از ساخت adapter جدید (شبیه reload) قابل بازیابی است', async () => {
    const fake = makeIndexedDB();
    const first = { indexedDB: fake.idb, Promise, Error, Number, Math, String, Object, setTimeout, clearTimeout };
    vm.createContext(first);
    vm.runInContext(read('js/storage-idb.js'), first);
    const store1 = vm.runInContext('IDBStore', first);
    await store1.putWithRev('main', JSON.stringify({ rev: 1, stable: true }), 'main:rev', 0, 1);
    const second = { indexedDB: fake.idb, Promise, Error, Number, Math, String, Object, setTimeout, clearTimeout };
    vm.createContext(second);
    vm.runInContext(read('js/storage-idb.js'), second);
    const store2 = vm.runInContext('IDBStore', second);
    const recovered = JSON.parse(await store2.get('main'));
    assert.deepStrictEqual({ ...recovered }, { rev: 1, stable: true });
    assert.strictEqual(await store2.get('main:rev'), 1);
  });

  await test('open مسدودشده در IndexedDB به‌صورت reject به فراخواننده منتقل می‌شود', async () => {
    const fake = makeIndexedDB({ blocked: true });
    const sandbox = { indexedDB: fake.idb, Promise, Error, Number, Math, String, Object, setTimeout, clearTimeout };
    vm.createContext(sandbox);
    vm.runInContext(read('js/storage-idb.js'), sandbox);
    const IDBStore = vm.runInContext('IDBStore', sandbox);
    await assert.rejects(IDBStore.open(), /مسدود/);
  });

  console.log(`\nنتیجه p23-idb-transaction: ${pass} موفق، ${fail} ناموفق`);
  if (fail) process.exit(1);
})();
