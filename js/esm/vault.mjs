/* ماژول ES مستقل برای رمزنگاری Vault (AES-GCM 256 + PBKDF2 310000) با rollback اتمیک */
export function createVault(storage = globalThis.localStorage, idbStore = null, cryptoApi = globalThis.crypto) {
  const TAG = 'E1:';
  const cache = new Map();
  let key = null;
  let salt = null;
  let pending = Promise.resolve();
  let failed = null;

  const b64 = u => {
    let s = '';
    for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768));
    return btoa(s);
  };
  const un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const sealed = v => !!v && v.startsWith(TAG);

  const derive = async (pw, s) => cryptoApi.subtle.deriveKey(
    { name: 'PBKDF2', salt: s, iterations: 310000, hash: 'SHA-256' },
    await cryptoApi.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']),
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );

  const seal = async (text, k = key, s = salt) => {
    const iv = cryptoApi.getRandomValues(new Uint8Array(12));
    const ct = await cryptoApi.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(text));
    return TAG + [b64(s), b64(iv), b64(new Uint8Array(ct))].join('.');
  };

  const open = async (raw, k = key) => {
    const [, iv, ct] = raw.slice(TAG.length).split('.');
    return new TextDecoder().decode(await cryptoApi.subtle.decrypt({ name: 'AES-GCM', iv: un64(iv) }, k, un64(ct)));
  };

  const get = k => {
    const raw = storage.getItem(k);
    return sealed(raw) ? (key && cache.has(k) ? cache.get(k) : null) : raw;
  };

  const set = (k, v) => {
    if (!key) {
      if (sealed(storage.getItem(k))) throw new Error('داده رمزنگاری شده است؛ ابتدا قفل را باز کنید');
      storage.setItem(k, v);
      return;
    }
    const hadPrev = cache.has(k);
    const prevVal = cache.get(k);
    cache.set(k, v);
    pending = pending.then(async () => {
      const box = await seal(v);
      storage.setItem(k, box);
      if (idbStore && idbStore.isSupported()) await idbStore.set(k, box);
    }).catch(e => {
      if (hadPrev) cache.set(k, prevVal);
      else cache.delete(k);
      failed = e;
    });
  };

  const refresh = async () => {
    if (!key) return;
    await pending;
    for (const k of [...cache.keys()]) {
      const raw = storage.getItem(k);
      if (!sealed(raw)) {
        if (raw !== null) { key = null; salt = null; cache.clear(); return; }
        cache.delete(k);
        continue;
      }
      try {
        cache.set(k, await open(raw));
      } catch (_) {
        key = null;
        salt = null;
        cache.clear();
        throw new Error('رمز داده تغییر کرده است');
      }
    }
  };

  const unlock = async (pw, keys) => {
    const raw = storage.getItem(keys[0]);
    if (!sealed(raw)) throw new Error('داده رمزنگاری‌شده یافت نشد');
    const s = un64(raw.slice(TAG.length).split('.')[0]);
    const k = await derive(pw, s);
    cache.set(keys[0], await open(raw, k));
    for (const n of keys.slice(1)) {
      const v = storage.getItem(n);
      if (sealed(v)) {
        try { cache.set(n, await open(v, k)); } catch (e) { console.warn('[vault.mjs] error:', e && e.message); }
      }
    }
    key = k;
    salt = s;
  };

  const flush = async () => {
    await pending;
    if (failed) {
      const e = failed;
      failed = null;
      await refresh();
      throw e;
    }
  };

  const enable = async (pw, keys) => {
    if (typeof pw !== 'string' || pw.length < 8) throw new Error('رمز باید حداقل ۸ کاراکتر باشد');
    const s = cryptoApi.getRandomValues(new Uint8Array(16));
    const k = await derive(pw, s);
    const ready = [];
    for (const n of keys) {
      const v = storage.getItem(n);
      if (v === null) continue;
      const box = await seal(v, k, s);
      if (await open(box, k) !== v) throw new Error('آزمون رمزنگاری ناموفق بود؛ چیزی تغییر نکرد');
      ready.push([n, v, box]);
    }
    if (!ready.some(r => r[0] === keys[0])) throw new Error('هنوز داده‌ای برای رمزنگاری وجود ندارد');
    const written = [];
    const prevCache = new Map(cache);
    try {
      for (const [n, v, box] of ready) {
        storage.setItem(n, box);
        written.push([n, v]);
        cache.set(n, v);
      }
      key = k;
      salt = s;
    } catch (e) {
      for (let i = written.length - 1; i >= 0; i--) {
        try { storage.setItem(written[i][0], written[i][1]); } catch (e) { console.warn('[vault.mjs] error:', e && e.message); }
      }
      cache.clear();
      prevCache.forEach((v, n) => cache.set(n, v));
      throw e;
    }
  };

  const disable = async (pw, keys) => {
    await flush();
    if (!key) return;
    if (pw !== null) await open(storage.getItem(keys[0]), await derive(pw, salt)).catch(() => { throw new Error('رمز نادرست است'); });
    const prevRaw = [];
    for (const [n] of cache) prevRaw.push([n, storage.getItem(n)]);
    const written = [];
    try {
      for (const [n, v] of cache) {
        storage.setItem(n, v);
        written.push(n);
      }
      key = null;
      salt = null;
      cache.clear();
    } catch (e) {
      for (const [n, oldRaw] of prevRaw) {
        if (!written.includes(n)) continue;
        try {
          if (oldRaw === null) storage.removeItem(n);
          else storage.setItem(n, oldRaw);
        } catch (e) { console.warn('[vault.mjs] error:', e && e.message); }
      }
      throw e;
    }
  };

  return {
    get, set, refresh, flush, unlock, enable, disable,
    active: () => !!key,
    locked: k => !key && sealed(storage.getItem(k))
  };
}
