require('./_appsrc');
/* تست‌های رفتاری لایه ذخیره‌سازی IndexedDB در نسخه v35 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

let pass = 0, fail = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log('✓', name);
    pass++;
  } catch (e) {
    console.error('✗', name, '—', e.message);
    fail++;
  }
}

function makeFakeIndexedDB() {
  const stores = new Map();
  return {
    _stores: stores,
    open(name) {
      const req = {
        result: null, error: null,
        onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null
      };
      setImmediate(() => {
        if (!stores.has(name)) stores.set(name, new Map());
        const data = stores.get(name);
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => {},
          transaction: () => {
            const tx = { oncomplete: null, onerror: null, onabort: null };
            const store = {
              get: k => {
                const r = { result: data.get(k), onsuccess: null, onerror: null };
                setImmediate(() => r.onsuccess && r.onsuccess());
                return r;
              },
              put: (v, k) => {
                data.set(k, v);
                setImmediate(() => tx.oncomplete && tx.oncomplete());
              },
              delete: k => {
                data.delete(k);
                setImmediate(() => tx.oncomplete && tx.oncomplete());
              }
            };
            tx.objectStore = () => store;
            return tx;
          }
        };
        req.result = db;
        if (req.onupgradeneeded) req.onupgradeneeded();
        if (req.onsuccess) req.onsuccess();
      });
      return req;
    }
  };
}

function makeSandbox(withIDB = true) {
  const lsStore = {};
  const fakeIDB = withIDB ? makeFakeIndexedDB() : undefined;
  const ctx = {
    console, Date, Math, JSON, Object, Array, Number, String, Set, Map, RegExp, Error,
    Promise, isNaN, parseInt, parseFloat, encodeURIComponent, decodeURIComponent,
    setTimeout, clearTimeout, setImmediate,
    indexedDB: fakeIDB,
    localStorage: {
      get length() { return Object.keys(lsStore).length; },
      key: i => Object.keys(lsStore)[i] ?? null,
      getItem: k => (k in lsStore ? lsStore[k] : null),
      setItem: (k, v) => { lsStore[k] = String(v); },
      removeItem: k => { delete lsStore[k]; }
    },
    window: { addEventListener: () => {} },
    navigator: {}
  };
  vm.createContext(ctx);
  for (const f of ['js/calculations.js', 'js/storage-idb.js', 'js/database.js']) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  const mods = vm.runInContext('({ IDBStore, DB })', ctx);
  mods._ls = lsStore;
  mods._idb = fakeIDB;
  return mods;
}

(async () => {
  await test('P10-1: بدون IndexedDB به شکل امن به localStorage (mode: ls) برمی‌گردد', async () => {
    const { IDBStore, DB } = makeSandbox(false);
    assert.strictEqual(IDBStore.isSupported(), false);
    assert.strictEqual(DB.getStorageMode(), 'ls');
    assert.strictEqual(DB.storageMode(), 'localStorage-primary');
    assert.strictEqual(DB.storageStats().idbSupported, false);
    assert.strictEqual(DB.storageStats().mode, 'ls');
    assert.strictEqual(await IDBStore.get('k'), null);
    assert.strictEqual(await IDBStore.set('k', 'v'), false);
  });

  await test('P10-2: IDBStore عملیات set/get/remove را درست انجام می‌دهد', async () => {
    const { IDBStore } = makeSandbox(true);
    assert.strictEqual(IDBStore.isSupported(), true);
    assert.strictEqual(await IDBStore.set('test-key', '{"ok":true}'), true);
    assert.strictEqual(await IDBStore.get('test-key'), '{"ok":true}');
    assert.strictEqual(await IDBStore.remove('test-key'), true);
    assert.strictEqual(await IDBStore.get('test-key'), null);
  });

  await test('P10-3: هر commitWithLock داده را خودکار در IndexedDB آینه می‌کند', async () => {
    const { DB, IDBStore } = makeSandbox(true);
    await DB.commitWithLock(s => {
      s.accounts.push({ id: 'a1', name: 'بانک تست', type: 'bank', opening: 500000, archived: false });
    });
    await new Promise(r => setTimeout(r, 30));
    const mirrored = await IDBStore.get(DB.KEY);
    assert.ok(mirrored, 'داده باید در IndexedDB ذخیره شده باشد');
    const parsed = JSON.parse(mirrored);
    assert.strictEqual(parsed.accounts.length, 1);
    assert.strictEqual(parsed.accounts[0].name, 'بانک تست');
    assert.strictEqual(DB.storageStats().mode, 'idb+ls');
  });

  await test('P10-4: restoreFromIDBIfNewer نسخه جدیدتر IndexedDB را هنگام خالی/قدیمی بودن localStorage بازیابی می‌کند', async () => {
    const { DB, IDBStore } = makeSandbox(true);
    const newer = DB.empty();
    newer.rev = 42;
    newer.accounts.push({ id: 'a99', name: 'بانک بازیابی‌شده', type: 'bank', opening: 123456, archived: false });
    await IDBStore.set(DB.KEY, JSON.stringify(newer));

    const updated = await DB.restoreFromIDBIfNewer();
    assert.strictEqual(updated, true);
    assert.strictEqual(DB.get().rev, 42);
    assert.strictEqual(DB.get().accounts[0].name, 'بانک بازیابی‌شده');

    // اگر rev یکسان باشد نباید دوباره بازیابی کند
    const updatedAgain = await DB.restoreFromIDBIfNewer();
    assert.strictEqual(updatedAgain, false);
  });

  await test('P10-5: saveAutoSnapshot در IndexedDB هم آینه می‌شود', async () => {
    const { DB, IDBStore } = makeSandbox(true);
    DB.saveAutoSnapshot(DB.get());
    await new Promise(r => setTimeout(r, 30));
    const snap = await IDBStore.get(DB.AUTOSNAP_KEY);
    assert.ok(snap && JSON.parse(snap).data);
  });

  await test('P10-6: index.html اسکریپت storage-idb.js را قبل از database.js بارگذاری می‌کند و sw.js نسخه v65.2.3 است', async () => {
    const html = read('index.html');
    const iIdb = html.indexOf('js/storage-idb.js');
    const iDb = html.indexOf('js/database.js');
    assert.ok(iIdb > -1 && iDb > -1 && iIdb < iDb, 'storage-idb.js باید قبل از database.js لود شود');
    const sw = read('sw.js');
    assert.ok(sw.includes("'./js/storage-idb.js'"), 'sw.js باید storage-idb.js را پیش‌بارگذاری کند');
    assert.match(sw, /CACHE_PREFIX \+ 'v65.2.3'/);
  });

  await test('P10-7: restoreFromIDBIfNewer پشت قفل PIN صفحه را رندر نمی‌کند و روی داده خراب writeLocked را دور نمی‌زند', async () => {
    const appSrc = read('js/app.js');
    assert.ok(appSrc.includes('!(getPinRecord() && !pinUnlocked)'), 'باید قبل از render وضعیت قفل PIN بررسی شود');
    const { DB, IDBStore, _ls } = makeSandbox(true);
    _ls[DB.KEY] = '{corrupt-json';
    const ctx2 = vm.createContext({
      console, Date, Math, JSON, Object, Array, Number, String, Set, Map, RegExp, Error,
      Promise, isNaN, parseInt, parseFloat, encodeURIComponent, decodeURIComponent,
      setTimeout, clearTimeout, setImmediate,
      indexedDB: makeFakeIndexedDB(),
      localStorage: {
        get length() { return Object.keys(_ls).length; },
        key: i => Object.keys(_ls)[i] ?? null,
        getItem: k => (k in _ls ? _ls[k] : null),
        setItem: (k, v) => { _ls[k] = String(v); },
        removeItem: k => { delete _ls[k]; }
      },
      window: { addEventListener: () => {} },
      navigator: {}
    });
    for (const f of ['js/calculations.js', 'js/storage-idb.js', 'js/database.js']) {
      vm.runInContext(read(f), ctx2, { filename: f });
    }
    const { DB: DB2, IDBStore: IDB2 } = vm.runInContext('({ DB, IDBStore })', ctx2);
    const newer = DB2.empty(); newer.rev = 99;
    await IDB2.set(DB2.KEY, JSON.stringify(newer));
    assert.strictEqual(DB2.recoveryInfo().writeLocked, true);
    assert.strictEqual(await DB2.restoreFromIDBIfNewer(), false, 'در حالت قفل داده خراب نباید به‌صورت خاموش جایگزین شود');
    assert.strictEqual(DB2.recoveryInfo().writeLocked, true);
  });

  console.log('\nنتیجه P10 (v35 IndexedDB): ' + pass + ' موفق، ' + fail + ' ناموفق');
  process.exit(fail ? 1 : 0);
})();
