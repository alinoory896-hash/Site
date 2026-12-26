/* مخزن IndexedDB تراکنشی برای داده‌های اصلی؛ نتیجهٔ نوشتن فقط پس از tx.oncomplete معتبر است. */
const IDBStore = (() => {
  const DB_NAME = 'capital-manager-idb';
  const DB_VERSION = 1;
  const STORE_NAME = 'kv';
  let openPromise = null;

  function isSupported() {
    try {
      return typeof indexedDB !== 'undefined' && indexedDB !== null && typeof indexedDB.open === 'function';
    } catch (_) { return false; }
  }

  function open() {
    if (!isSupported()) return Promise.reject(new Error('IndexedDB در این محیط پشتیبانی نمی‌شود'));
    if (openPromise) return openPromise;
    openPromise = new Promise((resolve, reject) => {
      let req;
      try {
        req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => { try { db.close(); } catch (_) {} openPromise = null; };
          resolve(db);
        };
        req.onerror = () => { openPromise = null; reject(req.error || new Error('خطا در باز کردن IndexedDB')); };
        req.onblocked = () => { openPromise = null; reject(new Error('باز کردن IndexedDB توسط تب دیگری مسدود شد')); };
      } catch (e) { openPromise = null; reject(e); }
    });
    return openPromise;
  }

  function get(key) {
    if (!isSupported()) return Promise.resolve(null);
    return open().then(db => new Promise((resolve, reject) => {
      let tx, value = null, requestDone = false, settled = false;
      const fail = error => { if (!settled) { settled = true; reject(error); } };
      try {
        tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => { value = req.result === undefined ? null : req.result; requestDone = true; };
        req.onerror = () => fail(req.error || new Error('خطا در خواندن از IndexedDB'));
        tx.oncomplete = () => {
          if (settled) return;
          if (!requestDone) return fail(new Error('تراکنش خواندن IndexedDB پیش از دریافت نتیجه کامل شد'));
          settled = true;
          resolve(value);
        };
        tx.onerror = () => fail(tx.error || new Error('خطا در تراکنش خواندن IndexedDB'));
        tx.onabort = () => fail(tx.error || new Error('خواندن از IndexedDB لغو شد'));
      } catch (e) { fail(e); }
    }));
  }

  function set(key, value) {
    if (!isSupported()) return Promise.resolve(false);
    return open().then(db => new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(value, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error || new Error('خطا در نوشتن روی IndexedDB'));
        tx.onabort = () => reject(tx.error || new Error('تراکنش IndexedDB لغو شد'));
      } catch (e) { reject(e); }
    })).catch(() => false);
  }

  function remove(key) {
    if (!isSupported()) return Promise.resolve(false);
    return open().then(db => new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error || new Error('خطا در حذف از IndexedDB'));
        tx.onabort = () => reject(tx.error || new Error('حذف از IndexedDB لغو شد'));
      } catch (e) { reject(e); }
    })).catch(() => false);
  }

  /* فهرست کلیدها برای ممیزی داده‌های حساس و مهاجرت Vault. */
  function keys() {
    if (!isSupported()) return Promise.resolve([]);
    return open().then(db => new Promise((resolve, reject) => {
      let tx;
      try {
        tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        if (typeof store.getAllKeys === 'function') {
          const req = store.getAllKeys();
          let result = [];
          req.onsuccess = () => { result = Array.from(req.result || []); };
          req.onerror = () => reject(req.error || new Error('خطا در فهرست کلیدهای IndexedDB'));
          tx.oncomplete = () => resolve(result);
        } else {
          const result = [];
          const req = store.openKeyCursor();
          req.onsuccess = () => {
            const cursor = req.result;
            if (cursor) { result.push(cursor.key); cursor.continue(); }
          };
          req.onerror = () => reject(req.error || new Error('خطا در فهرست کلیدهای IndexedDB'));
          tx.oncomplete = () => resolve(result);
        }
        tx.onerror = () => reject(tx.error || new Error('خطا در تراکنش فهرست IndexedDB'));
        tx.onabort = () => reject(tx.error || new Error('فهرست کلیدهای IndexedDB لغو شد'));
      } catch (e) { reject(e); }
    }));
  }

  /* جایگزینی و حذف گروهی در یک تراکنش؛ برای مهاجرت امنیتی partial write مجاز نیست. */
  function replaceMany(entries = [], removeKeys = []) {
    if (!isSupported()) return Promise.reject(new Error('IndexedDB برای جایگزینی گروهی در دسترس نیست'));
    if (!Array.isArray(entries) || !Array.isArray(removeKeys)) return Promise.reject(new TypeError('ساختار ورودی replaceMany نامعتبر است'));
    const normalized = entries.map(entry => {
      if (!entry || !Object.prototype.hasOwnProperty.call(entry, 'key') || !Object.prototype.hasOwnProperty.call(entry, 'value')) {
        throw new TypeError('هر ورودی replaceMany باید key و value داشته باشد');
      }
      return { key: entry.key, value: entry.value };
    });
    const putKeys = new Set(normalized.map(entry => entry.key));
    const deletes = [...new Set(removeKeys)].filter(key => !putKeys.has(key));
    return open().then(db => new Promise((resolve, reject) => {
      let tx;
      try {
        tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        deletes.forEach(key => store.delete(key));
        normalized.forEach(entry => store.put(entry.value, entry.key));
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error || new Error('خطا در جایگزینی گروهی IndexedDB'));
        tx.onabort = () => reject(tx.error || new Error('جایگزینی گروهی IndexedDB لغو شد'));
      } catch (e) { try { if (tx) tx.abort(); } catch (_) {} reject(e); }
    }));
  }

  async function estimate() {
    try {
      if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.estimate === 'function') {
        const est = await navigator.storage.estimate();
        return { usage: est.usage || 0, quota: est.quota || 0 };
      }
    } catch (_) {}
    return null;
  }

  function mode() { return isSupported() ? 'indexeddb-available' : 'unavailable'; }

  /* کنترل revision و نوشتن payload در یک transaction اتمیک انجام می‌شود. */
  function putWithRev(key, value, revKey, expectedRev, nextRev) {
    if (!isSupported()) return Promise.resolve({ ok: false, reason: 'unsupported' });
    if (!Number.isSafeInteger(expectedRev) || expectedRev < 0 || !Number.isSafeInteger(nextRev) || nextRev !== expectedRev + 1) {
      return Promise.reject(new Error('مقادیر revision برای IndexedDB نامعتبر است'));
    }
    return open().then(db => new Promise((resolve, reject) => {
      let tx, conflict = null, settled = false;
      const finishResolve = result => { if (!settled) { settled = true; resolve(result); } };
      const finishReject = error => { if (!settled) { settled = true; reject(error); } };
      try {
        tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const revReq = store.get(revKey);
        const valueReq = store.get(key);
        let revReady = false, valueReady = false, currentRev = 0, currentPayloadRev = 0;
        const maybeWrite = () => {
          if (!revReady || !valueReady || conflict !== null) return;
          const current = Math.max(Number.isSafeInteger(currentRev) && currentRev >= 0 ? currentRev : 0, currentPayloadRev);
          if (current > expectedRev) {
            conflict = current;
            try { tx.abort(); } catch (_) { finishResolve({ ok: false, conflict: true, actualRev: current }); }
            return;
          }
          try {
            store.put(value, key);
            store.put(nextRev, revKey);
          } catch (e) {
            try { tx.abort(); } catch (_) { finishReject(e); }
          }
        };
        revReq.onsuccess = () => { currentRev = revReq.result; revReady = true; maybeWrite(); };
        valueReq.onsuccess = () => {
          const old = valueReq.result;
          currentPayloadRev = old && Number.isSafeInteger(old.rev) && old.rev >= 0 ? old.rev : 0;
          valueReady = true;
          maybeWrite();
        };
        revReq.onerror = () => { try { tx.abort(); } catch (_) { finishReject(revReq.error || new Error('خطا در خواندن revision')); } };
        valueReq.onerror = () => { try { tx.abort(); } catch (_) { finishReject(valueReq.error || new Error('خطا در خواندن داده فعلی')); } };
        tx.oncomplete = () => finishResolve({ ok: true, rev: nextRev });
        tx.onabort = () => {
          if (conflict !== null) finishResolve({ ok: false, conflict: true, actualRev: conflict });
          else finishReject(tx.error || new Error('تراکنش IndexedDB لغو شد'));
        };
        tx.onerror = () => { /* نتیجه نهایی در onabort بررسی می‌شود تا دو بار settle نشود. */ };
      } catch (e) { finishReject(e); }
    }));
  }

  function resetForTests() { openPromise = null; }

  return { DB_NAME, DB_VERSION, STORE_NAME, isSupported, mode, open, get, set, putWithRev, remove, keys, replaceMany, estimate, resetForTests };
})();
