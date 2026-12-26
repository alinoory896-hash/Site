/* مسیریابی و رندر صفحات — بدون inline style و فقط با data-action صریح */
const $ = s => document.querySelector(s);
const esc = Calc.esc;
const toast = (m, ms) => UI.toast(m, ms);
const money = n => (n < 0 ? Calc.fmtSigned(n) : Calc.fmt(n)) + ' ' + esc(DB.get().settings.unit || 'تومان');
const safe = async fn => { try { await fn(); } catch (e) { toast(e && e.message ? e.message : 'عملیات انجام نشد'); } };

const THEME_KEY = 'capital-manager-theme';
const APP_NAME = 'Capital Manager | مدیریت سرمایه';
const PIN_KEY = 'capital-manager-pin-v1';
const ERR_LOG_KEY = 'capital-manager-errors';
const PIN_LOCK_KEY = 'capital-manager-pin-lock';

let page = 'dashboard', q = '';
let EDIT = null, TXPAGE = 0, TXPAGE_SIZE = 50, TXF = { type: '', accountId: '', sort: 'newest', minAmt: '', maxAmt: '', from: '', to: '' };
let SHOW_ARCHIVED_ACC = false, SHOW_VOIDED = false;
let openC = null;
let RF = { id: 'income', from: '', to: '', type: '', category: '', accountId: '', party: '', status: '' }, lastRes = null;
const _j = Calc.toJalali(...Calc.todayIso().split('-').map(Number));
let CAL = { y: _j[0], m: _j[1], sel: Calc.todayIso() };
let pinUnlocked = false;
let swWaiting = null;

/* P2-9: مدیریت تم در کلید جداگانه (بدون commit مالی و بدون افزایش rev) */
const darkQuery = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
function themePref() {
  try { return localStorage.getItem(THEME_KEY); } catch (_) { return null; }
}
function getTheme() {
  const saved = themePref();
  if (saved === 'system') return darkQuery && darkQuery.matches ? 'dark' : 'light';
  if (saved === 'dark' || saved === 'light' || saved === 'hc') return saved;
  // مهاجرت یک‌باره از settings.theme نسخه‌های قدیمی؛ پس از آن THEME_KEY تنها مرجع تم است.
  const legacy = DB.get().settings.theme;
  const migrated = legacy === 'dark' || legacy === 'hc' ? legacy : 'light';
  try { localStorage.setItem(THEME_KEY, migrated); } catch (err) { console.warn('theme preference migration failed:', err); }
  return migrated;
}
function setThemePreference(choice) {
  if (!['light', 'dark', 'hc', 'system'].includes(choice)) throw new Error('ترجیح ظاهری نامعتبر است');
  try { localStorage.setItem(THEME_KEY, choice); }
  catch (err) { throw new Error('ذخیره ترجیح ظاهری در این مرورگر ممکن نیست: ' + (err && err.message || err)); }
  applyTheme(getTheme());
}
function applyTheme(t) {
  const theme = t === 'hc' ? 'hc' : t === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme;
  const tb = document.getElementById('themeBtn');
  if (tb) {
    tb.innerHTML = UI.icon(theme === 'dark' || theme === 'hc' ? 'sun' : 'moon', 20);
    const mode = themePref() === 'system' ? 'هماهنگ با سیستم' : theme === 'dark' ? 'تیره' : theme === 'hc' ? 'کنتراست بالا' : 'روشن';
    tb.title = `قالب فعلی: ${mode}؛ برای تغییر کلیک کنید`;
    tb.setAttribute('aria-label', tb.title);
  }
  const meta = document.getElementById('themeColorMeta');
  if (meta) meta.setAttribute('content', theme === 'hc' ? '#000000' : theme === 'dark' ? '#111318' : '#F7F8FC');
}
function toggleTheme() {
  const pref = themePref() || getTheme();
  const choice = pref === 'light' ? 'dark' : pref === 'dark' ? 'system' : 'light';
  setThemePreference(choice);
  if (UI.toast) UI.toast('قالب: ' + { light: 'روشن', dark: 'تیره', system: 'هماهنگ با سیستم' }[choice]);
}
if (darkQuery && darkQuery.addEventListener) darkQuery.addEventListener('change', () => { if (themePref() === 'system') applyTheme(getTheme()); });

/* P2-11: ثبت محلی خطاها بدون بلعیدن آن‌ها */
function recordError(kind, msg) {
  try {
    const vaultOn = typeof Vault !== 'undefined' && Vault.active && Vault.active();
    const safeMsg = vaultOn ? '[مخفی — رمزنگاری داده‌ها فعال است]' : String(msg || '').slice(0, 300);
    const list = JSON.parse(localStorage.getItem(ERR_LOG_KEY) || '[]');
    list.push({ at: new Date().toISOString(), kind, msg: safeMsg });
    localStorage.setItem(ERR_LOG_KEY, JSON.stringify(list.slice(-30)));
  } catch (_) {}
}

/* P3-5: قفل اختیاری PIN با Web Crypto (PBKDF2 SHA-256) */
function getPinRecord() {
  try { const raw = localStorage.getItem(PIN_KEY); return raw ? JSON.parse(raw) : null; }
  catch (_) { return null; }
}
async function hashPin(pin, saltHex) {
  const enc = new TextEncoder();
  const salt = saltHex
    ? new Uint8Array(saltHex.match(/.{1,2}/g).map(b => parseInt(b, 16)))
    : crypto.getRandomValues(new Uint8Array(16));
  const keyMat = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' }, keyMat, 256);
  const hashHex = [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, '0')).join('');
  const outSalt = [...salt].map(b => b.toString(16).padStart(2, '0')).join('');
  return { salt: outSalt, hash: hashHex };
}
function showLockScreen() {
  if (document.getElementById('pinLock')) return;
  const ov = document.createElement('div');
  ov.id = 'pinLock';
  ov.className = 'lock-screen';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.setAttribute('aria-labelledby', 'pin-title');
  ov.innerHTML = `<form class="pk" id="pinForm">
    <b id="pin-title">قفل برنامه</b>
    <p class="confirm-msg">برای باز کردن «مدیریت سرمایه» پین خود را وارد کنید.</p>
    <label>رمز پین<input name="pin" type="password" inputmode="text" autocomplete="off" required></label>
    <p class="pin-error" id="pinError" role="alert" aria-live="assertive"></p>
    <div class="modal-actions"><button type="submit" class="p flex-1">ورود</button></div>
    <p class="info-note">توجه: هش پین در همین مرورگر ذخیره می‌شود و جایگزین امنیت سیستم‌عامل نیست.</p>
  </form>`;
  let pinFails = Number(localStorage.getItem(PIN_LOCK_KEY + '-n')) || 0;
  let pinLockUntil = Number(localStorage.getItem(PIN_LOCK_KEY)) || 0;
  let lockTimer = null;
  UI.lockScroll();
  document.body.appendChild(ov);
  UI.trapFocus(ov);
  const errEl = ov.querySelector('#pinError');
  const pinInp = ov.querySelector('input[name="pin"]');
  const showPinErr = msg => {
    if (errEl) errEl.textContent = msg;
    if (pinInp) pinInp.setAttribute('aria-invalid', msg ? 'true' : 'false');
  };
  const startCountdown = () => {
    clearInterval(lockTimer);
    lockTimer = setInterval(() => {
      const left = Math.ceil((pinLockUntil - Date.now()) / 1000);
      if (left <= 0) { clearInterval(lockTimer); showPinErr(''); }
      else showPinErr(`ورود قفل است؛ لطفاً ${left} ثانیه دیگر تلاش کنید`);
    }, 500);
  };
  ov.querySelector('#pinForm').onsubmit = async ev => {
    ev.preventDefault();
    if (Date.now() < pinLockUntil) {
      const secs = Math.ceil((pinLockUntil - Date.now()) / 1000);
      const msg = `تلاش‌های زیاد؛ لطفاً ${secs} ثانیه صبر کنید`;
      showPinErr(msg); toast(msg);
      return;
    }
    const pin = new FormData(ev.target).get('pin') || '';
    const rec = getPinRecord();
    if (!rec) { clearInterval(lockTimer); ov.remove(); UI.unlockScroll(); pinUnlocked = true; render(); return; }
    try {
      const check = await hashPin(String(pin), rec.salt);
      if (check.hash === rec.hash) {
        clearInterval(lockTimer);
        localStorage.removeItem(PIN_LOCK_KEY + '-n');
        pinUnlocked = true;
        ov.remove();
        UI.unlockScroll();
        render();
      } else {
        pinFails++;
        localStorage.setItem(PIN_LOCK_KEY + '-n', String(pinFails % 5));
        if (pinFails >= 5) {
          pinLockUntil = Date.now() + 30000;
          localStorage.setItem(PIN_LOCK_KEY, String(pinLockUntil));
          pinFails = 0;
          const msg = '۵ تلاش ناموفق؛ ورود به مدت ۳۰ ثانیه قفل شد';
          showPinErr(msg); toast(msg); startCountdown();
        } else {
          const msg = `پین نادرست است (${5 - pinFails} تلاش باقی‌مانده)`;
          showPinErr(msg); toast(msg);
        }
      }
    } catch (_) {
      showPinErr('خطا در بررسی پین');
      toast('خطا در بررسی پین');
    }
  };
  if (Date.now() < pinLockUntil) startCountdown();
  const inp = ov.querySelector('input');
  if (inp) inp.focus();
}

async function askOldPin() {
  const rec = getPinRecord();
  if (!rec) return true;
  if (Date.now() < Number(localStorage.getItem(PIN_LOCK_KEY))) throw new Error('کمی بعد دوباره تلاش کنید');
  const r = await UI.ask('تأیید پین فعلی', [{ name: 'old', label: 'پین فعلی', kind: 'password' }]);
  if (!r) return false;
  if ((await hashPin(r.old, rec.salt)).hash !== rec.hash) { const n = (Number(localStorage.getItem(PIN_LOCK_KEY + '-n')) || 0) + 1;
    localStorage.setItem(PIN_LOCK_KEY + '-n', String(n % 5));
    if (n >= 5) localStorage.setItem(PIN_LOCK_KEY, String(Date.now() + 30000));
    throw new Error('پین فعلی نادرست است'); }
  localStorage.removeItem(PIN_LOCK_KEY + '-n');
  return true;
}
/* قفل خودکار پس از ۵ دقیقه بیکاری یا ماندن در پس‌زمینه */
let lastActive = Date.now(), idleWarned = false;
const checkIdle = () => {
  const lockedMode = (pinUnlocked && getPinRecord()) || Vault.active();
  if (!lockedMode) return;
  const elapsed = Date.now() - lastActive;
  if (elapsed > 300000) location.reload();
  else if (elapsed > 270000 && !idleWarned) { idleWarned = true; toast('برنامه پس از ۳۰ ثانیه بیکاری به‌صورت خودکار قفل می‌شود.'); }
};
['pointerdown', 'keydown', 'input', 'scroll'].forEach(ev => document.addEventListener(ev, () => { checkIdle(); lastActive = Date.now(); idleWarned = false; }, true));
document.addEventListener('visibilitychange', checkIdle);
setInterval(checkIdle, 15000);

const fd = f => Object.fromEntries(new FormData(f));
const accOpts = (includeArchived = false) => Accounts.all(includeArchived).map(a => `<option value="${esc(a.id)}">${esc(a.name)}${a.archived ? ' (بایگانی)' : ''}</option>`).join('');
const accList = () => Accounts.active().map(a => [a.id, a.name]);
const jNow = () => Calc.isoToJ(Calc.todayIso());

function nav() {
  const ic = { dashboard: 'dashboard', transactions: 'receipt', debts: 'handshake', installments: 'payments', capital: 'account_balance', calendar: 'event', notifications: 'bell', reports: 'analytics', accounts: 'wallet', settings: 'settings' };
  $('#nav').innerHTML = Object.entries(PAGES).map(([k, v]) => `<a class="${k === page ? 'on' : ''}" href="#${k}"${k === page ? ' aria-current="page"' : ''} data-action="go" data-id="${k}">${UI.icon(ic[k], 20)}${v}</a>`).join('');
  $('#appName').textContent = 'مدیریت سرمایه';
  document.title = APP_NAME;
  $('#tabs').innerHTML = [['dashboard', 'dashboard', 'داشبورد'], ['transactions', 'receipt', 'تراکنش'], ['gap'], ['installments', 'payments', 'اقساط'], ['menu', 'menu', 'منو']]
    .map(t => t[0] === 'gap' ? '<span class="gap"></span>' : `<a class="${t[0] === page || (t[0] === 'menu' && !['dashboard', 'transactions', 'installments'].includes(page)) ? 'on' : ''}" href="${t[0] === 'menu' ? '#' : ('#' + t[0])}"${t[0] === page ? ' aria-current="page"' : ''} data-action="${t[0] === 'menu' ? 'menu' : 'go'}" data-id="${t[0]}">${UI.icon(t[1], 22)}<span>${t[2]}</span></a>`).join('');
}

/* P3-3: pushState برای تغییر صفحه و حفظ تاریخچه مرورگر */
function go(p, focusHeading = true) {
  if (!PAGES[p] && p !== 'search') p = 'dashboard';
  page = p;
  if (p !== 'search') { q = ''; if ($('#search')) $('#search').value = ''; }
  closeMenu();
  const targetHash = p === 'search' ? '#search' : '#' + p;
  if (location.hash !== targetHash) {
    try { history.pushState({ page: p }, '', targetHash); } catch (_) { try { location.hash = targetHash; } catch (__) {} }
  }
  render({ focusHeading });
}
window.addEventListener('popstate', () => {
  const h = (location.hash || '#dashboard').slice(1);
  if ((PAGES[h] || h === 'search') && h !== page) { page = h; render({ focusHeading: true }); }
});
window.addEventListener('hashchange', () => {
  const h = (location.hash || '#dashboard').slice(1);
  if ((PAGES[h] || h === 'search') && h !== page) { page = h; render({ focusHeading: true }); }
});

