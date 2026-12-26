/* لایه داده: ذخیره در LocalStorage با عملیات اتمیک (commit با بازگشت خودکار)
   پشتیبانی چندتب با revision + storage event / BroadcastChannel
   اعتبارسنجی کامل schema نسخه ۳ هنگام load، checkRemote و replace
*/
/* فشرده‌سازی LZW برای داده‌های بزرگ؛ داده کوچک و قدیمی همان JSON ساده می‌ماند */
const PACK_TAG = 'Z1:', PACK_LIMIT = 55000;
function unpack(raw) {
  if (!raw || !raw.startsWith(PACK_TAG)) return raw;
  try {
    let table = new Map(), next = 256, prev = null; const out = [];
    for (let i = PACK_TAG.length; i < raw.length; i++) {
      const code = raw.charCodeAt(i);
      const entry = code < 256 ? String.fromCharCode(code) : table.has(code) ? table.get(code) : prev + prev[0];
      out.push(entry);
      if (prev !== null) table.set(next++, prev + entry[0]);
      prev = entry;
      if (next === PACK_LIMIT - 1) { table = new Map(); next = 256; prev = null; }
    }
    const s = out.join('');
    if (typeof TextDecoder === 'function') {
      const bytes = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
      return new TextDecoder().decode(bytes);
    }
    return decodeURIComponent(escape(s));
  } catch (_) { return raw; }
}
function pack(text, min = 500000) {
  if (text.length < min) return text;
  const rawBytes = typeof TextEncoder === 'function' ? new TextEncoder().encode(text) : (() => { const b = unescape(encodeURIComponent(text)); return Uint8Array.from(b, ch => ch.charCodeAt(0)); })();
  let table = new Map(), next = 256, w = rawBytes[0]; const out = [PACK_TAG];
  for (let i = 1; i < rawBytes.length; i++) {
    const c = rawBytes[i], k = w * 256 + c, hit = table.get(k);
    if (hit !== undefined) { w = hit; continue; }
    out.push(String.fromCharCode(w)); table.set(k, next++); w = c;
    if (next === PACK_LIMIT) { table = new Map(); next = 256; }
  }
  out.push(String.fromCharCode(w));
  const packed = out.join('');
  return unpack(packed) === text ? packed : text;
}

/* رمزنگاری داده در حالت ذخیره: AES-GCM با کلید PBKDF2. متن باز فقط در حافظه می‌ماند. */
const Vault = (() => {
  const TAG = 'E1:', cache = new Map();
  let key = null, salt = null, pending = Promise.resolve(), failed = null;
  const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); };
  const un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const sealed = v => !!v && v.startsWith(TAG);
  const derive = async (pw, s) => crypto.subtle.deriveKey({ name: 'PBKDF2', salt: s, iterations: 310000, hash: 'SHA-256' },
    await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const seal = async (text, k = key, s = salt) => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(text));
    return TAG + [b64(s), b64(iv), b64(new Uint8Array(ct))].join('.');
  };
  const open = async (raw, k = key) => {
    const [, iv, ct] = raw.slice(TAG.length).split('.');
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un64(iv) }, k, un64(ct)));
  };
  const get = k => { const raw = localStorage.getItem(k); return sealed(raw) ? (key && cache.has(k) ? cache.get(k) : null) : raw; };
  const set = (k, v) => {
    if (!key) {
      if (sealed(localStorage.getItem(k))) throw new Error('داده رمزنگاری شده است؛ ابتدا قفل را باز کنید');
      localStorage.setItem(k, v); return;
    }
    const hadPrev = cache.has(k), prevVal = cache.get(k);
    cache.set(k, v);
    pending = pending.then(async () => {
      const box = await seal(v);
      localStorage.setItem(k, box);
      if (typeof IDBStore !== 'undefined' && IDBStore && IDBStore.isSupported()) IDBStore.set(k, box);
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
      const raw = localStorage.getItem(k);
      if (!sealed(raw)) { if (raw !== null) { key = null; cache.clear(); return; } cache.delete(k); continue; }
      try { cache.set(k, await open(raw)); } catch (_) { key = null; cache.clear(); if (typeof location !== 'undefined') location.reload(); throw new Error('رمز داده تغییر کرده است'); }
    }
  };
  const flush = async () => { await pending; if (failed) { const e = failed; failed = null; await refresh(); throw e; } };
  const unlock = async (pw, keys) => {
    const raw = localStorage.getItem(keys[0]);
    if (!sealed(raw)) throw new Error('مخزن اصلی Vault رمزگذاری‌شده نیست یا در دسترس نیست');
    const s = un64(raw.slice(TAG.length).split('.')[0]);
    const k = await derive(pw, s);
    const unlocked = new Map();
    try {
      unlocked.set(keys[0], await open(raw, k));
      for (const n of keys.slice(1)) {
        const value = localStorage.getItem(n);
        if (value == null) continue;
        if (!sealed(value)) throw new Error('کلید حساس «' + n + '» خارج از Vault و به‌صورت plaintext ذخیره شده است.');
        unlocked.set(n, await open(value, k));
      }
      cache.clear();
      unlocked.forEach((value, name) => cache.set(name, value));
      key = k;
      salt = s;
    } catch (e) {
      cache.clear();
      key = null;
      salt = null;
      throw e;
    }
  };
  const enable = async (pw, keys) => {
    if (typeof pw !== 'string' || pw.length < 8) throw new Error('رمز باید حداقل ۸ کاراکتر باشد');
    const s = crypto.getRandomValues(new Uint8Array(16)), k = await derive(pw, s), ready = [];
    for (const n of keys) {
      const v = localStorage.getItem(n);
      if (v === null) continue;
      const box = await seal(v, k, s);
      if (await open(box, k) !== v) throw new Error('آزمون رمزنگاری ناموفق بود؛ چیزی تغییر نکرد');
      ready.push([n, v, box]);
    }
    if (!ready.some(r => r[0] === keys[0])) throw new Error('هنوز داده‌ای برای رمزنگاری وجود ندارد');
    if (ready.some(r => localStorage.getItem(r[0]) !== r[1])) throw new Error('داده هم‌زمان تغییر کرد؛ دوباره تلاش کنید');
    const written = [];
    const prevCache = new Map(cache);
    try {
      for (const [n, v, box] of ready) {
        localStorage.setItem(n, box);
        written.push([n, v]);
        cache.set(n, v);
      }
      key = k; salt = s;
    } catch (e) {
      const rollbackErrors = [];
      for (let i = written.length - 1; i >= 0; i--) {
        const [n, oldV] = written[i];
        try { localStorage.setItem(n, oldV); } catch (re) { rollbackErrors.push(re); }
      }
      cache.clear();
      prevCache.forEach((v, n) => cache.set(n, v));
      if (rollbackErrors.length) {
        const fatal = new Error('فعال‌سازی Vault شکست خورد و بازگردانی localStorage کامل نشد.');
        fatal.rollbackFailed = true;
        fatal.cause = e;
        fatal.rollbackErrors = rollbackErrors;
        throw fatal;
      }
      throw e;
    }
  };
  // callback فقط پس از نوشتن plaintext در localStorage و پیش از پاک‌کردن کلید حافظه اجرا می‌شود؛
  // اگر mirror اتمیک IndexedDB شکست بخورد، ciphertextهای قبلی برگردانده می‌شوند.
  const disable = async (pw, keys, beforeClear) => {
    await flush();
    if (!key) return;
    if (pw !== null) await open(localStorage.getItem(keys[0]), await derive(pw, salt)).catch(() => { throw new Error('رمز نادرست است'); });
    const previous = [...cache].map(([n, value]) => [n, localStorage.getItem(n), value]);
    const written = [];
    try {
      for (const [n, , value] of previous) {
        localStorage.setItem(n, value);
        written.push(n);
      }
      if (typeof beforeClear === 'function') await beforeClear();
      key = null; salt = null; cache.clear();
    } catch (e) {
      const rollbackErrors = [];
      for (const [n, oldRaw] of previous) {
        if (!written.includes(n)) continue;
        try {
          if (oldRaw === null) localStorage.removeItem(n);
          else localStorage.setItem(n, oldRaw);
        } catch (re) { rollbackErrors.push(re); }
      }
      // بررسی واقعی rollback؛ در صورت شکست set/remove، تلاش دوم با ciphertext بازتولیدشده.
      for (const [n, oldRaw, value] of previous) {
        if (localStorage.getItem(n) === oldRaw) continue;
        try {
          const encrypted = await seal(value);
          localStorage.setItem(n, encrypted);
        } catch (re) { rollbackErrors.push(re); }
      }
      const unsafe = previous.some(([n]) => !sealed(localStorage.getItem(n)));
      if (unsafe) {
        const fatal = new Error('غیرفعال‌سازی Vault شکست خورد و بازگردانی ciphertext به‌طور کامل تأیید نشد.');
        fatal.rollbackFailed = true;
        fatal.cause = e;
        fatal.rollbackErrors = rollbackErrors;
        throw fatal;
      }
      throw e;
    }
  };
  return { get, set, refresh, flush, unlock, enable, disable, active: () => !!key, locked: k => !key && sealed(localStorage.getItem(k)) };
})();

const DB = (() => {
  const KEY = 'capital-manager-v1';
  const SCHEMA_VERSION = 3;
  const CORRUPT_PREFIX = KEY + '-corrupt-';
  const AUTOSNAP_KEY = 'capital-manager-autosnap';
  let idbOnly = false;
  let lastIdbPromise = null;
  const storageHealth = { mode: 'degraded', lastPersistedAt: null, lastPersistedRev: null, lastError: null };
  const STORAGE_BUDGET_BYTES = 5 * 1024 * 1024; // ~5MB سقف رایج localStorage

  const IN_TYPES = (typeof Calc !== 'undefined' && Calc.IN_TYPES) || ['deposit','income','installment_in','capital_in','recv_in'];
  const OUT_TYPES = (typeof Calc !== 'undefined' && Calc.OUT_TYPES) || ['withdraw','expense','installment_out','capital_out','pay_out'];
  const ALL_TX_TYPES = (typeof Calc !== 'undefined' && Calc.ALL_TX_TYPES) || [...IN_TYPES, ...OUT_TYPES, 'transfer'];

  const empty = () => ({
    version: SCHEMA_VERSION,
    rev: 0,
    seq: 0,
    settings: {
      name: 'Capital Manager | مدیریت سرمایه',
      unit: 'تومان',
      theme: 'light',
      alertDays: 7,
      dropPct: 30,
      allowOverdraft: false,
      lastBackupAt: null
    },
    accounts: [],
    transactions: [],
    contracts: [],
    assets: [],
    debts: [],
    planned: [],
    budgets: {},
    recurring: [],
    goals: [],
    audit: [],
    quarantine: []
  });

  const validIso = value => {
    if (typeof Calc !== 'undefined' && Calc.isValidIso) return Calc.isValidIso(value);
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const d = new Date(value + 'T00:00:00Z');
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
  };
  const idOk = id => typeof id === 'string' && /^[a-z0-9]+$/i.test(id);
  const VALID_THEMES = Object.freeze(['light', 'dark', 'hc']);

  function validateSettings(settings, opts = {}) {
    const errs = [];
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
      if (opts.strict) errs.push('تنظیمات پشتیبان نامعتبر است');
      return errs;
    }
    const bad = (condition, message, key, fallback) => {
      if (!condition) { if (opts.strict) errs.push(message); else settings[key] = fallback; }
    };
    bad(typeof settings.name === 'string', 'نام برنامه نامعتبر است', 'name', empty().settings.name);
    bad(['تومان', 'ریال'].includes(settings.unit), 'واحد پول نامعتبر است', 'unit', 'تومان');
    // hc در نسخه‌های قبلی در settings ذخیره شده است؛ برای Backup قدیمی معتبر می‌ماند.
    bad(settings.theme == null || VALID_THEMES.includes(settings.theme), 'قالب ظاهری نامعتبر است', 'theme', 'light');
    bad(settings.alertDays == null || (Number.isSafeInteger(settings.alertDays) && settings.alertDays >= 0 && settings.alertDays <= 3650), 'روزهای هشدار نامعتبر است', 'alertDays', 7);
    bad(settings.dropPct == null || (Number.isSafeInteger(settings.dropPct) && settings.dropPct >= 0 && settings.dropPct <= 100), 'درصد هشدار افت سرمایه نامعتبر است', 'dropPct', 30);
    bad(typeof settings.allowOverdraft === 'boolean', 'تنظیم اجازه اضافه‌برداشت باید بولی باشد', 'allowOverdraft', false);
    bad(settings.lastBackupAt == null || (typeof settings.lastBackupAt === 'string' && !Number.isNaN(new Date(settings.lastBackupAt).getTime())), 'تاریخ آخرین پشتیبان نامعتبر است', 'lastBackupAt', null);
    return errs;
  }

  const deepClone = obj => {
    if (typeof structuredClone === 'function') {
      try { return structuredClone(obj); } catch (_) { /* fallback به JSON */ }
    }
    return JSON.parse(JSON.stringify(obj));
  };
  /* اعتبارسنجی کامل state */
  function validate(input, opts = {}) {
    let obj = input;
    if (!opts.skipClone) {
      try { obj = deepClone(input); } catch (_) { return ['ساختار داده قابل بررسی نیست']; }
    }
    const errs = [];
    if (!obj || typeof obj !== 'object') {
      errs.push('داده باید یک شیء باشد');
      return errs;
    }
    if (obj.version == null) obj.version = 1;
    if (typeof obj.version !== 'number' || !Number.isInteger(obj.version) || obj.version < 1) errs.push('version نامعتبر');
    if (obj.version > SCHEMA_VERSION) errs.push('نسخه فایل از نسخه این برنامه جدیدتر است');
    if (obj.rev == null) obj.rev = 0;
    if (!Number.isSafeInteger(obj.rev) || obj.rev < 0) { if (opts.strict) errs.push('شماره بازبینی داده نامعتبر است'); else obj.rev = 0; }
    if (obj.seq != null && (!Number.isSafeInteger(obj.seq) || obj.seq < 0)) {
      if (opts.strict) errs.push('شمارنده ترتیب تراکنش‌ها (seq) نامعتبر است');
      else obj.seq = 0;
    }

    // settings؛ قرارداد مشترک برای commit، Backup و Restore.
    if (!obj.settings || typeof obj.settings !== 'object' || Array.isArray(obj.settings)) {
      if (opts.strict) errs.push('تنظیمات پشتیبان نامعتبر است');
      obj.settings = empty().settings;
    } else {
      errs.push(...validateSettings(obj.settings, opts));
    }

    // arrays
    const arrays = ['accounts', 'transactions', 'contracts', 'assets', 'debts', 'planned', 'audit'];
    for (const k of arrays) {
      if (!Array.isArray(obj[k])) {
        if (opts.strict) errs.push(`${k} باید آرایه باشد`);
        else obj[k] = [];
      }
    }
    if (obj.quarantine != null) {
      if (!Array.isArray(obj.quarantine)) {
        if (opts.strict) errs.push('quarantine باید آرایه باشد');
        else obj.quarantine = [];
      } else if (opts.strict) {
        for (const q of obj.quarantine) {
          if (!q || typeof q !== 'object' || typeof q.collection !== 'string' || typeof q.reason !== 'string' || !('record' in q)) {
            errs.push('ساختار یکی از رکوردهای قرنطینه نامعتبر است');
            break;
          }
        }
      }
    }

    // accounts
    const accIds = new Set();
    for (const a of (Array.isArray(obj.accounts) ? obj.accounts : [])) {
      if (!a || typeof a !== 'object') { errs.push('حساب نامعتبر'); continue; }
      if (!idOk(a.id)) errs.push(`شناسه حساب نامعتبر: ${a.id}`);
      if (accIds.has(a.id)) errs.push(`شناسه حساب تکراری: ${a.id}`);
      accIds.add(a.id);
      if (typeof a.name !== 'string' || !a.name.trim()) errs.push('نام حساب الزامی است');
      if (!['bank','cash','invest','other','credit'].includes(a.type)) errs.push('نوع حساب نامعتبر است');
      if (typeof a.opening !== 'number' || !Number.isSafeInteger(a.opening))
        errs.push(`موجودی اولیه حساب ${a.name} باید عدد صحیح امن باشد`);
      else if (a.type !== 'credit' && a.opening < 0)
        errs.push(`موجودی اولیه حساب ${a.name} نمی‌تواند منفی باشد (فقط حساب اعتباری مجاز است)`);
      if (a.archived != null && typeof a.archived !== 'boolean') errs.push('فیلد بایگانی حساب نامعتبر است');
    }

    // memoized ISO validation speeds up 20k+ transaction loads significantly
    const isoCache = new Map();
    const isoMemo = d => {
      if (typeof d !== 'string') return false;
      let ok = isoCache.get(d);
      if (ok === undefined) { ok = validIso(d); isoCache.set(d, ok); }
      return ok;
    };

    // transactions
    const txIds = new Set();
    for (const t of (Array.isArray(obj.transactions) ? obj.transactions : [])) {
      if (!t || typeof t !== 'object') { errs.push('تراکنش نامعتبر'); continue; }
      if (!idOk(t.id)) errs.push('شناسه تراکنش نامعتبر');
      if (txIds.has(t.id)) errs.push('شناسه تراکنش تکراری');
      txIds.add(t.id);
      if (!ALL_TX_TYPES.includes(t.type)) errs.push('نوع تراکنش نامعتبر است');
      if (typeof t.amount !== 'number' || !Number.isSafeInteger(t.amount) || t.amount <= 0)
        errs.push('مبلغ تراکنش باید عدد صحیح امن و مثبت باشد');
      if (!t.accountId) errs.push('حساب تراکنش الزامی است');
      if (t.accountId && !accIds.has(t.accountId) && opts.strict)
        errs.push(`حساب تراکنش یافت نشد: ${t.accountId}`);
      if (t.type === 'transfer' && (!t.toAccountId || t.toAccountId === t.accountId || !accIds.has(t.toAccountId)))
        errs.push('حساب مقصد انتقال نامعتبر است');
      if (t.type !== 'transfer' && t.toAccountId && opts.strict) errs.push('حساب مقصد فقط برای انتقال مجاز است');
      if (t.toAccountId && !accIds.has(t.toAccountId) && opts.strict) errs.push('حساب مقصد یافت نشد');
      if (!isoMemo(t.date)) errs.push(`تاریخ تراکنش نامعتبر: ${t.date}`);
      if (t.seq != null && (!Number.isSafeInteger(t.seq) || t.seq < 0)) errs.push('شماره ترتیب تراکنش (seq) نامعتبر است');
      if (t.deletedGoalId != null && !idOk(t.deletedGoalId)) errs.push('شناسه هدف حذف‌شده تراکنش نامعتبر است');
      if (t.deletedGoalTitle != null && typeof t.deletedGoalTitle !== 'string') errs.push('عنوان هدف حذف‌شده تراکنش نامعتبر است');
      if (t.tags != null) {
        if (!Array.isArray(t.tags) || t.tags.length > 10 || t.tags.some(tg => typeof tg !== 'string' || !tg.trim() || tg.length > 32)) {
          errs.push('برچسب‌های تراکنش نامعتبر است (حداکثر ۱۰ برچسب و هرکدام تا ۳۲ نویسه)');
        }
      }
    }

    // contracts
    for (const c of (Array.isArray(obj.contracts) ? obj.contracts : [])) {
      if (!c || typeof c !== 'object') { errs.push('قرارداد نامعتبر'); continue; }
      if (!idOk(c.id)) errs.push('شناسه قرارداد نامعتبر');
      if (!['receive','pay'].includes(c.direction) || !['monthly','weekly','daily','custom'].includes(c.period)) errs.push('جهت یا دوره قرارداد نامعتبر است');
      if (typeof c.total !== 'number' || !Number.isSafeInteger(c.total) || c.total < 0)
        errs.push('مبلغ کل قرارداد نامعتبر');
      if (Array.isArray(c.installments)) {
        for (const inst of c.installments) {
          if (!inst || typeof inst !== 'object') { errs.push('قسط نامعتبر است'); continue; }
          if (inst.payments && Array.isArray(inst.payments)) {
            let sumP = 0, paymentOverflow = false;
            for (const payment of inst.payments) {
              if (!payment || payment.voidedAt) continue;
              const amount = payment.amount || 0, next = sumP + amount;
              if (!Number.isSafeInteger(amount) || !Number.isSafeInteger(next)) { paymentOverflow = true; break; }
              sumP = next;
            }
            if (paymentOverflow) errs.push('جمع پرداخت‌های قسط از محدوده عدد صحیح امن خارج شده است');
            else if (sumP > Math.max(0, (inst.amount || 0) - (inst.discount || 0)) + (inst.penalty || 0))
              errs.push('جمع پرداخت‌های قسط از مبلغ بیشتر است');
          }
        }
      }
    }

    // شناسه و ساختار رکوردهای وابسته؛ همه شناسه‌ها در قالب امن و یکتا باشند.
    for (const id of accIds) if (txIds.has(id)) errs.push('شناسه حساب و تراکنش نباید یکسان باشد: ' + id);
    const globalIds = new Set([...accIds, ...txIds]);
    const registerId = (id, label) => {
      if (!idOk(id)) errs.push('شناسه ' + label + ' نامعتبر است');
      else if (globalIds.has(id)) errs.push('شناسه تکراری بین رکوردها: ' + id);
      else globalIds.add(id);
    };
    const isV3 = (obj.version || 1) >= 3;
    for (const c of obj.contracts || []) {
      if (!c || typeof c !== 'object') continue;
      registerId(c.id, 'قرارداد');
      if (!Array.isArray(c.installments)) { errs.push('فهرست اقساط قرارداد نامعتبر است'); continue; }
      for (const i of c.installments) {
        if (!i || !Number.isSafeInteger(i.n) || i.n < 1 || !Number.isSafeInteger(i.amount) || i.amount < 0 || !validIso(i.due)) errs.push('ساختار قسط نامعتبر است');
        if (i) {
          // P0-5: در v3 فیلدهای penalty، discount، cancelled و payments الزامی و سخت‌گیرانه‌اند.
          if (isV3 && opts.strict) {
            if (!Number.isSafeInteger(i.penalty) || i.penalty < 0) errs.push('جریمه قسط باید عدد صحیح امن و غیرمنفی باشد');
            if (!Number.isSafeInteger(i.discount) || i.discount < 0) errs.push('تخفیف قسط باید عدد صحیح امن و غیرمنفی باشد');
            if (typeof i.cancelled !== 'boolean') errs.push('وضعیت لغو قسط باید بولی باشد');
          } else {
            if (!Number.isSafeInteger(i.penalty || 0) || (i.penalty || 0) < 0 || !Number.isSafeInteger(i.discount || 0) || (i.discount || 0) < 0) errs.push('جریمه یا تخفیف قسط نامعتبر است');
          }
          if (!Array.isArray(i.payments)) errs.push('پرداخت‌های قسط باید آرایه باشد');
          for (const pay of (Array.isArray(i.payments) ? i.payments : [])) {
            if (!pay || typeof pay !== 'object') { errs.push('پرداخت قسط نامعتبر است'); continue; }
            registerId(pay.id, 'پرداخت قسط');
            if (!Number.isSafeInteger(pay.amount) || pay.amount <= 0 || !validIso(pay.date)) errs.push('مبلغ یا تاریخ پرداخت قسط نامعتبر است');
            if (opts.strict && pay.txId && !txIds.has(pay.txId)) errs.push('تراکنش مرتبط با پرداخت قسط یافت نشد: ' + pay.txId);
          }
        }
      }
    }
    for (const d of obj.debts || []) {
      if (!d || typeof d !== 'object') { errs.push('بدهی نامعتبر است'); continue; }
      registerId(d.id, 'بدهی');
      if (!['recv','pay'].includes(d.kind) || !Number.isSafeInteger(d.total) || d.total <= 0 || !Array.isArray(d.payments) || (d.due && !validIso(d.due))) errs.push('ساختار بدهی/مطالبه نامعتبر است');
      for (const pay of (Array.isArray(d.payments) ? d.payments : [])) {
        if (!pay || typeof pay !== 'object') { errs.push('پرداخت بدهی نامعتبر است'); continue; }
        registerId(pay.id, 'پرداخت بدهی');
        if (!Number.isSafeInteger(pay.amount) || pay.amount <= 0 || !validIso(pay.date)) errs.push('پرداخت بدهی نامعتبر است');
        if (opts.strict && pay.txId && !txIds.has(pay.txId)) errs.push('تراکنش مرتبط با پرداخت بدهی یافت نشد: ' + pay.txId);
      }
    }
    for (const p of obj.planned || []) {
      if (!p || typeof p !== 'object') { errs.push('برنامه مالی نامعتبر است'); continue; }
      registerId(p.id, 'برنامه');
      if (!['income','expense'].includes(p.kind) || !Number.isSafeInteger(p.amount) || p.amount <= 0 || !validIso(p.date) || typeof p.done !== 'boolean') errs.push('ساختار برنامه مالی نامعتبر است');
    }
    if (obj.settings.categories != null && (!obj.settings.categories || typeof obj.settings.categories !== 'object' || Array.isArray(obj.settings.categories) || Object.entries(obj.settings.categories).some(([k,v]) => !['income','expense'].includes(k) || !Array.isArray(v) || v.some(x => typeof x !== 'string')))) errs.push('ساختار دسته‌بندی‌ها نامعتبر است');
    if (obj.budgets != null) {
      if (!obj.budgets || typeof obj.budgets !== 'object' || Array.isArray(obj.budgets)) {
        if (opts.strict) errs.push('ساختار بودجه‌ها نامعتبر است');
        else obj.budgets = {};
      } else {
        const bannedKeys = new Set(['__proto__', 'constructor', 'prototype']);
        for (const [k, v] of Object.entries(obj.budgets)) {
          if (!k || typeof k !== 'string' || bannedKeys.has(k) || !Number.isSafeInteger(v) || v <= 0) {
            errs.push('مبلغ یا کلید بودجه نامعتبر است: ' + k);
            break;
          }
        }
      }
    }
    if (obj.recurring != null) {
      if (!Array.isArray(obj.recurring)) {
        if (opts.strict) errs.push('recurring باید آرایه باشد');
        else obj.recurring = [];
      } else {
        for (const r of obj.recurring) {
          if (!r || typeof r !== 'object') { errs.push('تراکنش دوره‌ای نامعتبر است'); continue; }
          registerId(r.id, 'تراکنش دوره‌ای');
          if (!['income','expense'].includes(r.kind) || !['weekly','monthly'].includes(r.period) || !Number.isSafeInteger(r.amount) || r.amount <= 0 || !validIso(r.nextDate) || typeof r.title !== 'string' || !r.title.trim()) errs.push('ساختار تراکنش دوره‌ای نامعتبر است');
          if (opts.strict && (!r.accountId || !accIds.has(r.accountId))) errs.push('حساب تراکنش دوره‌ای یافت نشد: ' + (r.accountId || ''));
        }
      }
    }
    if (obj.goals != null) {
      if (!Array.isArray(obj.goals)) {
        if (opts.strict) errs.push('goals باید آرایه باشد');
        else obj.goals = [];
      } else {
        for (const g of obj.goals) {
          if (!g || typeof g !== 'object') { errs.push('هدف پس‌انداز نامعتبر است'); continue; }
          registerId(g.id, 'هدف پس‌انداز');
          if (typeof g.title !== 'string' || !g.title.trim() || !Number.isSafeInteger(g.target) || g.target <= 0 || !Number.isSafeInteger(g.saved) || g.saved < 0) errs.push('ساختار هدف پس‌انداز نامعتبر است');
          if (g.archived != null && typeof g.archived !== 'boolean') errs.push('وضعیت آرشیو هدف پس‌انداز نامعتبر است');
        }
      }
    }

    for (const a of obj.assets || []) {
      if (!a || typeof a !== 'object') { errs.push('دارایی نامعتبر است'); continue; }
      registerId(a.id, 'دارایی');
      if (!['cash','bank','gold','fx','realestate','car','invest','other'].includes(a.type)) errs.push('نوع دارایی نامعتبر است');
      if (!Number.isSafeInteger(a.initial) || a.initial < 0 || !Number.isSafeInteger(a.current) || a.current < 0) errs.push('ارزش دارایی باید عدد صحیح امن و غیرمنفی باشد');
      if (a.history != null) {
        if (!Array.isArray(a.history)) errs.push('تاریخچه ارزش دارایی باید آرایه باشد');
        else for (const h of a.history) {
          if (!h || typeof h !== 'object' || !validIso(h.date) || !Number.isSafeInteger(h.value) || h.value < 0) {
            errs.push('ساختار یکی از رکوردهای تاریخچه ارزش دارایی نامعتبر است');
            break;
          }
        }
      }
    }

    return errs;
  }

  /* نرمال‌سازی ساختار v3: همه اقساط دارای penalty/discount/cancelled/payments و همه تراکنش‌ها دارای seq */
  function normalizeInstallments(contracts) {
    if (!Array.isArray(contracts)) return [];
    return contracts.map(c => {
      if (!c || typeof c !== 'object') return c;
      if (!Array.isArray(c.installments)) return c;
      c.installments = c.installments.map(i => {
        if (!i || typeof i !== 'object') return i;
        return {
          ...i,
          penalty: Number.isSafeInteger(i.penalty) && i.penalty >= 0 ? i.penalty : 0,
          discount: Number.isSafeInteger(i.discount) && i.discount >= 0 ? i.discount : 0,
          cancelled: typeof i.cancelled === 'boolean' ? i.cancelled : false,
          payments: Array.isArray(i.payments) ? i.payments : []
        };
      });
      return c;
    });
  }

  function assignSeq(s) {
    let maxSeq = Number.isSafeInteger(s.seq) && s.seq >= 0 ? s.seq : 0;
    const txs = Array.isArray(s.transactions) ? s.transactions : [];
    for (const t of txs) {
      if (t && Number.isSafeInteger(t.seq) && t.seq > maxSeq) maxSeq = t.seq;
    }
    const missing = txs.filter(t => t && (!Number.isSafeInteger(t.seq) || t.seq < 1));
    if (missing.length) {
      missing.sort((a, b) =>
        String(a.date || '').localeCompare(String(b.date || '')) ||
        String(a.createdAt || '').localeCompare(String(b.createdAt || '')) ||
        String(a.id || '').localeCompare(String(b.id || ''))
      );
      for (const t of missing) t.seq = ++maxSeq;
    }
    s.seq = maxSeq;
  }

  function normalize(obj) {
    const base = empty();
    const s = Object.assign({}, base, obj);
    s.settings = Object.assign({}, base.settings, obj.settings || {});
    if (typeof s.settings.name !== 'string' || !s.settings.name.trim()) s.settings.name = base.settings.name;
    if (!['تومان','ریال'].includes(s.settings.unit)) s.settings.unit = 'تومان';
    if (!VALID_THEMES.includes(s.settings.theme)) s.settings.theme = 'light';
    if (!Number.isSafeInteger(s.settings.alertDays) || s.settings.alertDays < 0 || s.settings.alertDays > 3650) s.settings.alertDays = 7;
    if (!Number.isSafeInteger(s.settings.dropPct) || s.settings.dropPct < 0 || s.settings.dropPct > 100) s.settings.dropPct = 30;
    if (typeof s.settings.allowOverdraft !== 'boolean') s.settings.allowOverdraft = false;
    if (s.settings.lastBackupAt != null && (typeof s.settings.lastBackupAt !== 'string' || Number.isNaN(new Date(s.settings.lastBackupAt).getTime()))) {
      s.settings.lastBackupAt = null;
    }
    s.accounts = (Array.isArray(obj.accounts) ? obj.accounts : []).map(a => a && typeof a === 'object' ? { ...a, archived: !!a.archived } : a);
    s.transactions = Array.isArray(obj.transactions) ? obj.transactions : [];
    s.contracts = normalizeInstallments(Array.isArray(obj.contracts) ? obj.contracts : []);
    s.assets = Array.isArray(obj.assets) ? obj.assets : [];
    s.debts = Array.isArray(obj.debts) ? obj.debts : [];
    s.planned = Array.isArray(obj.planned) ? obj.planned : [];
    const cleanBudgets = {};
    const bannedBudgetKeys = new Set(['__proto__', 'constructor', 'prototype']);
    if (obj.budgets && typeof obj.budgets === 'object' && !Array.isArray(obj.budgets)) {
      for (const [k, v] of Object.entries(obj.budgets)) {
        if (k && typeof k === 'string' && !bannedBudgetKeys.has(k) && Number.isSafeInteger(v) && v > 0) cleanBudgets[k] = v;
      }
    }
    s.budgets = cleanBudgets;
    s.recurring = Array.isArray(obj.recurring) ? obj.recurring : [];
    s.goals = Array.isArray(obj.goals) ? obj.goals : [];
    s.audit = Array.isArray(obj.audit) ? obj.audit : [];
    s.quarantine = Array.isArray(obj.quarantine) ? obj.quarantine : [];
    s.version = SCHEMA_VERSION;
    s.rev = Number.isSafeInteger(s.rev) && s.rev >= 0 ? s.rev : 0;
    assignSeq(s);
    return s;
  }

  let state;
  let lastKnownRev = 0;
  let writeLocked = false;
  let storageUnavailable = false;
  let corruptRaw = null;
  let storageFailure = null;
  let cacheEpoch = 0;
  const listeners = new Set();
  let deferNotify = false;
  let dbBroadcastChannel = null;
  const postDBMessage = message => {
    try {
      if (dbBroadcastChannel) dbBroadcastChannel.postMessage(message);
      else if (typeof BroadcastChannel !== 'undefined') {
        const bc = new BroadcastChannel('capital-manager');
        bc.postMessage(message);
        bc.close();
      }
    } catch (e) { console.debug('[DB] broadcast ignored:', e && e.message); }
  };
  const broadcastStateChanged = rev => postDBMessage({ type: 'state-changed', rev });
  const broadcastVaultChanged = enabled => postDBMessage({ type: 'vault-changed', enabled: !!enabled, rev: state && state.rev || 0 });
  let pendingNotify = [];

  /* رکوردهای منفرد نامعتبر را جدا می‌کند تا یک ورودی خراب کل برنامه را متوقف نکند. */
  function quarantineInvalidRecords(data, inPlace = false) {
    const out = inPlace ? data : deepClone(data);
    out.quarantine = Array.isArray(out.quarantine) ? out.quarantine : [];
    const ids = new Set();
    const take = (key, valid, label) => {
      const kept = [];
      for (const record of (Array.isArray(out[key]) ? out[key] : [])) {
        let reason = '';
        try { reason = valid(record, ids) || ''; } catch (_) { reason = 'ساختار رکورد قابل بررسی نیست'; }
        if (!reason) kept.push(record);
        else out.quarantine.push({ collection: key, label, reason, quarantinedAt: new Date().toISOString(), record });
      }
      out[key] = kept;
    };
    take('accounts', (a, seen) => {
      if (!a || typeof a !== 'object') return 'حساب باید شیء باشد';
      if (!idOk(a.id) || seen.has(a.id)) return 'شناسه حساب نامعتبر یا تکراری است';
      if (typeof a.name !== 'string' || !a.name.trim()) return 'نام حساب نامعتبر است';
      if (!['bank','cash','invest','other','credit'].includes(a.type)) return 'نوع حساب نامعتبر است';
      if (!Number.isSafeInteger(a.opening)) return 'موجودی اولیه باید عدد صحیح امن باشد';
      if (a.type !== 'credit' && a.opening < 0) return 'موجودی اولیه منفی فقط برای حساب اعتباری مجاز است';
      seen.add(a.id); return '';
    }, 'حساب');
    const accountIds = new Set(out.accounts.map(a => a.id));
    take('transactions', (t, seen) => {
      if (!t || typeof t !== 'object') return 'تراکنش باید شیء باشد';
      if (!idOk(t.id) || seen.has(t.id)) return 'شناسه تراکنش نامعتبر یا تکراری است';
      if (!ALL_TX_TYPES.includes(t.type)) return 'نوع تراکنش نامعتبر است';
      if (!Number.isSafeInteger(t.amount) || t.amount <= 0) return 'مبلغ تراکنش نامعتبر است';
      if (!accountIds.has(t.accountId) || (t.type === 'transfer' && (!accountIds.has(t.toAccountId) || t.toAccountId === t.accountId)) || (t.type !== 'transfer' && t.toAccountId)) return 'حساب مرتبط با تراکنش وجود ندارد یا انتقال ناسازگار است';
      if (!validIso(t.date)) return 'تاریخ تراکنش نامعتبر است';
      seen.add(t.id); return '';
    }, 'تراکنش');
    take('contracts', (c, seen) => {
      if (!c || typeof c !== 'object') return 'قرارداد باید شیء باشد';
      if (!idOk(c.id) || seen.has(c.id)) return 'شناسه قرارداد نامعتبر یا تکراری است';
      if (!['receive','pay'].includes(c.direction) || !['monthly','weekly','daily','custom'].includes(c.period)) return 'جهت یا دوره قرارداد نامعتبر است';
      if (!Number.isSafeInteger(c.total) || c.total < 0 || !Array.isArray(c.installments)) return 'مبلغ یا اقساط قرارداد نامعتبر است';
      for (const i of c.installments) {
        if (!i || !Number.isSafeInteger(i.n) || i.n < 1 || !Number.isSafeInteger(i.amount) || i.amount < 0 || !validIso(i.due) || !Array.isArray(i.payments)) return 'ساختار یکی از اقساط نامعتبر است';
        for (const pay of i.payments) if (!pay || !idOk(pay.id) || !Number.isSafeInteger(pay.amount) || pay.amount <= 0 || !validIso(pay.date)) return 'پرداخت قسط نامعتبر است';
      }
      seen.add(c.id); return '';
    }, 'قرارداد');
    take('debts', (d, seen) => {
      if (!d || typeof d !== 'object') return 'بدهی باید شیء باشد';
      if (!idOk(d.id) || seen.has(d.id)) return 'شناسه بدهی نامعتبر یا تکراری است';
      if (!['recv','pay'].includes(d.kind) || !Number.isSafeInteger(d.total) || d.total <= 0 || !Array.isArray(d.payments) || (d.due && !validIso(d.due))) return 'ساختار بدهی نامعتبر است';
      for (const pay of d.payments) if (!pay || !idOk(pay.id) || !Number.isSafeInteger(pay.amount) || pay.amount <= 0 || !validIso(pay.date)) return 'پرداخت بدهی نامعتبر است';
      seen.add(d.id); return '';
    }, 'بدهی');
    take('assets', (a, seen) => {
      if (!a || typeof a !== 'object') return 'دارایی باید شیء باشد';
      if (!idOk(a.id) || seen.has(a.id)) return 'شناسه دارایی نامعتبر یا تکراری است';
      if (!['cash','bank','gold','fx','realestate','car','invest','other'].includes(a.type)) return 'نوع دارایی نامعتبر است';
      if (!Number.isSafeInteger(a.initial) || a.initial < 0 || !Number.isSafeInteger(a.current) || a.current < 0) return 'ارزش دارایی نامعتبر است';
      seen.add(a.id); return '';
    }, 'دارایی');
    take('planned', (x, seen) => {
      if (!x || typeof x !== 'object') return 'برنامه باید شیء باشد';
      if (!idOk(x.id) || seen.has(x.id)) return 'شناسه برنامه نامعتبر یا تکراری است';
      if (!['income','expense'].includes(x.kind) || !Number.isSafeInteger(x.amount) || x.amount <= 0 || !validIso(x.date) || typeof x.done !== 'boolean') return 'ساختار برنامه نامعتبر است';
      seen.add(x.id); return '';
    }, 'برنامه مالی');
    take('recurring', (r, seen) => {
      if (!r || typeof r !== 'object') return 'تراکنش دوره‌ای باید شیء باشد';
      if (!idOk(r.id) || seen.has(r.id)) return 'شناسه تراکنش دوره‌ای نامعتبر یا تکراری است';
      if (!['income','expense'].includes(r.kind) || !['weekly','monthly'].includes(r.period) || !Number.isSafeInteger(r.amount) || r.amount <= 0 || !validIso(r.nextDate) || typeof r.title !== 'string' || !r.title.trim()) return 'ساختار تراکنش دوره‌ای نامعتبر است';
      if (!accountIds.has(r.accountId)) return 'حساب مرتبط با تراکنش دوره‌ای وجود ندارد';
      seen.add(r.id); return '';
    }, 'تراکنش دوره‌ای');
    take('goals', (g, seen) => {
      if (!g || typeof g !== 'object') return 'هدف پس‌انداز باید شیء باشد';
      if (!idOk(g.id) || seen.has(g.id)) return 'شناسه هدف پس‌انداز نامعتبر یا تکراری است';
      if (typeof g.title !== 'string' || !g.title.trim() || !Number.isSafeInteger(g.target) || g.target <= 0 || !Number.isSafeInteger(g.saved) || g.saved < 0) return 'ساختار هدف پس‌انداز نامعتبر است';
      seen.add(g.id); return '';
    }, 'هدف پس‌انداز');
    if (out.budgets && typeof out.budgets === 'object' && !Array.isArray(out.budgets)) {
      const banned = new Set(['__proto__', 'constructor', 'prototype']);
      const clean = {};
      for (const [k, v] of Object.entries(out.budgets)) {
        if (k && typeof k === 'string' && !banned.has(k) && Number.isSafeInteger(v) && v > 0) clean[k] = v;
        else out.quarantine.push({ collection: 'budgets', label: 'بودجه', reason: 'کلید یا مبلغ بودجه نامعتبر است', quarantinedAt: new Date().toISOString(), record: { category: k, limit: v } });
      }
      out.budgets = clean;
    } else if (out.budgets != null) {
      out.budgets = {};
    }
    return out;
  }

  function loadSafeObject(parsed) {
    if (!parsed || typeof parsed !== 'object') throw new Error('ساختار داده نامعتبر است');
    if (parsed.version > SCHEMA_VERSION) {
      writeLocked = true;
      storageFailure = new Error('نسخه داده جدیدتر از برنامه است');
      return null;
    }
    const fromVersion = parsed.version || 1;
    const migrated = migrate(fromVersion, parsed, true);
    const quarantined = quarantineInvalidRecords(migrated, true);
    const errs = validate(quarantined, { strict: false, skipClone: true });
    if (errs.length) console.warn('DB load validation warnings:', errs);
    return normalize(quarantined);
  }

  function loadFromStorage() {
    try {
      const raw = unpack(Vault.get(KEY));
      if (!raw) return empty();
      let parsed;
      try { parsed = JSON.parse(raw); }
      catch (e) {
        corruptRaw = raw; writeLocked = true;
        try { localStorage.setItem(CORRUPT_PREFIX + Date.now(), raw); } catch (backupError) { storageFailure = backupError; }
        return empty();
      }
      const loaded = loadSafeObject(parsed);
      return loaded || empty();
    } catch (e) {
      storageUnavailable = true; storageFailure = e;
      console.error('DB load failed', e);
      return empty();
    }
  }

  state = loadFromStorage();
  lastKnownRev = state.rev || 0;

  let _uidSeq = 0;
  const uid = () => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID().replace(/-/g, '').slice(0, 16);
    }
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const a = new Uint8Array(6);
      crypto.getRandomValues(a);
      return Date.now().toString(36) + Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
    }
    return Date.now().toString(36) + (++_uidSeq).toString(36);
  };
  const nextSeq = s => {
    const cur = Number.isSafeInteger(s.seq) && s.seq >= 0 ? s.seq : 0;
    s.seq = cur + 1;
    return s.seq;
  };

  /* P0-2: بررسی ثبات ارجاعی پیش از commit (حتی تراکنش‌های ابطال‌شده باید حساب معتبر داشته باشند) */
  function assertReferentialIntegrity(s) {
    const accIds = new Set((s.accounts || []).map(a => a && a.id).filter(Boolean));
    for (const t of (s.transactions || [])) {
      if (!t || typeof t !== 'object') continue;
      if (!accIds.has(t.accountId)) {
        throw new Error('ثبات ارجاعی نقض شده: حساب تراکنش ' + (t.title || t.id) + ' وجود ندارد.');
      }
      if (t.type === 'transfer' && (!t.toAccountId || t.toAccountId === t.accountId || !accIds.has(t.toAccountId))) {
        throw new Error('ثبات ارجاعی نقض شده: حساب مقصد انتقال ' + (t.title || t.id) + ' نامعتبر است.');
      }
    }
    const goalIds = new Set((s.goals || []).map(g => g && g.id).filter(Boolean));
    for (const t of (s.transactions || [])) {
      if (!t || typeof t !== 'object' || !t.goalOf) continue;
      if (!goalIds.has(t.goalOf)) {
        throw new Error('ثبات ارجاعی نقض شده: هدف پس‌انداز تراکنش ' + (t.title || t.id) + ' وجود ندارد.');
      }
    }
    for (const r of (s.recurring || [])) {
      if (!r || typeof r !== 'object') continue;
      if (!accIds.has(r.accountId)) {
        throw new Error('ثبات ارجاعی نقض شده: حساب تراکنش دوره‌ای ' + (r.title || r.id) + ' وجود ندارد.');
      }
    }
  }

  /* P0-8: مقایسه ترتیب تراکنش‌ها بر اساس (date, seq, id) */
  function compareTx(a, b) {
    const dc = String(a.date || '').localeCompare(String(b.date || ''));
    if (dc !== 0) return dc;
    const sa = Number.isSafeInteger(a.seq) ? a.seq : 0;
    const sb = Number.isSafeInteger(b.seq) ? b.seq : 0;
    if (sa !== sb) return sa - sb;
    return String(a.id || '').localeCompare(String(b.id || ''));
  }

  /* P0-8: محاسبه نقاط نقض کف موجودی پایان روز (حساب‌های credit از محدودیت منفی مستثنی‌اند) */
  function findBalanceViolations(s) {
    const violations = [];
    const txByAcc = new Map();
    for (const a of (s.accounts || [])) txByAcc.set(a.id, []);
    for (const t of (s.transactions || [])) {
      if (!t || t.voidedAt) continue;
      if (txByAcc.has(t.accountId)) txByAcc.get(t.accountId).push(t);
      if (t.type === 'transfer' && t.toAccountId && txByAcc.has(t.toAccountId)) txByAcc.get(t.toAccountId).push(t);
    }
    for (const account of (s.accounts || [])) {
      let balance = Number.isSafeInteger(account.opening) ? account.opening : 0;
      const isCredit = account.type === 'credit';
      const floor = isCredit ? Math.min(0, balance) : 0;
      const ledger = (txByAcc.get(account.id) || []).slice().sort(compareTx);
      // تجمیع بر اساس تاریخ تا کف روی مانده پایان روز بررسی شود
      const daily = new Map();
      for (const t of ledger) {
        const d = t.date || '';
        let delta = 0;
        if (t.type === 'transfer') delta = t.accountId === account.id ? -t.amount : t.amount;
        else if (t.accountId === account.id && IN_TYPES.includes(t.type)) delta = t.amount;
        else if (t.accountId === account.id && OUT_TYPES.includes(t.type)) delta = -t.amount;
        const next = (daily.get(d) || 0) + delta;
        if (!Number.isSafeInteger(next)) {
          throw new Error('موجودی حساب «' + account.name + '» از محدوده عدد صحیح امن خارج می‌شود.');
        }
        daily.set(d, next);
      }
      const dates = [...daily.keys()].sort();
      for (const d of dates) {
        balance += daily.get(d);
        if (!Number.isSafeInteger(balance)) {
          throw new Error('موجودی حساب «' + account.name + '» از محدوده عدد صحیح امن خارج می‌شود.');
        }
        if (!isCredit && balance < floor) {
          violations.push({ accountId: account.id, accountName: account.name, date: d, balance });
        }
      }
    }
    return violations;
  }

  /* P0-8: اگر allowOverdraft خاموش است، فقط نقض‌های جدید (که قبلاً وجود نداشتند) مسدود می‌شوند؛
     بنابراین تاریخچه منفی قدیمی مانع خاموش‌کردن allowOverdraft یا اصلاحات دیگر نمی‌شود. */
  function assertLedgerBalances(s, prevSnapshot) {
    const allowOverdraft = !!(s.settings && s.settings.allowOverdraft);
    const violations = findBalanceViolations(s); // همیشه سرریز عدد صحیح امن را کنترل می‌کند
    if (allowOverdraft) return;
    if (!violations.length) return;
    if (prevSnapshot) {
      let prevViolations = [];
      try {
        const prevObj = typeof prevSnapshot === 'string' ? JSON.parse(prevSnapshot) : prevSnapshot;
        prevViolations = findBalanceViolations(prevObj);
      } catch (_) { prevViolations = []; }
      const prevMap = new Map();
      for (const v of prevViolations) {
        const key = v.accountId + '|' + v.date;
        const cur = prevMap.get(key);
        if (cur === undefined || v.balance < cur) prevMap.set(key, v.balance);
      }
      // P5-1: اگر قبلاً در همان (حساب، تاریخ) نقض وجود داشته و موجودی جدید بدتر نشده (یا بهبود یافته)، مجاز است.
      const newOnes = violations.filter(v => {
        const key = v.accountId + '|' + v.date;
        if (!prevMap.has(key)) return true;
        return v.balance < prevMap.get(key);
      });
      if (!newOnes.length) return;
      const first = newOnes[0];
      throw new Error('این عملیات باعث منفی‌شدن موجودی حساب «' + first.accountName + '» در تاریخ ' + (first.date || 'نامشخص') + ' می‌شود.');
    }
    const first = violations[0];
    throw new Error('این عملیات باعث منفی‌شدن موجودی حساب «' + first.accountName + '» در تاریخ ' + (first.date || 'نامشخص') + ' می‌شود.');
  }

  function restoreInPlace(snapshot) {
    const restored = JSON.parse(snapshot);
    Object.keys(state).forEach(k => { if (!(k in restored)) delete state[k]; });
    Object.assign(state, restored);
  }
  function applyInPlace(nextObj) {
    Object.keys(state).forEach(k => { if (!(k in nextObj)) delete state[k]; });
    Object.assign(state, nextObj);
    cacheEpoch++;
  }

  function commit(fn) {
    if (writeLocked) throw new Error('ذخیره‌سازی قفل شده است؛ ابتدا داده خراب را بازیابی یا آگاهانه پاک‌سازی کنید.');
    if (storageUnavailable) throw new Error('فضای ذخیره‌سازی مرورگر در دسترس نیست؛ خروجی پشتیبان بگیرید یا دسترسی مرورگر را فعال کنید.');
    const snap = JSON.stringify(state), oldRev = state.rev || 0, oldKnown = lastKnownRev;
    let remoteLoaded = false;
    const rollback = () => {
      if (!remoteLoaded) {
        restoreInPlace(snap);
        state.rev = oldRev;
        lastKnownRev = oldKnown;
        cacheEpoch++;
      }
    };
    const emitCommit = rev => {
      broadcastStateChanged(rev);
      listeners.forEach(cb => { try { cb({ type: 'commit', rev }); } catch (err) { console.warn('commit listener error:', err); } });
    };
    try {
      const raw = idbOnly ? null : unpack(Vault.get(KEY));
      if (raw) {
        const latest = JSON.parse(raw);
        if (latest.rev != null && (!Number.isSafeInteger(latest.rev) || latest.rev < 0)) {
          writeLocked = true;
          throw new Error('شماره بازبینی داده ذخیره‌شده نامعتبر است؛ برای جلوگیری از بازنویسی، ذخیره‌سازی قفل شد.');
        }
        if ((latest.rev || 0) > lastKnownRev) {
          const remote = loadSafeObject(latest);
          if (!remote) throw new Error('داده تب دیگری نسخه جدیدتری دارد؛ ذخیره‌سازی قفل شد.');
          applyInPlace(remote);
          lastKnownRev = remote.rev;
          remoteLoaded = true;
          listeners.forEach(cb => { try { cb({ type: 'remote', rev: remote.rev }); } catch (e) { console.warn('[DB] listener error:', e && e.message); } });
          throw new Error('داده در تب دیگری تغییر کرده است؛ اطلاعات تازه بارگذاری شد. عملیات را دوباره بررسی و ثبت کنید.');
        }
      }
      fn(state);
      const settingErrors = validateSettings(state.settings, { strict: true });
      if (settingErrors.length) throw new Error('تنظیمات تغییرکرده معتبر نیست:\n' + settingErrors.join('\n'));
      assignSeq(state);
      assertReferentialIntegrity(state);
      assertLedgerBalances(state, snap);
      state.version = SCHEMA_VERSION;
      state.rev = oldRev + 1;
      const serialized = JSON.stringify(state);
      const idbPrimary = idbAvailable() && !Vault.active();

      const finalize = () => {
        let localCacheWritten = false;
        try {
          Vault.set(KEY, pack(serialized));
          localCacheWritten = true;
          idbOnly = false;
          storageFailure = null;
        } catch (lsErr) {
          if (!idbPrimary) throw lsErr;
          // IndexedDB قبلاً transaction را کامل کرده است؛ داده پایدار است، اما mirror محلی در حالت degraded قرار می‌گیرد.
          idbOnly = true;
          storageFailure = lsErr;
        }
        if (!idbPrimary) mirrorIDB(KEY, serialized);
        lastKnownRev = state.rev;
        cacheEpoch++;
        storageHealth.lastPersistedAt = new Date().toISOString();
        storageHealth.lastPersistedRev = state.rev;
        storageHealth.lastError = storageFailure ? String(storageFailure.message || storageFailure) : null;
        storageHealth.mode = idbPrimary ? (localCacheWritten ? 'dual-write' : 'IndexedDB-only') : 'localStorage-primary';
        if (deferNotify) pendingNotify.push(state.rev);
        else emitCommit(state.rev);
        return true;
      };

      if (idbPrimary) {
        if (!IDBStore || typeof IDBStore.putWithRev !== 'function') {
          throw new Error('ذخیره‌سازی امن IndexedDB در این نسخه در دسترس نیست؛ عملیات مالی ثبت نشد.');
        }
        // IndexedDB در مسیر دارای قابلیت، منبع پایدار اصلی است. ابتدا transaction اتمیک را کامل می‌کنیم؛
        // تنها پس از oncomplete اجازه mirror محلی و انتشار رویداد commit داده می‌شود.
        lastIdbPromise = IDBStore.putWithRev(KEY, serialized, KEY + ':rev', oldRev, state.rev);
        return lastIdbPromise.then(result => {
          if (!result || result.ok !== true) {
            const conflict = result && result.conflict;
            const err = new Error(conflict
              ? 'تعارض ذخیره‌سازی: داده در تب دیگری تغییر کرده است. نسخه جدید را بارگذاری و دوباره بررسی کنید.'
              : 'ذخیره‌سازی پایدار IndexedDB تأیید نشد؛ عملیات ثبت نشد.');
            if (conflict) err.code = 'STORAGE_CONFLICT';
            throw err;
          }
          return finalize();
        }).catch(async err => {
          rollback();
          storageFailure = err;
          storageHealth.mode = 'error';
          storageHealth.lastError = String(err && err.message || err);
          if (err && err.code === 'STORAGE_CONFLICT') {
            try { await restoreFromIDBIfNewer(); } catch (restoreErr) { console.warn('[DB] همگام‌سازی پس از تعارض ذخیره‌سازی ناموفق بود:', restoreErr && restoreErr.message); }
          }
          throw err;
        });
      }

      return finalize();
    } catch (e) {
      rollback();
      if (e && (e.name === 'QuotaExceededError' || e.code === 22)) storageFailure = e;
      storageHealth.mode = 'error';
      storageHealth.lastError = String(e && e.message || e);
      throw e;
    }
  }

  const get = () => state;
  const getCacheEpoch = () => cacheEpoch;

  const LEASE_KEY = KEY + ':lease';
  const LEASE_TTL_MS = 5000;
  function withExclusiveLock(fn, requireWebLocks = false) {
    if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
      return navigator.locks.request(KEY + ':commit', { mode: 'exclusive' }, fn);
    }
    if (requireWebLocks && typeof window !== 'undefined') {
      throw new Error('برای تغییر وضعیت Vault به‌صورت امن بین تب‌ها، مرورگر باید Web Locks را پشتیبانی کند.');
    }
    // در مرورگر واقعی، بدون Web Locks فقط CAS اتمیک IndexedDB (در حالت غیر Vault) قابل اتکاست.
    // localStorage lease یک compare-and-swap اتمیک نیست؛ بنابراین در حالت ناامن نوشتن مالی را متوقف می‌کنیم.
    if (typeof window !== 'undefined' && typeof document !== 'undefined' && navigator && typeof navigator.userAgent === 'string' && navigator.userAgent.length > 0 && (!idbAvailable() || Vault.active())) {
      throw new Error('این مرورگر قفل اتمیک چندتب ندارد و ذخیره‌سازی تراکنشی امن نیز در دسترس نیست. برای جلوگیری از تداخل داده‌های مالی، ثبت و ویرایش غیرفعال شد؛ از مرورگر به‌روز دارای Web Locks یا IndexedDB استفاده کنید.');
    }
    // lease فقط برای کاهش برخوردهای ساده است؛ تضمین هم‌زمانی از کنترل revision اتمیک IndexedDB حاصل می‌شود.
    const token = uid() + ':' + Date.now();
    try {
      const raw = localStorage.getItem(LEASE_KEY);
      if (raw) {
        const [, ts] = String(raw).split(':');
        if (Number(ts) > Date.now() - LEASE_TTL_MS) {
          throw new Error('تب دیگری هم‌زمان در حال ذخیره‌سازی است؛ لحظه‌ای صبر کنید و دوباره تلاش کنید.');
        }
      }
      localStorage.setItem(LEASE_KEY, token);
    } catch (e) {
      if (e && e.message && e.message.includes('تب دیگری')) throw e;
    }
    const release = () => {
      try {
        if (localStorage.getItem(LEASE_KEY) !== token) return;
        if (typeof localStorage.removeItem === 'function') localStorage.removeItem(LEASE_KEY);
        else localStorage.setItem(LEASE_KEY, '');
      } catch (e) { console.debug('[DB] lease release failed:', e && e.message); }
    };
    try {
      const res = fn();
      if (res && typeof res.then === 'function') return res.finally(release);
      release();
      return res;
    } catch (e) {
      release();
      throw e;
    }
  }
  async function refreshForVaultTransition() {
    if (Vault.locked(KEY)) throw new Error('Vault در تب دیگری تغییر کرده است؛ صفحه را دوباره بارگذاری و باز کنید.');
    if (Vault.active()) {
      await Vault.flush();
      await Vault.refresh();
      if (Vault.locked(KEY)) throw new Error('قفل Vault در حین همگام‌سازی تغییر کرد؛ دوباره تلاش کنید.');
    }

    const candidates = [];
    const localRaw = unpack(Vault.get(KEY));
    if (localRaw) {
      let local;
      try { local = JSON.parse(localRaw); } catch (_) { throw new Error('داده محلی قابل خواندن نیست؛ تغییر وضعیت Vault متوقف شد.'); }
      if (!local || typeof local !== 'object' || !Number.isSafeInteger(local.rev) || local.rev < 0) {
        throw new Error('Revision داده محلی معتبر نیست؛ تغییر وضعیت Vault متوقف شد.');
      }
      candidates.push({ source: 'localStorage', value: local, raw: JSON.stringify(local) });
    }

    if (!Vault.active() && idbAvailable() && IDBStore && typeof IDBStore.get === 'function') {
      let idbRaw;
      try { idbRaw = await IDBStore.get(KEY); }
      catch (e) { throw new Error('خواندن داده IndexedDB برای مهاجرت Vault ناموفق بود: ' + (e.message || e)); }
      if (idbRaw != null) {
        if (typeof idbRaw !== 'string' || idbRaw.startsWith('E1:')) {
          throw new Error('محتوای IndexedDB با وضعیت فعلی Vault سازگار نیست؛ برای جلوگیری از overwrite، مهاجرت متوقف شد.');
        }
        let persisted;
        try { persisted = JSON.parse(idbRaw); } catch (_) { throw new Error('نسخه IndexedDB قابل خواندن نیست؛ تغییر وضعیت Vault متوقف شد.'); }
        if (!persisted || typeof persisted !== 'object' || !Number.isSafeInteger(persisted.rev) || persisted.rev < 0) {
          throw new Error('Revision نسخه IndexedDB معتبر نیست؛ تغییر وضعیت Vault متوقف شد.');
        }
        candidates.push({ source: 'IndexedDB', value: persisted, raw: JSON.stringify(persisted) });
      }
    }

    if (candidates.length > 1) {
      const maxRev = Math.max(...candidates.map(c => c.value.rev));
      const sameRev = candidates.filter(c => c.value.rev === maxRev);
      if (sameRev.length > 1 && sameRev.some(c => c.raw !== sameRev[0].raw)) {
        throw new Error('داده‌های localStorage و IndexedDB با revision یکسان اما محتوای متفاوت دارند؛ تغییر وضعیت Vault متوقف شد.');
      }
    }

    const newest = candidates.sort((a, b) => b.value.rev - a.value.rev)[0];
    // اگر localStorage mirror وجود ندارد، حتی با revision برابر باید payload تأییدشده materialize شود.
    if (newest && (newest.value.rev > (Number.isSafeInteger(state.rev) ? state.rev : 0) || !localRaw)) {
      const next = loadSafeObject(newest.value);
      if (!next) throw new Error('نسخه جدید داده قابل اعتبارسنجی نیست؛ تغییر وضعیت Vault متوقف شد.');
      assertReferentialIntegrity(next);
      assertLedgerBalances(next, next);
      applyInPlace(next);
      lastKnownRev = next.rev;
      if (!Vault.active()) {
        Vault.set(KEY, pack(JSON.stringify(next)));
        await Vault.flush();
      }
    }
    return { revision: state.rev, state };
  }

  function withVaultLock(fn) {
    return withExclusiveLock(async () => {
      const context = await refreshForVaultTransition();
      return fn(context);
    }, true);
  }

  function notifyVaultChanged(enabled) {
    broadcastVaultChanged(enabled);
  }

  function lockForVaultIntegrity(error) {
    const reason = error && error.message ? error.message : String(error || 'یکپارچگی Vault تأیید نشد');
    writeLocked = true;
    storageUnavailable = true;
    storageFailure = error instanceof Error ? error : new Error(reason);
    storageHealth.mode = 'error';
    storageHealth.lastError = reason;
    listeners.forEach(cb => { try { cb({ type: 'locked', reason: 'امنیت Vault تأیید نشد: ' + reason }); } catch (err) { console.warn('[DB] listener error:', err && err.message); } });
  }

  const locked = work => withExclusiveLock(Vault.active() ? async () => {
    await Vault.refresh();
    const snap = JSON.stringify(state), oldKnown = lastKnownRev, oldHealth = { ...storageHealth };
    deferNotify = true;
    pendingNotify = [];
    try {
      const r = work();
      await Vault.flush();
      const revs = pendingNotify.slice();
      pendingNotify = [];
      deferNotify = false;
      revs.forEach(rev => {
        broadcastStateChanged(rev);
        listeners.forEach(cb => { try { cb({ type: 'commit', rev }); } catch (err) { console.warn('commit listener error:', err); } });
      });
      return r;
    } catch (e) {
      restoreInPlace(snap);
      lastKnownRev = oldKnown;
      cacheEpoch++;
      pendingNotify = [];
      deferNotify = false;
      storageHealth.mode = 'error';
      storageHealth.lastPersistedAt = oldHealth.lastPersistedAt;
      storageHealth.lastPersistedRev = oldHealth.lastPersistedRev;
      storageHealth.lastError = String(e && e.message || e);
      throw e;
    }
  } : work);
  function commitWithLock(fn) { return locked(() => commit(fn)); }

  function replace(obj) {
    const preErrs = validate(obj, { strict: true });
    if (preErrs.length) {
      throw new Error('فایل پشتیبان معتبر نیست:\n' + preErrs.slice(0, 8).join('\n'));
    }
    const srcVer = obj && obj.version ? obj.version : 1;
    const migrated = migrate(srcVer, obj);
    if (srcVer !== SCHEMA_VERSION) {
      const errs = validate(migrated, { strict: true, skipClone: true });
      if (errs.length) {
        throw new Error('فایل پشتیبان معتبر نیست:\n' + errs.slice(0, 8).join('\n'));
      }
    }
    return commit(s => {
      const normalized = normalize(migrated);
      normalized.rev = (state.rev || 0) + 1;
      Object.keys(s).forEach(k => delete s[k]);
      Object.assign(s, normalized);
    });
  }
  function replaceWithLock(obj) { return locked(() => replace(obj)); }

  function saveAutoSnapshot(obj) {
    try {
      const snapStr = JSON.stringify({ at: new Date().toISOString(), data: obj });
      Vault.set(AUTOSNAP_KEY, pack(snapStr));
      mirrorIDB(AUTOSNAP_KEY, snapStr);
      return true;
    } catch (_) {
      return false;
    }
  }
  function getAutoSnapshot() {
    try {
      const raw = unpack(Vault.get(AUTOSNAP_KEY));
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  /* بازیابی اتمیک: تا تأیید IndexedDB یا ذخیره موفق localStorage، state فعال تغییر نمی‌کند. */
  function persistReplacement(candidate, preserveCorrupt = true) {
    const migrated = migrate(candidate && candidate.version ? candidate.version : 1, candidate);
    const errs = validate(migrated, { strict: true, skipClone: true });
    if (errs.length) throw new Error('فایل پشتیبان معتبر نیست:\n' + errs.slice(0, 8).join('\n'));
    const next = normalize(migrated);
    const oldRev = Math.max(Number.isSafeInteger(lastKnownRev) ? lastKnownRev : 0, Number.isSafeInteger(state.rev) ? state.rev : 0);
    next.rev = oldRev + 1;
    assertReferentialIntegrity(next);
    assertLedgerBalances(next, next);
    const serialized = JSON.stringify(next);
    const idbPrimary = idbAvailable() && !Vault.active();

    const finish = () => {
      let localCacheWritten = false;
      try {
        Vault.set(KEY, pack(serialized));
        localCacheWritten = true;
        idbOnly = false;
        storageFailure = null;
      } catch (e) {
        if (!idbPrimary) throw e;
        idbOnly = true;
        storageFailure = e;
      }
      applyInPlace(next);
      lastKnownRev = next.rev;
      writeLocked = false;
      storageUnavailable = false;
      corruptRaw = null;
      storageHealth.mode = idbPrimary ? (localCacheWritten ? 'dual-write' : 'IndexedDB-only') : 'localStorage-primary';
      storageHealth.lastPersistedAt = new Date().toISOString();
      storageHealth.lastPersistedRev = next.rev;
      storageHealth.lastError = storageFailure ? String(storageFailure.message || storageFailure) : null;
      broadcastStateChanged(next.rev);
      listeners.forEach(cb => { try { cb({ type: 'commit', rev: next.rev }); } catch (err) { console.warn('[DB] listener error:', err && err.message); } });
      return state;
    };

    const preserveCorruptCopy = () => {
      if (!preserveCorrupt || corruptRaw == null) return idbPrimary ? Promise.resolve() : null;
      const archiveKey = CORRUPT_PREFIX + Date.now();
      try {
        Vault.set(archiveKey, corruptRaw);
        return Vault.active() ? Vault.flush() : (idbPrimary ? Promise.resolve() : null);
      } catch (e) {
        if (!idbPrimary) throw e;
        return IDBStore.set(archiveKey, corruptRaw).then(ok => {
          if (!ok) throw new Error('نسخه خام داده خراب حفظ نشد؛ بازیابی متوقف شد.');
        });
      }
    };

    if (idbPrimary) {
      if (!IDBStore || typeof IDBStore.putWithRev !== 'function') throw new Error('ذخیره‌سازی پایدار برای بازیابی در دسترس نیست.');
      return Promise.resolve(preserveCorruptCopy()).then(() =>
        IDBStore.putWithRev(KEY, serialized, KEY + ':rev', oldRev, next.rev)
      ).then(result => {
        if (!result || result.ok !== true) throw new Error(result && result.conflict
          ? 'بازیابی به‌دلیل تغییر هم‌زمان داده در تب دیگر متوقف شد؛ صفحه را تازه‌سازی کنید.'
          : 'ذخیره پایدار نسخه بازیابی‌شده تأیید نشد.');
        return finish();
      }).catch(e => {
        storageFailure = e;
        storageHealth.mode = 'error';
        storageHealth.lastError = String(e && e.message || e);
        throw e;
      });
    }

    if (preserveCorrupt && corruptRaw != null) localStorage.setItem(CORRUPT_PREFIX + Date.now(), corruptRaw);
    const result = finish();
    mirrorIDB(KEY, serialized);
    return result;
  }

  function recover(obj) {
    try {
      const result = persistReplacement(obj, true);
      if (result && typeof result.then === 'function') return result.catch(e => { storageFailure = e; throw e; });
      return result;
    } catch (e) { storageFailure = e; throw e; }
  }
  function recoverWithLock(obj) { return locked(() => recover(obj)); }
  function startFresh() {
    try {
      const result = persistReplacement(empty(), true);
      if (result && typeof result.then === 'function') return result.catch(e => { storageFailure = e; throw e; });
      return result;
    } catch (e) { storageFailure = e; throw e; }
  }
  function startFreshWithLock() { return withExclusiveLock(() => startFresh()); }

  /* P1-1: به‌روزرسانی درجا با migrate/quarantine/normalize هنگام تغییر تب دیگر */
  function checkRemote() {
    try {
      const raw = unpack(Vault.get(KEY));
      if (!raw) return false;
      let parsed;
      try { parsed = JSON.parse(raw); }
      catch (e) {
        corruptRaw = raw;
        writeLocked = true;
        storageFailure = e;
        listeners.forEach(fn => { try { fn({ type: 'locked', reason: 'داده تب دیگر خراب است' }); } catch (err) { console.warn('[DB] listener error:', err && err.message); } });
        return false;
      }
      if (parsed && parsed.version > SCHEMA_VERSION) {
        writeLocked = true;
        storageFailure = new Error('نسخه داده تب دیگر جدیدتر از برنامه است');
        listeners.forEach(fn => { try { fn({ type: 'locked', reason: 'نسخه داده تب دیگر جدیدتر است' }); } catch (err) { console.warn('[DB] listener error:', err && err.message); } });
        return false;
      }
      const remoteRev = parsed.rev || 0;
      if (!Number.isSafeInteger(remoteRev) || remoteRev < 0) {
        writeLocked = true;
        storageFailure = new Error('شماره بازبینی داده دیگر نامعتبر است');
        listeners.forEach(fn => { try { fn({ type: 'locked', reason: 'شماره بازبینی نامعتبر است' }); } catch (err) { console.warn('[DB] listener error:', err && err.message); } });
        return false;
      }
      if (remoteRev > lastKnownRev) {
        const next = loadSafeObject(parsed);
        if (!next) return false;
        applyInPlace(next);
        lastKnownRev = remoteRev;
        listeners.forEach(fn => { try { fn({ type: 'remote', rev: remoteRev }); } catch (err) { console.warn('remote listener error:', err); } });
        return true;
      }
    } catch (e) {
      console.warn('checkRemote failed', e);
    }
    return false;
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('storage', e => {
      if (e.key === KEY && e.newValue) {
        // تب فاقد کلید نباید ciphertext را مثل یک state عادی ببیند؛ reload آن را به Vault lock می‌برد.
        if (!Vault.active() && typeof e.newValue === 'string' && e.newValue.startsWith('E1:')) {
          if (typeof location !== 'undefined' && typeof location.reload === 'function') location.reload();
          return;
        }
        Vault.refresh().then(checkRemote).catch(err => { console.warn('[DB] دریافت تغییرات تب دیگر ناموفق بود:', err && err.message); });
      }
    });
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const bc = new BroadcastChannel('capital-manager');
        dbBroadcastChannel = bc;
        bc.onmessage = msg => {
          if (!msg.data) return;
          if (msg.data.type === 'state-changed') {
            Vault.refresh().then(checkRemote).catch(err => { console.warn('[DB] دریافت تغییرات تب دیگر ناموفق بود:', err && err.message); });
          } else if (msg.data.type === 'vault-changed') {
            listeners.forEach(fn => { try { fn({ type: 'vault-changed', enabled: !!msg.data.enabled }); } catch (err) { console.warn('[DB] vault listener error:', err && err.message); } });
            // بازسازی حافظه و lock-screen در هر تب؛ از نمایش state بازِ قبلی جلوگیری می‌شود.
            if (typeof location !== 'undefined' && typeof location.reload === 'function') location.reload();
          }
        };
      }
    } catch (e) { console.debug('[DB] broadcast/storage sync ignored:', e && e.message); }
  }

  function onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  /* مهاجرت ساختار داده از نسخه ۱ ← ۲ ← ۳ بدون تغییر ورودی اصلی */
  function migrate(fromVersion, data, inPlace = false) {
    if (!data || typeof data !== 'object') throw new Error('ساختار داده برای مهاجرت نامعتبر است');
    const out = inPlace ? data : deepClone(data);
    if (fromVersion > SCHEMA_VERSION) throw new Error('نسخه داده پشتیبانی نمی‌شود');
    if (fromVersion < 2) {
      out.accounts = Array.isArray(out.accounts) ? out.accounts.map(a => a && typeof a === 'object' ? ({ ...a, opening: Number.isSafeInteger(a.opening) ? a.opening : 0 }) : a) : [];
      if (out.settings == null) out.settings = empty().settings;
      else if (out.settings && typeof out.settings === 'object' && !Array.isArray(out.settings)) out.settings = Object.assign({}, empty().settings, out.settings);
      for (const key of ['transactions','contracts','assets','debts','planned','audit','quarantine']) {
        if (out[key] == null) out[key] = [];
      }
      out.version = 2;
    }
    if (fromVersion < 3) {
      out.settings = Object.assign({}, empty().settings, out.settings && typeof out.settings === 'object' && !Array.isArray(out.settings) ? out.settings : {});
      if (out.settings.lastBackupAt === undefined) out.settings.lastBackupAt = null;
      out.accounts = Array.isArray(out.accounts) ? out.accounts.map(a => a && typeof a === 'object' ? ({ ...a, archived: !!a.archived }) : a) : [];
      out.contracts = normalizeInstallments(Array.isArray(out.contracts) ? out.contracts : []);
      if (out.quarantine == null) out.quarantine = [];
      assignSeq(out);
      out.version = 3;
    }
    if (!out.budgets || typeof out.budgets !== 'object' || Array.isArray(out.budgets)) out.budgets = {};
    if (!Array.isArray(out.recurring)) out.recurring = [];
    if (!Array.isArray(out.goals)) out.goals = [];
    out.version = SCHEMA_VERSION;
    return out;
  }

  function pushAudit(s, action, detail) {
    if (!s || typeof s !== 'object') return;
    s.audit = Array.isArray(s.audit) ? s.audit : [];
    s.audit.push({ id: uid(), at: new Date().toISOString(), action: String(action || '').slice(0, 60), detail: String(detail || '').slice(0, 200) });
    if (s.audit.length > 500) s.audit = s.audit.slice(-500);
  }

  /* P1-2: استفاده از commitWithLock به‌جای commit خام */
  function log(action, detail) {
    return commitWithLock(s => pushAudit(s, action, detail));
  }

  /* P1-8: تخمین مصرف فضای localStorage برای هشدار ظرفیت (۷۰٪) */
  function idbAvailable() {
    try { if (Vault.locked(KEY)) return false;
      return typeof IDBStore !== 'undefined' && IDBStore && IDBStore.isSupported(); } catch (_) { return false; }
  }
  function mirrorIDB(k, serialized) {
    try {
      if (!Vault.active() && idbAvailable()) IDBStore.set(k, serialized);
    } catch (e) { console.debug('[DB] broadcast/storage sync ignored:', e && e.message); }
  }
  async function restoreFromIDBIfNewer() {
    if (!idbAvailable()) return false;
    if (writeLocked && corruptRaw != null) return false;
    try {
      const startRev = Number.isSafeInteger(state.rev) ? state.rev : 0;
      const raw = await IDBStore.get(KEY);
      if (!raw || typeof raw !== 'string') return false;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return false;
      const remoteRev = Number.isSafeInteger(parsed.rev) ? parsed.rev : 0;
      const currentRev = Number.isSafeInteger(state.rev) ? state.rev : 0;
      if (currentRev !== startRev || remoteRev <= currentRev) return false;
      if (writeLocked && corruptRaw != null) return false;
      const safe = loadSafeObject(parsed);
      if (!safe) return false;
      assertReferentialIntegrity(safe);
      assertLedgerBalances(safe, safe);
      applyInPlace(safe);
      lastKnownRev = safe.rev;
      cacheEpoch++;
      try { Vault.set(KEY, pack(JSON.stringify(safe))); } catch (e) { console.warn('[DB] localStorage mirror failed:', e && e.message); }
      listeners.forEach(cb => { try { cb({ type: 'remote', rev: safe.rev, source: 'idb' }); } catch (e) { console.warn('[DB] listener error:', e && e.message); } });
      return true;
    } catch (_) {
      return false;
    }
  }

  function storageStats() {
    try {
      let bytes = 0;
      let keys = 0;
      if (typeof localStorage.length === 'number' && typeof localStorage.key === 'function') {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith('capital-manager')) {
            const v = localStorage.getItem(k) || '';
            bytes += (k.length + v.length) * 2;
            keys++;
          }
        }
      } else {
        const raw = localStorage.getItem(KEY) || '';
        bytes = raw.length * 2;
        keys = raw ? 1 : 0;
      }
      const pct = Math.min(100, Math.round((bytes / STORAGE_BUDGET_BYTES) * 100));
      const idbSupported = idbAvailable();
      return { bytes, budget: STORAGE_BUDGET_BYTES, pct, keys, nearLimit: pct >= 70, idbSupported, mode: idbSupported ? (storageHealth.mode === 'dual-write' ? 'idb+ls' : storageHealth.mode) : 'ls', health: { ...storageHealth } };
    } catch (_) {
      return { bytes: 0, budget: STORAGE_BUDGET_BYTES, pct: 0, keys: 0, nearLimit: false };
    }
  }

  /* P1-5: بازگرداندن لیست قرنطینه و خروجی */
  function clearQuarantine() {
    return commitWithLock(s => { s.quarantine = []; });
  }

  function convertCurrencyUnit(s, fromUnit, toUnit) {
    if (fromUnit === toUnit) return;
    if (!['تومان', 'ریال'].includes(fromUnit) || !['تومان', 'ریال'].includes(toUnit)) {
      throw new Error('واحد پول نامعتبر است');
    }
    const mul = fromUnit === 'تومان' && toUnit === 'ریال';
    const conv = (n, label) => {
      if (n == null || n === 0) return n;
      if (!Number.isSafeInteger(n)) throw new Error('مقدار غیرصحیح در ' + label);
      if (mul) {
        const out = n * 10;
        if (!Number.isSafeInteger(out)) throw new Error('سرریز عدد صحیح امن هنگام تبدیل ' + label);
        return out;
      }
      if (n % 10 !== 0) throw new Error('تبدیل ریال به تومان بدون از دست رفتن رقم ممکن نیست (' + label + ': ' + n + ')');
      return n / 10;
    };
    (s.accounts || []).forEach(a => { if (a) a.opening = conv(a.opening, 'موجودی اولیه حساب ' + a.name); });
    (s.transactions || []).forEach(t => { if (t) t.amount = conv(t.amount, 'تراکنش ' + (t.title || t.id)); });
    (s.contracts || []).forEach(c => {
      if (!c) return;
      c.total = conv(c.total, 'قرارداد ' + c.title);
      if (c.prepay) c.prepay = conv(c.prepay, 'پیش‌پرداخت ' + c.title);
      if (c.profit) c.profit = conv(c.profit, 'سود ' + c.title);
      if (c.prepayReceived) c.prepayReceived = conv(c.prepayReceived, 'پیش‌پرداخت دریافتی');
      (c.installments || []).forEach(i => {
        if (!i) return;
        i.amount = conv(i.amount, 'قسط ' + i.n);
        i.penalty = conv(i.penalty || 0, 'جریمه قسط ' + i.n);
        i.discount = conv(i.discount || 0, 'تخفیف قسط ' + i.n);
        if (i.settleDiscount) i.settleDiscount = conv(i.settleDiscount, 'تخفیف تسویه');
        (i.payments || []).forEach(p => { if (p) p.amount = conv(p.amount, 'پرداخت قسط ' + i.n); });
      });
    });
    (s.debts || []).forEach(d => {
      if (!d) return;
      d.total = conv(d.total, 'بدهی/مطالبه ' + d.party);
      (d.payments || []).forEach(p => { if (p) p.amount = conv(p.amount, 'پرداخت بدهی ' + d.party); });
    });
    (s.assets || []).forEach(a => {
      if (!a) return;
      a.initial = conv(a.initial, 'ارزش اولیه دارایی ' + a.title);
      a.current = conv(a.current, 'ارزش فعلی دارایی ' + a.title);
    });
    (s.planned || []).forEach(p => { if (p) p.amount = conv(p.amount, 'برنامه ' + p.title); });
    (s.recurring || []).forEach(r => { if (r) r.amount = conv(r.amount, 'تراکنش دوره‌ای ' + r.title); });
    (s.goals || []).forEach(g => {
      if (!g) return;
      g.target = conv(g.target, 'هدف ' + g.title);
      g.saved = conv(g.saved || 0, 'پس‌انداز ' + g.title);
    });
    if (s.budgets && typeof s.budgets === 'object') {
      Object.keys(s.budgets).forEach(k => {
        if (Object.prototype.hasOwnProperty.call(s.budgets, k)) s.budgets[k] = conv(s.budgets[k], 'بودجه ' + k);
      });
    }
    s.settings.unit = toUnit;
    pushAudit(s, 'currency_convert', fromUnit + ' -> ' + toUnit);
  }

  async function secureVaultMirrors(keys = [KEY, AUTOSNAP_KEY]) {
    if (!idbAvailable()) return true;
    if (!IDBStore || typeof IDBStore.keys !== 'function' || typeof IDBStore.replaceMany !== 'function') {
      throw new Error('نسخه IndexedDB از مهاجرت اتمیک Vault پشتیبانی نمی‌کند.');
    }
    const before = await IDBStore.keys();
    const entries = [];
    const removals = [];
    const sensitiveKeys = new Set(keys);
    // Snapshot و نسخه‌های quarantine ممکن است فقط در IDB مانده باشند (مثلاً پس از محدودیت localStorage).
    // آن‌ها را پیش از پاک‌سازی به Vault منتقل می‌کنیم تا migration به حذف بی‌صدای داده تبدیل نشود.
    for (const key of before) {
      if (key === AUTOSNAP_KEY || (typeof key === 'string' && key.startsWith(CORRUPT_PREFIX))) {
        sensitiveKeys.add(key);
        if (localStorage.getItem(key) == null) {
          const legacyRaw = await IDBStore.get(key);
          if (legacyRaw != null) {
            if (typeof legacyRaw !== 'string' || legacyRaw.startsWith('E1:')) {
              throw new Error('رکورد حساس IndexedDB بدون مرجع رمزگشایی localStorage یافت شد: ' + key);
            }
            Vault.set(key, legacyRaw);
          }
        }
      }
    }
    await Vault.flush();
    for (const key of [KEY, AUTOSNAP_KEY, ...[...sensitiveKeys].filter(k => typeof k === 'string' && k.startsWith(CORRUPT_PREFIX))]) {
      const encrypted = localStorage.getItem(key);
      if (encrypted != null) {
        if (typeof encrypted !== 'string' || !encrypted.startsWith('E1:')) {
          throw new Error('نسخه رمزنگاری‌شده معتبر برای «' + key + '» ایجاد نشده است.');
        }
        entries.push({ key, value: encrypted });
      } else if (before.includes(key)) {
        removals.push(key);
      }
    }
    // این object store اختصاصی برنامه است: فقط payload، snapshot، quarantine و revision غیرحساس باقی می‌مانند.
    for (const key of before) {
      const known = key === KEY + ':rev' || key === KEY || key === AUTOSNAP_KEY || sensitiveKeys.has(key);
      if (!known) removals.push(key);
    }
    let atomicError = null;
    try {
      const written = await IDBStore.replaceMany(entries, removals);
      if (written !== true) throw new Error('تراکنش پاک‌سازی/جایگزینی IndexedDB تأیید نشد.');
    } catch (e) {
      atomicError = e;
      // fallback fail-closed: ابتدا هر payload حساس را با ciphertext جایگزین و سپس کلیدهای ناشناخته را حذف می‌کنیم.
      // نتیجه فقط پس از read-back تأیید می‌شود؛ false یا خطای هر عملیات، مهاجرت را ناموفق می‌کند.
      for (const entry of entries) {
        const ok = await IDBStore.set(entry.key, entry.value);
        if (ok !== true) throw new Error('جایگزینی fallback برای «' + entry.key + '» ناموفق بود: ' + (e.message || e));
      }
      for (const key of removals) {
        const ok = await IDBStore.remove(key);
        if (ok !== true) throw new Error('حذف fallback کلید قدیمی «' + key + '» ناموفق بود: ' + (e.message || e));
      }
    }

    const after = await IDBStore.keys();
    const allowedKeys = new Set([KEY + ':rev', ...sensitiveKeys]);
    const leakedKeys = after.filter(key => !allowedKeys.has(key));
    if (leakedKeys.length) throw new Error('کلیدهای قدیمی یا Snapshotهای اضافی در IndexedDB باقی مانده‌اند: ' + leakedKeys.join(', ') + '؛ مجاز: ' + [...allowedKeys].join(', '));
    for (const key of sensitiveKeys) {
      const raw = await IDBStore.get(key);
      const existsLocally = localStorage.getItem(key) != null;
      if (existsLocally && (typeof raw !== 'string' || !raw.startsWith('E1:'))) {
        throw new Error('تأیید رمزنگاری مجدد IndexedDB برای «' + key + '» ناموفق بود.');
      }
      if (!existsLocally && raw != null) throw new Error('نسخه بدون مرجع «' + key + '» در IndexedDB باقی مانده است.');
    }
    // هر کلید حساس localStorage باید در مجموعه مهاجرت قرار گرفته باشد.
    for (const key of sensitiveKeys) {
      const raw = localStorage.getItem(key);
      if (raw != null && !raw.startsWith('E1:')) throw new Error('نسخه plaintext در localStorage باقی مانده است: ' + key);
    }
    return true;
  }

  async function syncToIDB() {
    if (!idbAvailable()) return false;
    if (!IDBStore || typeof IDBStore.replaceMany !== 'function') throw new Error('همگام‌سازی اتمیک IndexedDB در دسترس نیست.');
    await Vault.flush();
    const main = unpack(Vault.get(KEY));
    if (typeof main !== 'string') throw new Error('داده اصلی برای همگام‌سازی IndexedDB در دسترس نیست.');
    const entries = [{ key: KEY, value: main }];
    const removes = [];
    const snap = unpack(Vault.get(AUTOSNAP_KEY));
    if (typeof snap === 'string') entries.push({ key: AUTOSNAP_KEY, value: snap });
    else removes.push(AUTOSNAP_KEY);
    const localSensitiveKeys = new Set([KEY, AUTOSNAP_KEY]);
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const name = localStorage.key(i);
        if (typeof name === 'string' && name.startsWith(CORRUPT_PREFIX)) {
          localSensitiveKeys.add(name);
          const raw = unpack(Vault.get(name));
          if (typeof raw === 'string') entries.push({ key: name, value: raw });
        }
      }
    } catch (e) { throw new Error('فهرست نسخه‌های بازیابی برای همگام‌سازی ناموفق بود: ' + (e.message || e)); }
    const existing = await IDBStore.keys();
    for (const key of existing) {
      if (typeof key === 'string' && key.startsWith(CORRUPT_PREFIX) && !localSensitiveKeys.has(key)) removes.push(key);
    }
    const ok = await IDBStore.replaceMany(entries, removes);
    if (ok !== true) throw new Error('تراکنش همگام‌سازی IndexedDB تأیید نشد.');
    for (const entry of entries) {
      const persisted = await IDBStore.get(entry.key);
      if (persisted !== entry.value) throw new Error('تأیید خواندن مجدد IndexedDB ناموفق بود: ' + entry.key);
    }
    for (const key of removes) {
      if (await IDBStore.get(key) != null) throw new Error('حذف کلید قدیمی از IndexedDB تأیید نشد: ' + key);
    }
    return true;
  }

  return {
    SCHEMA_VERSION, get, getCacheEpoch, commit, commitWithLock, withVaultLock, notifyVaultChanged, lockForVaultIntegrity,
    supportsAtomicLocks: () => (typeof navigator !== 'undefined' && !!(navigator.locks && typeof navigator.locks.request === 'function')) || (idbAvailable() && !Vault.active()),
    uid, nextSeq, compareTx, replace, replaceWithLock, recover, recoverWithLock,
    startFreshWithLock, startFresh, saveAutoSnapshot, getAutoSnapshot,
    empty, validate, quarantineInvalidRecords, checkRemote, onChange, migrate, pushAudit, log,
    storageStats, clearQuarantine, findBalanceViolations, convertCurrencyUnit,
    syncToIDB, secureVaultMirrors,
    restoreFromIDBIfNewer,
    storageMode: () => storageHealth.mode === 'degraded' && !idbAvailable() ? 'localStorage-primary' : (storageHealth.mode || 'degraded'),
    flushIDB: () => lastIdbPromise || Promise.resolve(null),
    getStorageMode: () => !idbAvailable() ? 'ls' : (storageHealth.mode === 'dual-write' ? 'idb+ls' : storageHealth.mode),
    storageHealth: () => ({ ...storageHealth }),
    KEY, AUTOSNAP_KEY,
    recoveryInfo: () => ({ writeLocked, storageUnavailable, corruptRaw, storageFailure }),
    downloadCorruptRaw: () => corruptRaw
  };
})();
