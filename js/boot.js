/* P2-6: حفظ مقادیر فرم نیمه‌پرشده هنگام به‌روزرسانی از تب دیگر */
function snapshotForms() {
  const out = {};
  document.querySelectorAll('#view form[data-preserve]').forEach(f => {
    const key = f.dataset.preserve;
    out[key] = fd(f);
  });
  return out;
}
function restoreForms(snap) {
  if (!snap) return;
  Object.entries(snap).forEach(([key, vals]) => {
    const f = document.querySelector(`#view form[data-preserve="${key}"]`);
    if (!f) return;
    Object.entries(vals).forEach(([name, val]) => {
      const inp = f.elements[name];
      if (inp && typeof val === 'string' && !inp.readOnly) inp.value = val;
    });
  });
}

function render(opts = {}) {
  applyTheme(getTheme());
  if (getPinRecord() && !pinUnlocked) {
    const v = $('#view');
    if (v) v.innerHTML = '<div class="card"><div class="empty">برنامه قفل است. برای مشاهده اطلاعات، پین خود را وارد کنید.</div></div>';
    showLockScreen();
    return;
  }
  const preserve = opts.preserveForms ? snapshotForms() : null;
  const recovery = DB.recoveryInfo ? DB.recoveryInfo() : {};
  const swBanner = swWaiting ? '<div class="card al-info update-banner" role="status"><span>نسخه جدید برنامه آماده است.</span><button type="button" class="p" data-action="sw-reload">بارگذاری مجدد</button></div>' : '';
  const lockCapabilityBanner = DB.supportsAtomicLocks && !DB.supportsAtomicLocks() ? '<div class="card al-info" role="status"><b>هشدار هم‌زمانی</b><p>این مرورگر قفل اتمیک بین تب‌ها (Web Locks) را ارائه نمی‌کند. برای تضمین کامل هم‌زمانی، برنامه را هم‌زمان در چند تب باز نکنید.</p></div>' : '';
  const recoveryBanner = (recovery.writeLocked || recovery.storageUnavailable || recovery.storageFailure) ? `<div class="card neg" role="alert"><b>هشدار ذخیره‌سازی</b><p>${recovery.writeLocked ? 'داده ذخیره‌شده خراب یا متعلق به نسخه جدیدتر است؛ نوشتن برای جلوگیری از نابودی اطلاعات قفل شده است.' : recovery.storageUnavailable ? 'فضای ذخیره‌سازی مرورگر در دسترس نیست؛ تغییرات ذخیره نخواهند شد.' : 'ذخیره‌سازی با خطای ظرفیت یا دسترسی روبه‌رو شده است؛ ابتدا خروجی فوری بگیرید.'}</p>${recovery.corruptRaw != null ? '<button type="button" data-action="download-corrupt">دانلود داده خام</button> ' : ''}<button type="button" data-action="export-json">خروجی فوری</button> <label class="card file-btn inline-block">بازیابی پشتیبان <input type="file" accept=".json,application/json" data-change="restore-file"></label> <button type="button" data-action="fresh-recovery">شروع تازه (با حفظ نسخه خام)</button></div>` : '';
  let n = 0, pageHtml = '';
  try { n = Notif.build().length; } catch (err) { console.error('Notification build failed', err); }
  $('#bell').innerHTML = UI.icon('bell', 22) + (n ? `<em class="bd">${n}</em>` : '');
  $('#bell').setAttribute('aria-label', n ? `اعلان‌ها، ${n} اعلان جدید` : 'اعلان‌ها');
  $('#bell').title = n ? `${n} اعلان` : 'اعلان‌ها';
  nav();
  applyTheme(getTheme());
  try {
    const pageFn = { search: searchPage, dashboard, installments: instPage, capital: capitalPage, reports: reportsPage, calendar: calendarPage, notifications: notifPage, debts: debtsPage, transactions, accounts, settings }[page];
    if (typeof pageFn !== 'function') throw new Error('صفحه ناشناخته است');
    pageHtml = pageFn();
  } catch (err) {
    console.error('Page rendered in safe mode', page, err);
    recordError('render', err && err.message);
    pageHtml = `<div class="card neg" role="alert"><b>این بخش به‌دلیل ناسازگاری یک رکورد بارگذاری نشد.</b><p>اطلاعات خام حفظ شده‌اند. از پشتیبان‌گیری استفاده کنید و برای بررسی به تنظیمات بروید.</p><button type="button" data-action="go" data-id="settings">رفتن به تنظیمات و بازیابی</button></div>`;
  }
  const quarantined = (DB.get().quarantine || []).length;
  const quarantineNotice = quarantined ? `<div class="card neg" role="status"><b>${quarantined} رکورد ناسازگار قرنطینه شده است.</b><p>رکوردهای سالم در دسترس‌اند و داده‌های قرنطینه‌شده حذف نشده‌اند؛ پیش از پاک‌سازی، خروجی پشتیبان بگیرید.</p><div class="mt-6"><button type="button" data-action="export-quarantine">خروجی قرنطینه</button> <button type="button" data-action="go" data-id="settings">مدیریت در تنظیمات</button></div><details><summary>مشاهده جزئیات قرنطینه</summary><ul>${DB.get().quarantine.slice(-30).map(x => `<li>${esc(x.label)}: ${esc(x.reason)}</li>`).join('')}</ul></details></div>` : '';
  $('#view').innerHTML = swBanner + lockCapabilityBanner + recoveryBanner + quarantineNotice + `<h1 class="pt" tabindex="-1">${esc(PAGES[page] || 'نتایج جستجو')}</h1>` + pageHtml;
  UI.enhance($('#view'));
  if (preserve) restoreForms(preserve);
  if (typeof polish === 'function') polish();
  if (opts.focusHeading) {
    const h = $('#view h1.pt');
    if (h) try { h.focus({ preventScroll: true }); } catch (_) {}
  }
}

let _searchT;
const syncSearchClear = () => {
  const btn = $('#searchClear'), inp = $('#search');
  if (btn && inp) btn.hidden = !inp.value;
};
$('#search').oninput = e => {
  syncSearchClear();
  clearTimeout(_searchT);
  _searchT = setTimeout(() => {
    q = e.target.value.trim();
    if (q) go('search', false);
    else if (page === 'search') go('dashboard', false);
    else render({ preserveForms: true });
  }, 150);
};
if ($('#searchClear')) {
  $('#searchClear').onclick = () => {
    $('#search').value = '';
    q = '';
    syncSearchClear();
    if (page === 'search') go('dashboard', false);
    $('#search').focus();
  };
}
document.addEventListener('keydown', ev => {
  const tag = (ev.target && ev.target.tagName) || '';
  const editing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (ev.target && ev.target.isContentEditable);
  if (document.querySelector('.ov, .lock-screen')) return;
  if (((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') || (ev.key === '/' && !editing)) {
    ev.preventDefault();
    const s = $('#search');
    if (s) { s.focus(); s.select(); }
  }
});
const openMenu = () => { $('#side').classList.add('open'); $('#scrim').classList.add('on'); };
const closeMenu = () => { $('#side').classList.remove('open'); $('#scrim').classList.remove('on'); };
$('#scrim').onclick = closeMenu;
$('.logo').innerHTML = UI.icon('wallet', 22);
$('.si').innerHTML = UI.icon('search', 18);
$('#fab').innerHTML = UI.icon('plus', 28);
$('#fab').onclick = () => quickMenu();
$('#bell').onclick = () => go('notifications');
const PRIVACY_KEY = 'capital-manager-privacy';
const applyPrivacy = on => {
  document.body.classList.toggle('privacy-on', !!on);
  const b = $('#privacyBtn');
  if (b) {
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.innerHTML = UI.icon(on ? 'eyeOff' : 'eye', 20);
  }
};
try { applyPrivacy(localStorage.getItem(PRIVACY_KEY) === '1'); } catch (_) { applyPrivacy(false); }
if ($('#privacyBtn')) {
  $('#privacyBtn').onclick = () => {
    const next = !document.body.classList.contains('privacy-on');
    try { localStorage.setItem(PRIVACY_KEY, next ? '1' : '0'); } catch (_) {}
    applyPrivacy(next);
    toast(next ? 'مبالغ مخفی شدند' : 'مبالغ نمایش داده می‌شوند');
  };
}
$('#themeBtn').onclick = () => toggleTheme();

if (DB.onChange) {
  DB.onChange(ev => {
    if (ev.type === 'remote') {
      toast('داده در تب دیگر تغییر کرده — در حال به‌روزرسانی');
      render({ preserveForms: true });
    } else if (ev.type === 'locked') {
      toast('هشدار: ' + (ev.reason || 'ذخیره‌سازی قفل شد'));
      render({ preserveForms: true });
    }
  });
}

/* P2-11: خطاها فرو برده نمی‌شوند (return false) و پیام کاربرپسند + لاگ محلی ثبت می‌شود */
window.onerror = function (msg, src, line, col, err) {
  console.error(msg, src, line, err);
  recordError('error', (err && err.message) || msg);
  try { toast('خطای غیرمنتظره‌ای رخ داد. جزئیات در گزارش محلی خطا ذخیره شد.'); } catch (_) {}
  return false;
};
window.addEventListener('unhandledrejection', e => {
  console.error(e.reason);
  recordError('rejection', (e.reason && e.reason.message) || String(e.reason));
  try { toast('عملیات کامل نشد: ' + (e.reason && e.reason.message ? e.reason.message : 'خطای نامشخص')); } catch (_) {}
});

applyTheme(getTheme());
if (Vault.locked(DB.KEY)) {
  const v = $('#view');
  if (v) v.innerHTML = '<div class="card"><div class="empty">داده‌ها رمزنگاری شده‌اند. برای مشاهده اطلاعات، رمز داده را وارد کنید.</div></div>';
} else {
  render();
  if (getPinRecord() && !pinUnlocked) showLockScreen();
}

try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (_) {}
(function () {
  const s = DB.get().settings || {};
  const last = s.lastBackupAt;
  if (last) {
    const days = Math.floor((Date.now() - new Date(last).getTime()) / 86400000);
    if (days >= 14) setTimeout(() => toast('بیش از ' + days + ' روز از آخرین پشتیبان گذشته — لطفاً پشتیبان بگیرید'), 2000);
  }
})();

/* ثبت Service Worker با اعلان «نسخه جدید آماده است» (P2-11) */
try {
  /* همگام‌سازی خودکار از IndexedDB در صورت وجود نسخه جدیدتر */
  if (DB.restoreFromIDBIfNewer) {
    DB.restoreFromIDBIfNewer().then(updated => { if (updated && !(getPinRecord() && !pinUnlocked)) { render(); toast('اطلاعات جدیدتر از IndexedDB بازیابی شد'); } });
  }
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').then(reg => {
      if (reg.waiting) { swWaiting = reg.waiting; render({ preserveForms: true }); }
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            swWaiting = nw;
            render({ preserveForms: true });
          }
        });
      });
    }).catch(() => {});
  }
} catch (_) {}

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeMenu();
});


/* ===== رمزنگاری داده‌ها ===== */
function getVaultKeys() {
  const keys = [DB.KEY, DB.AUTOSNAP_KEY];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(DB.KEY + '-corrupt-')) keys.push(key);
    }
  } catch (e) { throw new Error('فهرست‌کردن کلیدهای حساس برای Vault ناموفق بود: ' + (e.message || e)); }
  return [...new Set(keys)];
}


function showVaultLock() {
  if (document.getElementById('vaultLock')) return;
  const VLOCK_KEY = 'capital-manager-vault-lock';
  const box = document.createElement('div');
  box.className = 'lock-screen vault-lock';
  box.id = 'vaultLock';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-labelledby', 'vault-title');
  box.innerHTML = '<form class="pk"><h2 id="vault-title">داده‌ها رمزنگاری شده‌اند</h2><label>رمز داده<input type="password" autocomplete="current-password" required></label><p class="pin-error" role="alert" aria-live="assertive"></p><div class="modal-actions"><button type="submit" class="p flex-1">باز کردن</button></div><p class="info-note">در صورت فراموشی رمز، داده رمزنگاری‌شده قابل بازیابی نیست و باید از نسخه پشتیبان قبلی استفاده کنید.</p></form>';
  const others = [...document.body.children];
  others.forEach(el => { try { el.inert = true; } catch (_) {} });
  document.body.appendChild(box);
  UI.trapFocus(box);
  const errEl = box.querySelector('p[role="alert"]');
  let fails = Number(localStorage.getItem(VLOCK_KEY + '-n')) || 0;
  let lockUntil = Number(localStorage.getItem(VLOCK_KEY)) || 0;
  let timer = null;
  const startTimer = () => {
    clearInterval(timer);
    timer = setInterval(() => {
      const left = Math.ceil((lockUntil - Date.now()) / 1000);
      if (left <= 0) { clearInterval(timer); errEl.textContent = ''; }
      else errEl.textContent = `تلاش‌های زیاد؛ لطفاً ${left} ثانیه دیگر تلاش کنید`;
    }, 500);
  };
  if (Date.now() < lockUntil) startTimer();
  box.querySelector('input').focus();
  box.querySelector('form').addEventListener('submit', async ev => {
    ev.preventDefault();
    if (Date.now() < lockUntil) {
      errEl.textContent = `تلاش‌های زیاد؛ لطفاً ${Math.ceil((lockUntil - Date.now()) / 1000)} ثانیه صبر کنید`;
      return;
    }
    try {
      const keys = getVaultKeys();
      await Vault.unlock(box.querySelector('input').value, keys);
      // پس از unlock نیز Mirror قدیمی/نیمه‌مهاجرت‌شده را ممیزی و در صورت امکان دوباره رمز می‌کنیم.
      try {
        await DB.secureVaultMirrors(keys);
        await Vault.flush();
      } catch (integrityError) {
        DB.lockForVaultIntegrity(integrityError);
        errEl.textContent = 'رمز درست است، اما وجود نسخهٔ plaintext یا نقص در IndexedDB تأیید شد. داده‌ها قفل ماندند؛ پس از بررسی فضای ذخیره‌سازی صفحه را تازه‌سازی کنید.';
        return;
      }
      clearInterval(timer);
      localStorage.removeItem(VLOCK_KEY + '-n');
      localStorage.removeItem(VLOCK_KEY);
      DB.checkRemote(); box.remove();
      others.forEach(el => { try { el.inert = false; } catch (_) {} });
      render();
      if (getPinRecord() && !pinUnlocked) showLockScreen();
    } catch (unlockError) {
      // خطای سازگاری/دادهٔ plaintext با رمز اشتباه یکی نیست؛ شمارنده brute-force فقط برای خطای رمز است.
      if (unlockError && /plaintext|رمزگذاری‌شده نیست|کلید حساس/.test(String(unlockError.message || ''))) {
        errEl.textContent = unlockError.message;
        return;
      }
      fails++;
      localStorage.setItem(VLOCK_KEY + '-n', String(fails % 5));
      if (fails >= 5) {
        lockUntil = Date.now() + 30000;
        localStorage.setItem(VLOCK_KEY, String(lockUntil));
        fails = 0;
        errEl.textContent = '۵ تلاش ناموفق؛ ورود به مدت ۳۰ ثانیه قفل شد';
        startTimer();
      } else {
        errEl.textContent = `رمز نادرست است (${5 - fails} تلاش باقی‌مانده)`;
      }
    }
  });
}
if (Vault.locked(DB.KEY)) showVaultLock();

ACTIONS['vault-toggle'] = () => safe(async () => {
  if (Vault.active()) {
    const r = await UI.ask('خاموش کردن رمزنگاری', [{ name: 'p', label: 'رمز فعلی داده', kind: 'password' }]);
    if (!r) return;
    await DB.withVaultLock(async () => {
      if (!Vault.active()) throw new Error('وضعیت Vault در تب دیگری تغییر کرده است؛ صفحه را دوباره بارگذاری کنید.');
      const keys = getVaultKeys();
      try {
        // Vault تا پایان mirror اتمیک IndexedDB فعال می‌ماند؛ شکست mirror باعث بازگشت ciphertext می‌شود.
        await Vault.disable(r.p, keys, async () => {
          if (IDBStore && IDBStore.isSupported()) await DB.syncToIDB();
        });
      } catch (e) {
        if (Vault.active()) {
          try { await DB.secureVaultMirrors(keys); await Vault.flush(); }
          catch (repairError) {
            DB.lockForVaultIntegrity(new Error('خاموش‌سازی Vault و بازگردانی mirror رمزنگاری‌شده شکست خورد: ' + (repairError.message || repairError)));
            throw new Error('یکپارچگی امنیتی مخزن قابل تأیید نیست؛ ثبت مالی قفل شد.');
          }
        }
        if (e && e.rollbackFailed) {
          DB.lockForVaultIntegrity(e);
          throw new Error('بازگردانی امن Vault کامل نشد؛ ثبت مالی قفل شد و باید نسخه پشتیبان بررسی شود.');
        }
        throw e;
      }
      DB.notifyVaultChanged(false);
    });
    toast('رمزنگاری خاموش شد و داده‌ها در مخازن قابل‌خواندن همگام شدند.');
  } else {
    const r = await UI.ask('رمزنگاری داده‌ها — فراموشی رمز یعنی از دست رفتن داده‌ها؛ اول پشتیبان بگیرید', [{ name: 'a', label: 'رمز جدید (حداقل ۸ کاراکتر)', kind: 'password' }, { name: 'b', label: 'تکرار رمز', kind: 'password' }]);
    if (!r) return;
    if (r.a !== r.b) throw new Error('دو رمز یکسان نیستند');
    await DB.withVaultLock(async ({ revision }) => {
      if (Vault.active()) throw new Error('Vault در تب دیگری فعال شده است؛ صفحه را دوباره بارگذاری کنید.');
      if (!Number.isSafeInteger(revision) || revision !== DB.get().rev) throw new Error('Revision داده در زمان مهاجرت تغییر کرده است؛ دوباره تلاش کنید.');
      const keys = getVaultKeys();
      try {
        await Vault.enable(r.a, keys);
        await DB.secureVaultMirrors(keys);
        await Vault.flush();
        // کنترل نهایی: داده اصلی و snapshot باید ciphertext باشند و هیچ کلید حساس اضافه‌ای باقی نماند.
        for (const key of keys) {
          const raw = localStorage.getItem(key);
          if (raw != null && !raw.startsWith('E1:')) throw new Error('نسخه plaintext در localStorage باقی مانده است: ' + key);
        }
      } catch (migrationError) {
        if (Vault.active()) {
          try {
            // بازگردانی، هم localStorage و هم mirror IDB را به وضعیت plaintext قبلی برمی‌گرداند.
            await Vault.disable(null, keys, async () => {
              if (IDBStore && IDBStore.isSupported()) await DB.syncToIDB();
            });
          } catch (rollbackError) {
            DB.lockForVaultIntegrity(new Error('مهاجرت Vault شکست خورد و rollback نیز کامل نشد: ' + (rollbackError.message || rollbackError)));
            throw new Error('وضعیت امنیتی ذخیره‌سازی قابل تضمین نیست. ثبت مالی قفل شد؛ صفحه را نبندید و از خروجی/بازیابی پشتیبان کمک بگیرید.');
          }
        }
        if (migrationError && migrationError.rollbackFailed) {
          DB.lockForVaultIntegrity(migrationError);
          throw new Error('بازگردانی اولیه Vault شکست خورد؛ ثبت مالی قفل شد.');
        }
        throw new Error('Vault فعال نشد؛ داده‌های حساس در مخزن اصلی به حالت قبل برگشتند. علت: ' + (migrationError.message || migrationError));
      }
      DB.notifyVaultChanged(true);
    });
    toast('رمزنگاری روشن شد؛ نسخه‌های حساس IndexedDB نیز تأیید شدند.');
  }
  render();
});

document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key && e.key.toLowerCase() === 'k') {
    const tag = (e.target && e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea') return;
    e.preventDefault();
    if (typeof go === 'function') go('search');
    setTimeout(() => {
      const inp = document.querySelector('#search') || document.querySelector('#view input[type="search"], #view input[name="q"], #view input[type="text"]');
      if (inp && typeof inp.focus === 'function') inp.focus();
    }, 30);
  }
});

window.addEventListener('pagehide', () => {
  if (typeof DB !== 'undefined' && typeof DB.flushIDB === 'function') {
    DB.flushIDB().catch(err => console.warn('flushIDB on pagehide:', err));
  }
});
