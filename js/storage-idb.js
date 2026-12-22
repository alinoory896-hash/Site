/* لایه ذخیره‌سازی کمکی IndexedDB (بدون وابستگی خارجی) برای عبور از سقف ۵MB حافظه localStorage
   معماری: حافظه همگام DB.get() / commitWithLock() حفظ می‌شود و این ماژول آینه‌سازی و بازیابی نسخه جدیدتر را فراهم می‌کند. */
const IDBStore = (() => {
  const DB_NAME = 'capital-manager-idb';
  const DB_VERSION = 1;
  const STORE_NAME = 'kv';
  let openPromise = null;

  function isSupported() {
    try {
      return typeof indexedDB !== 'undefined' && indexedDB !== null && typeof indexedDB.open === 'function';
    } catch (_) {
      return false;
    }
  }

  function open() {
    if (!isSupported()) return Promise.reject(new Error('IndexedDB در این محیط پشتیبانی نمی‌شود'));
    if (openPromise) return openPromise;
    openPromise = new Promise((resolve, reject) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => {
          openPromise = null;
          reject(req.error || new Error('خطا در باز کردن IndexedDB'));
        };
        req.onblocked = () => {
          openPromise = null;
          reject(new Error('باز کردن IndexedDB توسط تب دیگری مسدود شد'));
        };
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
      } catch (e) {
        reject(e);
      }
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
      } catch (e) {
        reject(e);
      }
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
      } catch (e) {
        reject(e);
      }
    })).catch(() => false);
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

  function resetForTests() {
    openPromise = null;
  }

  return { DB_NAME, DB_VERSION, STORE_NAME, isSupported, open, get, set, remove, estimate, resetForTests };
})();
