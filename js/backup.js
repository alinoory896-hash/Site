/* پشتیبان JSON (با checksum و گزینه رمزنگاری AES-GCM)، بازیابی، خروجی CSV و داده دمو */
const Backup = (() => {
  const MAX_IMPORT_BYTES = 10 * 1024 * 1024; // حداکثر ۱۰ مگابایت (P1-6)
  const dl = (name, text, mime) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: mime }));
    a.download = name;
    a.click();
    setTimeout(() => { try { URL.revokeObjectURL(a.href); } catch (_) {} }, 5000);
  };

  /* P0-1: پیاده‌سازی مشترک safeCsvCell از Calc */
  const safeCsvCell = Calc.safeCsvCell;

  async function sha256Hex(str) {
    if (typeof crypto === 'undefined' || !crypto.subtle || typeof crypto.subtle.digest !== 'function') return null;
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(str)));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  function buildBackupEnvelope(data) {
    const body = JSON.stringify(data);
    return { ...data, _checksum: Calc.fnv1a(body) };
  }

  async function buildBackupEnvelopeAsync(data) {
    const body = JSON.stringify(data);
    const sha = await sha256Hex(body);
    return sha ? { ...data, _checksumAlg: 'SHA-256', _checksum: sha } : { ...data, _checksum: Calc.fnv1a(body) };
  }

  function verifyChecksum(obj) {
    if (!obj || typeof obj !== 'object' || !obj._checksum) return true; // پشتیبان‌های قدیمی بدون checksum همچنان مجازند
    if (obj._checksumAlg === 'SHA-256') return true; // بررسی قطعی توسط verifyChecksumAsync انجام می‌شود
    const { _checksum, _checksumAlg, ...rest } = obj;
    const expected = Calc.fnv1a(JSON.stringify(rest));
    return _checksum === expected;
  }

  async function verifyChecksumAsync(obj) {
    if (!obj || typeof obj !== 'object' || !obj._checksum) return true;
    const { _checksum, _checksumAlg, ...rest } = obj;
    const body = JSON.stringify(rest);
    if (_checksumAlg === 'SHA-256') {
      const expected = await sha256Hex(body);
      return expected ? _checksum === expected : false;
    }
    return _checksum === Calc.fnv1a(body);
  }

  /* P1-6: پس از خروجی JSON موفق، settings.lastBackupAt ثبت می‌شود (در حالت قفل بدون خطا رد می‌شود) */
  const exportJSON = async () => {
    const data = DB.get();
    const env = await buildBackupEnvelopeAsync(data);
    dl('capital-backup-' + Calc.todayIso() + '.json', JSON.stringify(env, null, 2), 'application/json');
    try {
      const info = DB.recoveryInfo ? DB.recoveryInfo() : {};
      if (!info.writeLocked && !info.storageUnavailable) {
        await DB.commitWithLock(s => { s.settings.lastBackupAt = new Date().toISOString(); });
      }
    } catch (err) { console.warn('ثبت تاریخ آخرین پشتیبان ناموفق بود:', err && err.message ? err.message : err); }
  };

  const exportCSV = () => {
    const rows = [['تاریخ', 'نوع', 'عنوان', 'دسته', 'حساب', 'مقصد', 'مبلغ', 'پیگیری', 'برچسب‌ها']]
      .concat(Tx.sorted(false).map(t => [Calc.isoToJ(t.date), Tx.LABEL[t.type], t.title, t.category || '', Accounts.name(t.accountId), t.toAccountId ? Accounts.name(t.toAccountId) : '', t.amount, t.ref || '', Array.isArray(t.tags) ? t.tags.join(' | ') : '']));
    dl('transactions.csv', '\uFEFF' + rows.map(r => r.map(safeCsvCell).join(',')).join('\n'), 'text/csv');
  };

  /* P1-5: خروجی JSON از رکوردهای قرنطینه برای بررسی/بازیابی دستی */
  const exportQuarantine = () => {
    const q = DB.get().quarantine || [];
    dl('capital-quarantine-' + Calc.todayIso() + '.json', JSON.stringify(q, null, 2), 'application/json');
  };

  /* P3-5: رمزنگاری و رمزگشایی اختیاری پشتیبان با Web Crypto (AES-GCM + PBKDF2) */
  async function encryptText(text, password) {
    if (!password || password.length < 8) throw new Error('رمز عبور باید حداقل ۸ کاراکتر باشد');
    if (typeof crypto === 'undefined' || !crypto.subtle) throw new Error('مرورگر از رمزنگاری Web Crypto پشتیبانی نمی‌کند');
    const enc = new TextEncoder();
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const keyMat = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' }, keyMat, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text)));
    const b64 = u8 => { let bin = ''; const step = 0x8000; for (let i = 0; i < u8.length; i += step) bin += String.fromCharCode.apply(null, u8.subarray(i, i + step)); return btoa(bin); };
    return JSON.stringify({ _encrypted: true, alg: 'AES-GCM-PBKDF2', iterations: 310000, salt: b64(salt), iv: b64(iv), data: b64(ct) }, null, 2);
  }
  async function decryptText(envelope, password) {
    if (!password) throw new Error('رمز عبور پشتیبان الزامی است');
    if (typeof crypto === 'undefined' || !crypto.subtle) throw new Error('مرورگر از رمزگشایی Web Crypto پشتیبانی نمی‌کند');
    if (!envelope || envelope.alg !== 'AES-GCM-PBKDF2') throw new Error('الگوریتم رمزگذاری پشتیبان پشتیبانی نمی‌شود');
    const iters = envelope.iterations == null ? 100000 : envelope.iterations;
    if (!Number.isSafeInteger(iters) || iters < 100000 || iters > 1000000) throw new Error('تعداد تکرار PBKDF2 در فایل پشتیبان نامعتبر یا ناامن است');
    const unb64 = s => { if (typeof s !== 'string' || !s.length) throw new Error('پارامتر رمزنگاری پشتیبان نامعتبر است'); return Uint8Array.from(atob(s), c => c.charCodeAt(0)); };
    const enc = new TextEncoder(), dec = new TextDecoder();
    const salt = unb64(envelope.salt), iv = unb64(envelope.iv), data = unb64(envelope.data);
    if (salt.length < 16 || iv.length !== 12 || data.length < 1) throw new Error('اندازه پارامترهای رمزنگاری پشتیبان نامعتبر است');
    const keyMat = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iters, hash: 'SHA-256' }, keyMat, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    try {
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
      return dec.decode(pt);
    } catch (_) {
      throw new Error('رمز عبور نادرست است یا فایل پشتیبان دستکاری شده است');
    }
  }
  const exportEncryptedJSON = async password => {
    const raw = JSON.stringify(await buildBackupEnvelopeAsync(DB.get()));
    const enc = await encryptText(raw, password);
    dl('capital-backup-enc-' + Calc.todayIso() + '.json', enc, 'application/json');
    const info = DB.recoveryInfo();
    if (!info.writeLocked && !info.storageUnavailable) await DB.commitWithLock(s => { s.settings.lastBackupAt = new Date().toISOString(); });
  };

  const importJSON = async (file, password, preReadText) => {
    if (!file) throw new Error('فایلی انتخاب نشده است');
    if (file.size && file.size > MAX_IMPORT_BYTES) throw new Error('حجم فایل پشتیبان بیش از حد مجاز (۱۰ مگابایت) است');
    const text = typeof preReadText === 'string' ? preReadText : await file.text();
    let obj;
    try { obj = JSON.parse(text); } catch (_) { throw new Error('فایل JSON معتبر نیست'); }
    if (obj && obj._encrypted) {
      const plain = await decryptText(obj, password);
      try { obj = JSON.parse(plain); } catch (_) { throw new Error('محتوای رمزگشایی‌شده معتبر نیست'); }
    }
    if (!(await verifyChecksumAsync(obj))) throw new Error('کنترل یکپارچگی (checksum) پشتیبان نامعتبر است؛ فایل ممکن است دستکاری یا ناقص باشد.');
    if (obj && '_checksum' in obj) delete obj._checksum;
    if (obj && '_checksumAlg' in obj) delete obj._checksumAlg;
    // P1-6: ذخیره snapshot خودکار درون localStorage قبل از جایگزینی
    try { DB.saveAutoSnapshot(DB.get()); } catch (_) {}
    const res = await DB.recoverWithLock(obj);
    try { if (DB.log) await DB.log('backup_import', 'بازیابی پشتیبان (' + (obj.transactions ? obj.transactions.length : 0) + ' تراکنش)'); } catch (_) {}
    return res;
  };

  return { MAX_IMPORT_BYTES, dl, safeCsvCell, buildBackupEnvelope, buildBackupEnvelopeAsync, verifyChecksum, verifyChecksumAsync, exportJSON, exportEncryptedJSON, exportCSV, exportQuarantine, importJSON };
})();
