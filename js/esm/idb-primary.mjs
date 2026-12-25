/* ماژول ES مستقل برای لایه مخزن اصلی IndexedDB با کنترل revision اتمیک */
export const DB_NAME = 'capital-manager-idb';
export const DB_VERSION = 1;
export const STORE_NAME = 'kv';

export function createIDBPrimary(idb = globalThis.indexedDB) {
  let openPromise = null;

  const isSupported = () => {
    try {
      return !!idb && typeof idb.open === 'function';
    } catch (_) {
      return false;
    }
  };

  const mode = () => (isSupported() ? 'idb-primary' : 'ls-fallback');

  function open() {
    if (!isSupported()) return Promise.reject(new Error('IndexedDB در این محیط پشتیبانی نمی‌شود'));
    if (openPromise) return openPromise;
    openPromise = new Promise((resolve, reject) => {
      try {
        const req = idb.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => { openPromise = null; reject(req.error || new Error('خطا در باز کردن IndexedDB')); };
        req.onblocked = () => { openPromise = null; reject(new Error('باز کردن IndexedDB توسط تب دیگری مسدود شد')); };
      } catch (e) {
        openPromise = null;
        reject(e);
      }
    });
    return openPromise;
  }

  function get(key) {
    if (!isSupported()) return Promise.resolve(null);
    return open().then(db => new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => resolve(req.result === undefined ? null : req.result);
        req.onerror = () => reject(req.error || new Error('خطا در خواندن از IndexedDB'));
      } catch (e) { reject(e); }
    })).catch(() => null);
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

  function putWithRev(key, value, revKey, expectedRev, nextRev) {
    if (!isSupported()) return Promise.resolve({ ok: false, reason: 'unsupported' });
    return open().then(db => new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const st = tx.objectStore(STORE_NAME);
        const r = st.get(revKey);
        let conflict = null;
        r.onsuccess = () => {
          const cur = Number.isSafeInteger(r.result) ? r.result : 0;
          if (cur > expectedRev) {
            conflict = cur;
            try { tx.abort(); } catch (e) { console.warn('[idb-primary.mjs] error:', e && e.message); }
            return;
          }
          st.put(value, key);
          st.put(nextRev, revKey);
        };
        r.onerror = () => reject(r.error || new Error('خطا در خواندن نسخه IndexedDB'));
        tx.oncomplete = () => resolve({ ok: true, rev: nextRev });
        tx.onabort = () => {
          if (conflict !== null) resolve({ ok: false, conflict: true, actualRev: conflict });
          else reject(tx.error || new Error('تراکنش IndexedDB لغو شد'));
        };
        tx.onerror = () => {
          if (conflict !== null) resolve({ ok: false, conflict: true, actualRev: conflict });
          else reject(tx.error || new Error('خطا در تراکنش IndexedDB'));
        };
      } catch (e) { reject(e); }
    }));
  }

  function remove(key) {
    if (!isSupported()) return Promise.resolve(false);
    return open().then(db => new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error || new Error('خطا در حذف از IndexedDB'));
      } catch (e) { reject(e); }
    })).catch(() => false);
  }

  async function estimate() {
    try {
      if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.estimate === 'function') {
        const est = await navigator.storage.estimate();
        return { usage: est.usage || 0, quota: est.quota || 0 };
      }
    } catch (e) { console.warn('[idb-primary.mjs] error:', e && e.message); }
    return null;
  }

  return { DB_NAME, DB_VERSION, STORE_NAME, isSupported, mode, open, get, set, putWithRev, remove, estimate };
}

export const IDBPrimary = createIDBPrimary();
