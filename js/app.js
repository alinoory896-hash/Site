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
const PAGES = {
  dashboard: 'داشبورد',
  transactions: 'تراکنش‌ها',
  debts: 'مطالبات و بدهی‌ها',
  installments: 'اقساط',
  capital: 'سرمایه و دارایی‌ها',
  calendar: 'تقویم مالی',
  notifications: 'اعلان‌ها',
  reports: 'گزارش‌ها',
  accounts: 'حساب‌ها',
  settings: 'تنظیمات و پشتیبانی'
};

let page = 'dashboard', q = '';
let EDIT = null, TXPAGE = 0, TXPAGE_SIZE = 50, TXF = { type: '', accountId: '', sort: 'newest', minAmt: '', maxAmt: '', from: '', to: '' };
let SHOW_ARCHIVED_ACC = false;
let openC = null;
let RF = { id: 'income', from: '', to: '', type: '', category: '', accountId: '', party: '', status: '' }, lastRes = null;
const _j = Calc.toJalali(...Calc.todayIso().split('-').map(Number));
let CAL = { y: _j[0], m: _j[1], sel: Calc.todayIso() };
let pinUnlocked = false;
let swWaiting = null;

/* P2-9: مدیریت تم در کلید جداگانه (بدون commit مالی و بدون افزایش rev) */
function getTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch (_) {}
  const legacy = DB.get().settings.theme;
  return legacy === 'dark' ? 'dark' : 'light';
}
function applyTheme(t) {
  const theme = t === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme;
  const meta = document.getElementById('themeColorMeta');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0A1226' : '#0B1B3A');
}
function toggleTheme() {
  const next = getTheme() === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem(THEME_KEY, next); } catch (_) {}
  try { const info = DB.recoveryInfo ? DB.recoveryInfo() : {}; if (!info.writeLocked && !info.storageUnavailable) DB.commitWithLock(st => { st.settings.theme = next; }); } catch (_) {}
  applyTheme(next);
}

/* P2-11: ثبت محلی خطاها بدون بلعیدن آن‌ها */
function recordError(kind, msg) {
  try {
    const list = JSON.parse(localStorage.getItem(ERR_LOG_KEY) || '[]');
    list.push({ at: new Date().toISOString(), kind, msg: String(msg || '').slice(0, 300) });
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
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, keyMat, 256);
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
  let pinFails = 0;
  let pinLockUntil = 0;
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
        pinFails = 0;
        pinUnlocked = true;
        ov.remove();
        UI.unlockScroll();
        render();
      } else {
        pinFails++;
        if (pinFails >= 5) {
          pinLockUntil = Date.now() + 30000;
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
  const inp = ov.querySelector('input');
  if (inp) inp.focus();
}

const fd = f => Object.fromEntries(new FormData(f));
const accOpts = (includeArchived = false) => Accounts.all(includeArchived).map(a => `<option value="${a.id}">${esc(a.name)}${a.archived ? ' (بایگانی)' : ''}</option>`).join('');
const accList = () => Accounts.active().map(a => [a.id, a.name]);
const jNow = () => Calc.isoToJ(Calc.todayIso());

function nav() {
  const ic = { dashboard: 'home', transactions: 'swap', debts: 'users', installments: 'card', capital: 'trend', calendar: 'calendar', notifications: 'bell', reports: 'chart', accounts: 'wallet', settings: 'settings' };
  $('#nav').innerHTML = Object.entries(PAGES).map(([k, v]) => `<a class="${k === page ? 'on' : ''}" href="#${k}"${k === page ? ' aria-current="page"' : ''} data-action="go" data-id="${k}">${UI.icon(ic[k], 20)}${v}</a>`).join('');
  $('#appName').textContent = 'مدیریت سرمایه';
  document.title = APP_NAME;
  $('#tabs').innerHTML = [['dashboard', 'home', 'داشبورد'], ['transactions', 'swap', 'تراکنش'], ['gap'], ['installments', 'card', 'اقساط'], ['menu', 'menu', 'منو']]
    .map(t => t[0] === 'gap' ? '<span class="gap"></span>' : `<a class="${t[0] === page ? 'on' : ''}" href="${t[0] === 'menu' ? '#' : ('#' + t[0])}"${t[0] === page ? ' aria-current="page"' : ''} data-action="${t[0] === 'menu' ? 'menu' : 'go'}" data-id="${t[0]}">${UI.icon(t[1], 22)}<span>${t[2]}</span></a>`).join('');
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
  if (PAGES[h] || h === 'search') { page = h; render({ focusHeading: true }); }
});
window.addEventListener('hashchange', () => {
  const h = (location.hash || '#dashboard').slice(1);
  if ((PAGES[h] || h === 'search') && h !== page) { page = h; render({ focusHeading: true }); }
});
(function () {
  const h = (location.hash || '').slice(1);
  if (PAGES[h]) page = h;
})();

/* نمودار میله‌ای ماهانه با SVG بدون inline style (P2-12) */
function monthlyBarSvg(m) {
  if (!m.length) return '<small>داده‌ای نیست</small>';
  const mx = Math.max(1, ...m.flatMap(x => [x.i, x.e]));
  const w = 420, h = 140, padB = 22, barArea = h - padB - 10;
  const slot = w / m.length, bw = Math.min(22, slot * 0.34);
  const bars = m.map((x, idx) => {
    const cx = idx * slot + slot / 2;
    const ih = Math.max(2, Math.round((x.i / mx) * barArea));
    const eh = Math.max(2, Math.round((x.e / mx) * barArea));
    return `<rect x="${(cx - bw - 1).toFixed(1)}" y="${(h - padB - ih).toFixed(1)}" width="${bw.toFixed(1)}" height="${ih}" rx="4" fill="var(--ok)"><title>درآمد ${esc(x.k)}: ${Calc.fmt(x.i)}</title></rect>` +
      `<rect x="${(cx + 1).toFixed(1)}" y="${(h - padB - eh).toFixed(1)}" width="${bw.toFixed(1)}" height="${eh}" rx="4" fill="var(--bad)"><title>هزینه ${esc(x.k)}: ${Calc.fmt(x.e)}</title></rect>` +
      `<text x="${cx.toFixed(1)}" y="${h - 6}" font-size="10" text-anchor="middle" fill="var(--mut)">${esc(x.k)}</text>`;
  }).join('');
  return `<svg class="bar-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="نمودار درآمد و هزینه ماهانه">${bars}</svg>`;
}

/* ===== بودجه ماهانه، تراکنش دوره‌ای، اهداف پس‌انداز و یادآوری بدهی (v17) ===== */
function pushAudit(s, action, detail) {
  if (DB.pushAudit) return DB.pushAudit(s, action, detail);
}
function currentMonthKeyJ() {
  const iso = Calc.todayIso();
  const [jy, jm] = Calc.toJalali(+iso.slice(0, 4), +iso.slice(5, 7), +iso.slice(8, 10));
  return `${jy}-${String(jm).padStart(2, '0')}`;
}
function budgetSummary() {
  const st = DB.get();
  const budgets = st.budgets && typeof st.budgets === 'object' ? st.budgets : {};
  const keys = Object.keys(budgets).filter(k => Number.isSafeInteger(budgets[k]) && budgets[k] > 0);
  if (!keys.length) return [];
  const mk = currentMonthKeyJ();
  const spent = {};
  for (const t of (st.transactions || [])) {
    if (!t || t.voidedAt || t.type !== 'expense' || !t.date || !Calc.isValidIso(t.date)) continue;
    const [ty, tm] = Calc.toJalali(+t.date.slice(0, 4), +t.date.slice(5, 7), +t.date.slice(8, 10));
    if (`${ty}-${String(tm).padStart(2, '0')}` !== mk) continue;
    const cat = String(t.category || '').trim();
    if (cat && Number.isSafeInteger(t.amount) && t.amount > 0) {
      const next = (spent[cat] || 0) + t.amount;
      if (Number.isSafeInteger(next)) spent[cat] = next;
    }
  }
  return keys.map(cat => {
    const limit = budgets[cat];
    const used = spent[cat] || 0;
    const pct = Math.round((used / limit) * 100);
    const level = pct >= 100 ? 'over' : pct >= 80 ? 'warn' : 'ok';
    return { cat, limit, used, rem: limit - used, pct, level };
  });
}
function budgetsDashboardCard() {
  const items = budgetSummary();
  if (!items.length) return '';
  return `<div class="card"><b>بودجه ماهانه دسته‌ها</b><div class="budget-list">${items.map(b => {
    const badge = b.level === 'over'
      ? '<span class="st chip-bad">عبور از سقف</span>'
      : b.level === 'warn'
        ? '<span class="st chip-warn">هشدار ۸۰٪+</span>'
        : '<span class="st chip-ok">در محدوده</span>';
    const remTxt = b.rem >= 0 ? `مانده: ${money(b.rem)}` : `اضافه‌خرج: ${money(-b.rem)}`;
    return `<div class="budget-item">
      <div class="budget-head"><b>${esc(b.cat)}</b>${badge}</div>
      <progress class="budget-progress ${b.level === 'ok' ? '' : b.level}" value="${Math.min(100, b.pct)}" max="100" aria-label="پیشرفت بودجه ${esc(b.cat)}"></progress>
      <div class="budget-meta"><span>${money(b.used)} از ${money(b.limit)} (${b.pct}٪)</span><span>${remTxt}</span></div>
    </div>`;
  }).join('')}</div></div>`;
}
function budgetSettingsCard() {
  const budgets = DB.get().budgets || {};
  const entries = Object.entries(budgets).filter(([, v]) => Number.isSafeInteger(v) && v > 0);
  const expCats = Cats.get('expense');
  const opts = expCats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
  return `<div class="card"><b>بودجه ماهانه دسته‌های هزینه</b>
    <form class="f mt-8" data-submit="set-budget">
      <label>دسته هزینه${expCats.length ? `<select name="category">${opts}</select>` : `<input name="category" maxlength="80" placeholder="مثلاً خوراک" required>`}</label>
      <label>سقف ماهانه<input name="limit" data-kind="money" inputmode="numeric" placeholder="مبلغ" required></label>
      <button type="submit" class="p">ذخیره بودجه</button>
    </form>
    ${entries.length ? `<div class="budget-list">${entries.map(([k, v]) => `<div class="budget-item"><div class="budget-head"><b>${esc(k)}</b><span>${money(v)}</span><button type="button" class="d" data-action="del-budget" data-id="${esc(k)}">حذف</button></div></div>`).join('')}</div>` : '<p class="info-note">هنوز بودجه‌ای تعریف نشده است.</p>'}
  </div>`;
}
function nextRecurringDate(iso, period) {
  if (period === 'weekly') return Calc.addDays(iso, 7);
  const [jy, jm, jd] = Calc.toJalali(+iso.slice(0, 4), +iso.slice(5, 7), +iso.slice(8, 10));
  let ny = jy, nm = jm + 1;
  if (nm > 12) { nm = 1; ny++; }
  const maxD = Calc.monthDaysJ(ny, nm);
  const nd = Math.min(jd, maxD);
  const [gy, gm, gd] = Calc.toGregorian(ny, nm, nd);
  return `${gy}-${String(gm).padStart(2, '0')}-${String(gd).padStart(2, '0')}`;
}
function recurringCard() {
  const list = (DB.get().recurring || []).slice().sort((a, b) => String(a.nextDate).localeCompare(String(b.nextDate)));
  const today = Calc.todayIso();
  const cats = [...new Set([...Cats.get('expense'), ...Cats.get('income')])].map(c => `<option value="${esc(c)}">`).join('');
  const hasActiveAcc = Accounts.active().length > 0;
  return `<div class="card"><b>تراکنش‌های دوره‌ای (هفتگی / ماهانه)</b>
    ${!hasActiveAcc ? '<p class="info-note">برای افزودن تراکنش دوره‌ای، ابتدا یک حساب فعال در بخش «حساب‌ها» بسازید.</p>' : ''}
    <form class="f mt-8" data-submit="add-recurring">
      <label>نوع<select name="kind"><option value="expense">هزینه دوره‌ای</option><option value="income">درآمد دوره‌ای</option></select></label>
      <label>عنوان<input name="title" maxlength="120" placeholder="مثلاً اجاره یا حقوق" required></label>
      <label>مبلغ<input name="amount" inputmode="numeric" required></label>
      <label>دوره<select name="period"><option value="monthly">ماهانه</option><option value="weekly">هفتگی</option></select></label>
      <label>حساب<select name="accountId">${accOpts(false)}</select></label>
      <label>تاریخ شروع / سررسید بعدی<input name="nextDate" data-kind="date" value="${Calc.isoToJ(CAL.sel)}"></label>
      <label>دسته<input name="category" list="recCatList" maxlength="80"></label><datalist id="recCatList">${cats}</datalist>
      <button type="submit" class="p"${hasActiveAcc ? '' : ' disabled'}>افزودن</button>
    </form>
    ${list.length ? `<div class="rec-list">${list.map(r => {
      const due = r.nextDate <= today;
      return `<div class="rec-item">
        <div class="rec-head"><b>${esc(r.title)}</b>${due ? '<span class="st chip-warn">سررسید رسیده</span>' : '<span class="st chip-muted">' + (r.period === 'weekly' ? 'هفتگی' : 'ماهانه') + '</span>'}</div>
        <div class="rec-meta"><span>${r.kind === 'income' ? 'درآمد' : 'هزینه'} · ${money(r.amount)} · ${esc(Accounts.name(r.accountId))}</span><span>سررسید: ${Calc.isoToJ(r.nextDate)}</span></div>
        <div class="rec-actions">
          <button type="button" class="p" data-action="record-recurring" data-id="${r.id}">ثبت این دوره</button>
          <button type="button" class="d" data-action="del-recurring" data-id="${r.id}">حذف</button>
        </div>
      </div>`;
    }).join('')}</div>` : '<p class="info-note">تراکنش دوره‌ای ثبت نشده است.</p>'}
  </div>`;
}
function goalsCard() {
  const list = DB.get().goals || [];
  return `<div class="card"><b>اهداف پس‌انداز</b>
    <form class="f mt-8" data-submit="add-goal">
      <label>عنوان هدف<input name="title" maxlength="120" placeholder="مثلاً خرید لپ‌تاپ" required></label>
      <label>مبلغ هدف<input name="target" data-kind="money" inputmode="numeric" required></label>
      <label>موجودی اولیه پس‌انداز<input name="saved" data-kind="money" inputmode="numeric" value="0"></label>
      <label>حساب منبع (اگر موجودی اولیه بیشتر از ۰ باشد)<select name="accountId"><option value="">— بدون موجودی اولیه —</option>${accOpts(false)}</select></label>
      <button type="submit" class="p">افزودن هدف</button>
    </form>
    ${list.length ? `<div class="goal-list">${list.map(g => {
      const pct = Math.min(100, Math.round((g.saved / g.target) * 100));
      const rem = Math.max(0, g.target - g.saved);
      const done = g.saved >= g.target;
      return `<div class="goal-item">
        <div class="goal-head"><b>${esc(g.title)}</b>${done ? '<span class="st chip-ok">تکمیل شده</span>' : `<span class="st chip-muted">${pct}٪</span>`}</div>
        <progress class="budget-progress" value="${pct}" max="100" aria-label="پیشرفت هدف ${esc(g.title)}"></progress>
        <div class="goal-meta"><span>${money(g.saved)} از ${money(g.target)}</span><span>مانده: ${money(rem)}</span></div>
        <div class="goal-actions">
          <button type="button" class="p" data-action="topup-goal" data-id="${g.id}">افزودن پس‌انداز</button>
          <button type="button" data-action="withdraw-goal" data-id="${g.id}"${g.saved > 0 ? '' : ' disabled'}>برداشت از پس‌انداز</button>
          <button type="button" class="d" data-action="del-goal" data-id="${g.id}">حذف</button>
        </div>
      </div>`;
    }).join('')}</div>` : '<p class="info-note">هنوز هدف پس‌اندازی ثبت نشده است.</p>'}
  </div>`;
}
function debtReminderText(d) {
  const unit = (DB.get().settings && DB.get().settings.unit) || 'تومان';
  const rem = Debts.rem(d);
  const label = d.kind === 'recv' ? 'مطالبه' : 'بدهی';
  const due = d.due ? ` (سررسید: ${Calc.isoToJ(d.due)})` : '';
  return `یادآوری ${label} — طرف حساب: ${d.party} | مبلغ باقی‌مانده: ${Calc.fmt(rem)} ${unit}${due}`;
}

function dashboard() {
  if (!DB.get().accounts.length) {
    return `<div class="card empty-welcome">
      <h2>خوش آمدید به مدیریت سرمایه</h2>
      <p>همه اطلاعات شما کاملاً آفلاین و روی همین مرورگر ذخیره می‌شود. برای شروع این مراحل را دنبال کنید:</p>
      <div class="onboard-steps">
        <div class="onboard-step"><b>۱. ساخت اولین حساب</b><small>بانک، صندوق نقدی یا کیف‌پول خود را تعریف کنید.</small></div>
        <div class="onboard-step"><b>۲. ثبت سرمایه یا تراکنش</b><small>درآمد، هزینه یا موجودی اولیه را ثبت کنید.</small></div>
        <div class="onboard-step"><b>۳. پشتیبان‌گیری منظم</b><small>از بخش تنظیمات هر زمان خروجی پشتیبان JSON یا رمزگذاری‌شده بگیرید.</small></div>
      </div>
      <div class="modal-actions">
        <button type="button" class="p" data-action="go" data-id="accounts">ساخت اولین حساب</button>
      </div>
    </div>`;
  }
  const s = Dash.stats(), m = Dash.monthly(6), c = Dash.compare();
  const ch = c.prev.n ? Math.round((c.cur.n - c.prev.n) * 100 / Math.abs(c.prev.n)) : null;
  const kpi = (ic, tone, l, v, cls = '') => `<div class="kpi"><span class="chip ${tone}">${UI.icon(ic, 20)}</span><small>${l}</small><b class="${cls}">${v}</b></div>`;
  const row = r => `<div>${esc(r.c.title)} - قسط ${r.i.n} - ${Calc.isoToJ(r.i.due)} - ${money(Inst.rem(r.i))}</div>`;
  return `<div class="hero"><small>مجموع موجودی حساب‌ها (نقد)</small><div class="big">${money(s.capital)}</div>
  <small>ارزش خالص کل (نقد + دارایی‌های غیرنقدی + مطالبات − بدهی‌ها): <b>${money(s.nw.netWorth)}</b></small><br>
  <small>سود عملیاتی ماه جاری${ch === null ? '' : `<em>${ch >= 0 ? '+' : ''}${ch}٪ نسبت به ماه قبل</em>`}</small>
  <div class="mini"><div><small>درآمد ماه</small><b>${money(s.mi)}</b></div><div><small>هزینه ماه</small><b>${money(s.me)}</b></div><div><small>سود/زیان عملیاتی ماه</small><b>${money(s.mnet)}</b></div></div></div>
  <div class="grid kpi-grid-main">
    ${kpi('arrowDown', 'ok', 'درآمد کل', money(s.inc), 'pos')}
    ${kpi('arrowUp', 'bad', 'هزینه کل', money(s.exp), 'neg')}
    ${kpi('trend', 'g', 'سود عملیاتی (درآمد − هزینه)', money(s.net), s.net >= 0 ? 'pos' : 'neg')}
    ${kpi('trend', 'ok', 'سود تحقق‌یافته اقساط', money(s.realizedProfit), 'pos')}
    ${kpi('bell', 'bad', 'اقساط معوق', s.overdue.length, 'neg')}
    ${kpi('users', 'ok', 'مطالبات باز', money(s.nw.recv))}
    ${kpi('card', 'bad', 'بدهی‌ها', money(s.nw.liab))}
  </div>
  <div class="grid mt-10">
    ${kpi('check', 'ok', 'اقساط دریافت‌شده', money(s.paidRecv || 0), 'pos')}
    ${kpi('check', 'bad', 'اقساط پرداخت‌شده', money(s.paidPay || 0))}
    ${kpi('clock', 'n', 'مانده دریافتنی', money(s.remRecv || 0))}
    ${kpi('clock', 'bad', 'مانده پرداختنی', money(s.remPay || 0))}
    ${kpi('calendar', 'g', 'نزدیک سررسید', s.soon.length)}
  </div>
  <p class="muted-note"><span class="legend-swatch legend-ok"></span> درآمد <span class="legend-swatch legend-bad"></span> هزینه</p>
  ${s.overdue.length ? `<div class="card al-bad"><b>هشدار: اقساط عقب‌افتاده</b>${s.overdue.map(row).join('')}</div>` : ''}
  ${s.soon.length ? `<div class="card al-info"><b>سررسیدهای نزدیک</b>${s.soon.map(row).join('')}</div>` : ''}
  ${debtAlert()}
  ${budgetsDashboardCard()}
  <div class="card"><b>درآمد و هزینه ماهانه</b><div class="mt-8">${monthlyBarSvg(m)}</div></div>
  ${chartsBlock()}
  <div class="card"><b>آخرین تراکنش‌ها</b>${txTable(Tx.sorted().slice(0, 8), false)}</div>`;
}

function txTable(list, del = true) {
  if (!list.length) return '<p>تراکنشی ثبت نشده است.</p>';
  return `<div class="tx-list">${list.map(t => {
    const amtCls = Calc.IN_TYPES.includes(t.type) ? 'pos' : t.type === 'transfer' ? '' : 'neg';
    const accText = esc(Accounts.name(t.accountId)) + (t.toAccountId ? ' ← ' + esc(Accounts.name(t.toAccountId)) : '');
    const actions = del ? `<div class="tx-actions">${Tx.editable(t) ? `<button type="button" data-action="edit-tx" data-id="${t.id}">ویرایش</button>` : ''}${Tx.canVoid(t) ? `<button type="button" class="d" data-action="void-tx" data-id="${t.id}">حذف</button>` : t.voidedAt ? '<span class="tag">ابطال‌شده</span>' : ''}</div>` : '';
    return `<details class="tx-item${t.voidedAt ? ' tx-voided' : ''}">
      <summary class="tx-sum">
        <span class="tx-date">${Calc.isoToJ(t.date)}</span>
        <span class="tx-amt ${amtCls}">${money(t.amount)}</span>
      </summary>
      <div class="tx-body">
        <div class="tx-row"><span>نوع</span><b>${esc(Tx.LABEL[t.type] || t.type)}</b></div>
        <div class="tx-row"><span>عنوان</span><b>${esc(t.title)}</b></div>
        <div class="tx-row"><span>حساب</span><b>${accText}</b></div>
        <div class="tx-row"><span>دسته</span><b>${esc(t.category || '—')}</b></div>
        ${t.ref ? `<div class="tx-row"><span>شماره پیگیری</span><b data-latin>${esc(t.ref)}</b></div>` : ''}
        ${t.voidedAt ? `<div class="tx-row"><span>وضعیت</span><b>ابطال‌شده${t.voidReason ? ' (' + esc(t.voidReason) + ')' : ''}</b></div>` : ''}
        ${actions}
      </div>
    </details>`;
  }).join('')}</div>`;
}

function transactions() {
  const e = EDIT ? DB.get().transactions.find(t => t.id === EDIT) : null;
  const v = e || { type: 'expense', date: Calc.todayIso(), title: '', amount: '', category: '', ref: '' };
  const accSel = id => accOpts(true).replace(`value="${id}"`, `value="${id}" selected`);
  const nq = Calc.normText(q);
  const minN = TXF.minAmt ? Calc.parseMoney(TXF.minAmt) : NaN;
  const maxN = TXF.maxAmt ? Calc.parseMoney(TXF.maxAmt) : NaN;
  const fromIso = TXF.from ? Calc.jToIso(TXF.from) : '';
  const toIso = TXF.to ? Calc.jToIso(TXF.to) : '';
  const all = Tx.sorted(false).filter(t => {
    if (nq && !Calc.normText(t.title + ' ' + (t.category || '') + ' ' + (t.ref || '') + ' ' + Accounts.name(t.accountId)).includes(nq)) return false;
    if (TXF.type && t.type !== TXF.type) return false;
    if (TXF.accountId && t.accountId !== TXF.accountId && t.toAccountId !== TXF.accountId) return false;
    if (Number.isSafeInteger(minN) && t.amount < minN) return false;
    if (Number.isSafeInteger(maxN) && t.amount > maxN) return false;
    if (fromIso && Calc.isValidIso(fromIso) && t.date < fromIso) return false;
    if (toIso && Calc.isValidIso(toIso) && t.date > toIso) return false;
    return true;
  });
  if (TXF.sort === 'oldest') all.reverse();
  else if (TXF.sort === 'amount_desc') all.sort((a, b) => b.amount - a.amount || String(b.date).localeCompare(String(a.date)));
  else if (TXF.sort === 'amount_asc') all.sort((a, b) => a.amount - b.amount || String(b.date).localeCompare(String(a.date)));
  const totalPages = Math.max(1, Math.ceil(all.length / TXPAGE_SIZE));
  if (TXPAGE >= totalPages) TXPAGE = totalPages - 1;
  if (TXPAGE < 0) TXPAGE = 0;
  const list = all.slice(TXPAGE * TXPAGE_SIZE, (TXPAGE + 1) * TXPAGE_SIZE);
  const cats = [...Cats.get('income'), ...Cats.get('expense')].map(c => `<option value="${esc(c)}">`).join('');
  const SORT_LABELS = { newest: 'جدیدترین', oldest: 'قدیمی‌ترین', amount_desc: 'بیشترین مبلغ', amount_asc: 'کمترین مبلغ' };
  const sortActive = TXF.sort && TXF.sort !== 'newest';
  const activeCount = [TXF.type, TXF.accountId, sortActive ? TXF.sort : '', TXF.minAmt, TXF.maxAmt, TXF.from, TXF.to].filter(Boolean).length;
  const activeChips = activeCount ? `<div class="txf-chips">
    ${TXF.type ? `<span class="txf-chip">${esc(Tx.LABEL[TXF.type] || TXF.type)}</span>` : ''}
    ${TXF.accountId ? `<span class="txf-chip">${esc(Accounts.name(TXF.accountId))}</span>` : ''}
    ${sortActive ? `<span class="txf-chip">${esc(SORT_LABELS[TXF.sort] || TXF.sort)}</span>` : ''}
    ${TXF.minAmt ? `<span class="txf-chip">از ${esc(TXF.minAmt)}</span>` : ''}
    ${TXF.maxAmt ? `<span class="txf-chip">تا ${esc(TXF.maxAmt)}</span>` : ''}
    ${TXF.from ? `<span class="txf-chip">از ${esc(TXF.from)}</span>` : ''}
    ${TXF.to ? `<span class="txf-chip">تا ${esc(TXF.to)}</span>` : ''}
    <button type="button" class="txf-reset-link" data-action="clear-tx-filter">پاک‌کردن</button>
  </div>` : '';
  const txAccOpts = Accounts.all(true).map(a => `<option value="${a.id}" ${TXF.accountId === a.id ? 'selected' : ''}>${esc(a.name)}${a.archived ? ' (بایگانی)' : ''}</option>`).join('');
  const filterBar = `<details class="txf"${activeCount ? ' open' : ''}>
    <summary class="txf-toggle">${UI.icon('settings', 16)}<span>فیلتر</span>${activeCount ? `<span class="txf-badge">${activeCount}</span>` : ''}</summary>
    <form class="txf-panel" data-submit="apply-tx-filter">
      <div class="txf-pair">
        <label>نوع تراکنش<select name="type"><option value="">همه انواع</option>${Object.entries(Tx.LABEL).map(([k, l]) => `<option value="${k}" ${TXF.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>حساب<select name="accountId"><option value="">همه حساب‌ها</option>${txAccOpts}</select></label>
      </div>
      <div class="txf-field"><label>مرتب‌سازی<select name="sort">${Object.entries(SORT_LABELS).map(([k, l]) => `<option value="${k}" ${(TXF.sort || 'newest') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      <div class="txf-pair">
        <label>از مبلغ<input name="minAmt" value="${esc(TXF.minAmt)}" inputmode="numeric" placeholder="حداقل"></label>
        <label>تا مبلغ<input name="maxAmt" value="${esc(TXF.maxAmt)}" inputmode="numeric" placeholder="حداکثر"></label>
      </div>
      <div class="txf-pair">
        <label>از تاریخ<input name="from" data-kind="date" data-optional="1" value="${esc(TXF.from)}" placeholder="1405/01/01"></label>
        <label>تا تاریخ<input name="to" data-kind="date" data-optional="1" value="${esc(TXF.to)}" placeholder="1405/12/29"></label>
      </div>
      <div class="txf-actions">
        <button type="submit" class="p">اعمال فیلتر</button>
        <button type="button" class="txf-ghost" data-action="clear-tx-filter">پاک‌کردن</button>
      </div>
    </form>
  </details>${activeChips}`;
  const pager = all.length > TXPAGE_SIZE ? `<div class="flex-center mt-10">
    <button type="button" data-action="tx-prev" ${TXPAGE === 0 ? 'disabled' : ''}>قبلی</button>
    <small>صفحه ${TXPAGE + 1} از ${totalPages} (${all.length} مورد)</small>
    <button type="button" data-action="tx-next" data-max="${totalPages - 1}" ${TXPAGE >= totalPages - 1 ? 'disabled' : ''}>بعدی</button>
  </div>` : '';
  const editForm = e ? `<div class="card"><b>ویرایش تراکنش</b><form class="f" data-submit="add-tx" data-preserve="txForm">
  <div class="edit-banner form-span-all">در حال ویرایش تراکنش — پس از ذخیره یا انصراف، حالت ویرایش بسته می‌شود.</div>
  <label>نوع<select name="type" id="txType" data-change="tx-type-change">${Object.entries(Tx.LABEL).filter(([k]) => Tx.BASIC.includes(k)).map(([k, l]) => `<option value="${k}" ${v.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
  <label>عنوان<input name="title" value="${esc(v.title)}" maxlength="160" required></label>
  <label>مبلغ<input name="amount" value="${v.amount}" inputmode="numeric" required></label>
  <label>تاریخ شمسی<input name="date" value="${Calc.isoToJ(v.date)}"></label>
  <label>حساب<select name="accountId">${accSel(v.accountId)}</select></label>
  <label id="toAccWrap" class="${v.type === 'transfer' ? '' : 'hidden'}">حساب مقصد (فقط انتقال)<select name="toAccountId"><option value="">—</option>${v.toAccountId ? accSel(v.toAccountId) : accOpts(false)}</select></label>
  <label>دسته<input name="category" list="catlist" value="${esc(v.category)}" maxlength="80"></label><datalist id="catlist">${cats}</datalist>
  <label>شماره پیگیری<input name="ref" value="${esc(v.ref)}" maxlength="80" data-latin></label>
  <button type="submit" class="p">ذخیره ویرایش</button><button type="button" data-action="cancel-edit-tx">انصراف</button></form></div>` : '';
  return `${editForm}<div class="card"><b>دفتر تراکنش‌ها</b>${filterBar}${txTable(list)}${pager}</div>`;
}

function accounts() {
  const nq = Calc.normText(q);
  const all = Accounts.all(SHOW_ARCHIVED_ACC).filter(x => !nq || Calc.normText(x.name).includes(nq));
  return `<div class="card"><b>افزودن حساب جدید</b><form class="f" data-submit="add-acc" data-preserve="accForm">
    <label>نام حساب<input name="name" maxlength="80" required></label>
    <label>نوع<select name="type">${Object.entries(Accounts.TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
    <label>موجودی اولیه<input name="opening" value="0" inputmode="numeric"></label>
    <button type="submit" class="p">افزودن</button>
  </form><p class="info-note">حساب‌های نوع «اعتباری» می‌توانند موجودی منفی داشته باشند (خط اعتباری). سایر حساب‌ها از قانون اضافه‌برداشت پیروی می‌کنند.</p></div>
  <div class="card tw">
    <label class="toggle-row"><input type="checkbox" ${SHOW_ARCHIVED_ACC ? 'checked' : ''} data-change="toggle-archived-acc"> نمایش حساب‌های بایگانی‌شده</label>
    <table><tr><th>نام</th><th>نوع</th><th>موجودی فعلی</th><th>وضعیت</th><th></th></tr>
    ${all.map(x => `<tr><td>${esc(x.name)}</td><td>${esc(Accounts.TYPES[x.type] || x.type)}</td><td>${money(Accounts.balance(x))}</td><td>${x.archived ? '<span class="st chip-muted">بایگانی</span>' : '<span class="st chip-ok">فعال</span>'}</td><td><button type="button" data-action="rename-acc" data-id="${x.id}">تغییر نام</button> <button type="button" data-action="archive-acc" data-id="${x.id}" data-flag="${x.archived ? '0' : '1'}">${x.archived ? 'بازگردانی' : 'بایگانی'}</button> <button type="button" class="d" data-action="del-acc" data-id="${x.id}">حذف</button></td></tr>`).join('') || '<tr><td colspan="5">حسابی ثبت نشده است.</td></tr>'}
  </table></div>`;
}

function settings() {
  const s = DB.get().settings;
  const st = DB.storageStats ? DB.storageStats() : { pct: 0, nearLimit: false, bytes: 0 };
  const pinSet = !!getPinRecord();
  const alertVal = s.alertDays == null ? 7 : s.alertDays;
  const dropVal = s.dropPct == null ? 30 : s.dropPct;
  const qList = DB.get().quarantine || [];
  return `<div class="card"><b>تنظیمات عمومی</b><form class="f" data-submit="save-set" data-preserve="settingsForm">
    <label>واحد پول<select name="unit"><option ${s.unit === 'تومان' ? 'selected' : ''}>تومان</option><option ${s.unit === 'ریال' ? 'selected' : ''}>ریال</option></select></label>
    <label>روزهای هشدار سررسید (۰ تا ۳۶۵۰)<input name="alertDays" value="${alertVal}" inputmode="numeric"></label>
    <label>هشدار افت سرمایه نقد (۰ تا ۱۰۰ درصد)<input name="dropPct" value="${dropVal}" inputmode="numeric"></label>
    <label>اجازه اضافه‌برداشت (موجودی منفی)<select name="allowOverdraft"><option value="false" ${!s.allowOverdraft ? 'selected' : ''}>خیر</option><option value="true" ${s.allowOverdraft ? 'selected' : ''}>بله</option></select></label>
    <button type="submit" class="p">ذخیره</button>
  </form></div>
  <div class="card"><b>ظرفیت ذخیره‌سازی</b>
    <p class="info-note">مصرف تخمینی localStorage: ${Math.round(st.bytes / 1024)} کیلوبایت (${st.pct}٪ از سقف تقریبی ۵ مگابایت).${st.nearLimit ? ' <b>هشدار: ظرفیت نزدیک به تکمیل است! پشتیبان بگیرید.</b>' : ''}</p>
    <progress class="storage-progress ${st.nearLimit ? 'warn' : ''}" value="${st.pct}" max="100" aria-label="درصد مصرف حافظه مرورگر"></progress>
    ${s.lastBackupAt ? `<p class="info-note">آخرین پشتیبان: ${esc(s.lastBackupAt.slice(0, 10))}</p>` : '<p class="info-note">هنوز پشتیبان گرفته نشده است.</p>'}
  </div>
  ${catCard()}
  ${budgetSettingsCard()}
  <div class="card"><b>پشتیبان‌گیری و بازیابی</b>
    <div class="backup-grid mt-8">
      <button type="button" class="bk-btn" data-action="export-json">پشتیبان JSON</button>
      <button type="button" class="bk-btn" data-action="export-json-enc">پشتیبان رمزگذاری‌شده</button>
      <button type="button" class="bk-btn" data-action="export-csv">خروجی CSV</button>
      <label class="bk-btn bk-file">بازیابی از فایل<input type="file" accept=".json,application/json" data-change="restore-file"></label>
      ${DB.getAutoSnapshot && DB.getAutoSnapshot() ? '<button type="button" class="bk-btn" data-action="restore-autosnap">بازگردانی آخرین Snapshot</button>' : ''}
    </div>
    <p class="info-note">حداکثر حجم فایل ورودی: ۱۰ مگابایت. پیش از بازیابی، نسخه پشتیبان خودکار درون localStorage ذخیره می‌شود.</p>
  </div>
  <div class="card"><b>امنیت محلی (PIN)</b>
    <p class="info-note">وضعیت قفل پین: ${pinSet ? 'فعال' : 'غیرفعال'}. هش با PBKDF2-SHA256 در همین مرورگر ذخیره می‌شود (کلید در همین دستگاه است و امنیت در سطح سرور نیست).</p>
    <div class="mt-8">
      <button type="button" data-action="set-pin">${pinSet ? 'تغییر پین' : 'فعال‌سازی پین'}</button>
      ${pinSet ? '<button type="button" class="d" data-action="remove-pin">حذف پین</button>' : ''}
    </div>
  </div>
  ${qList.length ? `<div class="card neg"><b>مدیریت رکوردهای قرنطینه (${qList.length})</b>
    <div class="mt-8">
      <button type="button" data-action="export-quarantine">خروجی JSON قرنطینه</button>
      <button type="button" class="d" data-action="clear-quarantine">پاک‌سازی لیست قرنطینه</button>
    </div></div>` : ''}
  <div class="card">
    <button type="button" class="d" data-action="wipe">پاک‌سازی کامل</button>
  </div>
  ${(() => {
    const logs = (DB.get().audit || []).slice(-30).reverse();
    return `<div class="card"><details class="txf"><summary class="txf-toggle">آخرین فعالیت‌ها (${logs.length})</summary>
    <div class="tw mt-8"><table><tr><th>تاریخ</th><th>عملیات</th><th>جزئیات</th></tr>
    ${logs.map(a => `<tr><td data-latin>${esc(String(a.at || '').slice(0, 19).replace('T', ' '))}</td><td data-latin>${esc(a.action)}</td><td>${esc(a.detail)}</td></tr>`).join('') || '<tr><td colspan="3">موردی نیست</td></tr>'}
    </table></div></details></div>`;
  })()}`;
}

/* ===== صفحه اقساط ===== */
function instPage() {
  const opts = accOpts(false);
  const j = Calc.isoToJ(Calc.todayIso());
  const nq = Calc.normText(q);
  const list = Inst.all().filter(c => !nq || Calc.normText(c.title + ' ' + c.party + ' ' + c.number).includes(nq));
  const form = `<div class="card"><form class="f" data-submit="add-contract" data-preserve="contractForm">
    <div class="section-title form-span-all">مشخصات قرارداد</div>
    <label>عنوان<input name="title" maxlength="160" required></label>
    <label>طرف قرارداد<input name="party" maxlength="120"></label>
    <label>شماره قرارداد<input name="number" maxlength="80" data-latin></label>
    <label>جهت<select name="direction"><option value="receive">دریافت قسط (طلب من)</option><option value="pay">پرداخت قسط (بدهی من)</option></select></label>
    <div class="section-title form-span-all">مبالغ</div>
    <label>مبلغ کل<input name="total" inputmode="numeric" required></label>
    <label>سود (اختیاری)<input name="profit" value="0" inputmode="numeric"></label>
    <label>پیش‌پرداخت<input name="prepay" value="0" inputmode="numeric"></label>
    <label>حساب ثبت پیش‌پرداخت<select name="prepayAccountId">${opts ? opts : '<option value="">ابتدا حساب بسازید</option>'}</select></label>
    <div class="section-title form-span-all">زمان‌بندی اقساط</div>
    <label>تعداد اقساط<input name="count" inputmode="numeric" required></label>
    <label>مبلغ هر قسط<input name="amount" inputmode="numeric" required></label>
    <label>تاریخ شروع<input name="startDate" value="${j}"></label>
    <label>اولین سررسید<input name="firstDue" value="${j}"></label>
    <label>دوره<select name="period">${Object.entries(Inst.PERIOD).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
    <label>روز (دوره سفارشی)<input name="days" value="15" inputmode="numeric"></label>
    <label>توضیحات<input name="notes" maxlength="300"></label>
    <button type="submit" class="p">ایجاد قرارداد</button>
  </form><p class="info-note">در صورت ثبت پیش‌پرداخت مثبت، انتخاب حساب الزامی است تا تراکنش نقدی متناظر در دفتر کل ثبت شود.</p></div>`;
  const cards = list.map(c => {
    const x = Inst.sumC(c), open = openC === c.id;
    const st = Inst.contractStatus(c);
    const hasActivePrepay = c.prepayRegistered !== false && DB.get().transactions.some(t => t.prepayOf === c.id && !t.voidedAt);
    return `<div class="card"><b>${esc(c.title)}</b> <small>${esc(c.party)} | ${c.direction === 'receive' ? 'دریافتی' : 'پرداختی'} | ${Inst.CONTRACT_STATUS_LABEL[st] || st}</small>
      ${c.profit ? `<div>سود قرارداد: ${money(c.profit)} | تحقق‌یافته: ${money(Inst.realized(c))}</div>` : ''}
      <div>پرداخت‌شده: ${money(x.paid)} (${x.paidCount} قسط) | مانده: <b class="${x.remaining ? 'neg' : 'pos'}">${money(x.remaining)}</b> (${x.remCount} قسط)</div>
      <div class="mt-6">
        <button type="button" data-action="toggle-contract" data-id="${c.id}">${open ? 'بستن' : 'جزئیات'}</button>
        <button type="button" class="d" data-action="del-contract" data-id="${c.id}">حذف</button>
        ${hasActivePrepay ? `<button type="button" class="d" data-action="void-prepay" data-id="${c.id}">ابطال پیش‌پرداخت</button>` : (c.prepay > 0 && c.prepayRegistered === false ? `<button type="button" class="g" data-action="register-prepay" data-id="${c.id}">ثبت مجدد پیش‌پرداخت</button>` : '')}
      </div>
      ${open ? contractDetail(c, opts, j) : ''}
    </div>`;
  }).join('');
  return form + (cards || '<div class="empty-cta"><p>هنوز قراردادی ثبت نشده است.</p><button type="button" class="p" data-action="scroll-form">ایجاد اولین قرارداد</button></div>');
}

function contractDetail(c, opts, j) {
  return `<div class="mt-10"><form class="f" data-submit="noop">
    <label>حساب پرداخت/دریافت<select id="payAcc">${opts}</select></label>
    <label>تاریخ شمسی<input id="payDate" value="${j}"></label>
    <button type="button" class="p" data-action="pay-multi" data-id="${c.id}">پرداخت چند قسط هم‌زمان</button>
    <button type="button" data-action="settle-c" data-id="${c.id}">تسویه زودتر با تخفیف</button>
  </form>
  <div class="tw"><table><tr><th>#</th><th>مبلغ</th><th>سررسید</th><th>جریمه</th><th>پرداخت‌شده</th><th>مانده</th><th>وضعیت</th><th></th></tr>
  ${c.installments.map(i => `<tr><td>${i.n}</td><td>${money(i.amount)}</td><td>${Calc.isoToJ(i.due)}</td><td>${money(i.penalty || 0)}</td><td>${money(Inst.paid(i))}</td><td>${money(Inst.rem(i))}</td><td>${UI.statusChip(Inst.status(i))}</td>
    <td><button type="button" data-action="pay-inst" data-id="${c.id}" data-n="${i.n}">پرداخت</button> <button type="button" data-action="pen-inst" data-id="${c.id}" data-n="${i.n}">جریمه</button> <button type="button" data-action="due-inst" data-id="${c.id}" data-n="${i.n}">تغییر سررسید</button> <button type="button" class="d" data-action="canc-inst" data-id="${c.id}" data-n="${i.n}">لغو</button></td></tr>
    ${(i.payments || []).filter(p => !p.voidedAt).map(p => `<tr><td colspan="7" class="fs-12 text-mut">پرداخت ${Calc.isoToJ(p.date)}: ${money(p.amount)}</td><td><button type="button" class="d" data-action="void-inst-pay" data-id="${c.id}" data-n="${i.n}" data-pid="${p.id}">ابطال</button></td></tr>`).join('')}`).join('')}
  </table></div></div>`;
}
const pctx = () => ({ acc: $('#payAcc') ? $('#payAcc').value : '', date: $('#payDate') ? Calc.jToIso($('#payDate').value) : Calc.todayIso() });

/* ===== مطالبات و بدهی‌ها ===== */
function debtAlert() {
  const raw = DB.get().settings.alertDays;
  const days = raw == null ? 7 : raw;
  const a = Debts.alerts(days);
  const row = d => `<div>${d.kind === 'recv' ? 'مطالبه' : 'بدهی'}: ${esc(d.party)} - ${Calc.isoToJ(d.due)} - ${money(Debts.rem(d))}</div>`;
  return (a.overdue.length ? `<div class="card neg"><b>مطالبات/بدهی‌های عقب‌افتاده</b>${a.overdue.map(row).join('')}</div>` : '') +
    (a.soon.length ? `<div class="card"><b>مطالبات/بدهی‌های نزدیک سررسید</b>${a.soon.map(row).join('')}</div>` : '');
}
function debtsPage() {
  const nq = Calc.normText(q);
  const tbl = k => `<div class="card tw"><b>${k === 'recv' ? 'مطالبات' : 'بدهی‌ها'}</b><table><tr><th>طرف حساب</th><th>کل</th><th>${k === 'recv' ? 'دریافت‌شده' : 'پرداخت‌شده'}</th><th>مانده</th><th>سررسید</th><th>وضعیت</th><th></th></tr>${Debts.all(k).filter(d => !nq || Calc.normText(d.party).includes(nq)).map(d => `<tr><td>${esc(d.party)}</td><td>${money(d.total)}</td><td>${money(Debts.paid(d))}</td><td>${money(Debts.rem(d))}</td><td>${d.due ? Calc.isoToJ(d.due) : '—'}</td><td>${UI.statusChip(Debts.status(d))}</td><td><button type="button" data-action="edit-debt" data-id="${d.id}">ویرایش</button> <button type="button" data-action="pay-debt" data-id="${d.id}">${k === 'recv' ? 'ثبت وصول' : 'ثبت پرداخت'}</button> ${Debts.rem(d) > 0 ? `<button type="button" data-action="copy-debt" data-id="${d.id}">کپی یادآوری</button> ` : ''}<button type="button" class="d" data-action="del-debt" data-id="${d.id}">حذف</button></td></tr>${(d.payments || []).map(p => `<tr><td colspan="6">پرداخت ${Calc.isoToJ(p.date)} — ${money(p.amount)} ${p.voidedAt ? '<span class="tag">ابطال‌شده</span>' : ''}</td><td>${!p.voidedAt ? `<button type="button" class="d" data-action="void-debt-pay" data-id="${d.id}" data-pid="${p.id}">ابطال پرداخت</button>` : ''}</td></tr>`).join('')}`).join('')}</table></div>`;
  return `<div class="card"><form class="f" data-submit="add-debt" data-preserve="debtForm">
    <label>نوع<select name="kind"><option value="recv">مطالبه (باید دریافت کنم)</option><option value="pay">بدهی (باید بپردازم)</option></select></label>
    <label>نام طرف حساب<input name="party" maxlength="120" required></label>
    <label>مبلغ کل<input name="total" inputmode="numeric" required></label>
    <label>تاریخ سررسید (اختیاری)<input name="due" placeholder="1405/10/01"></label>
    <label>حرکت نقدی همزمان<select name="cashAccountId"><option value="">— نقد تغییر نکند —</option>${accOpts(false)}</select></label>
    <label>توضیحات<input name="notes" maxlength="300"></label>
    <button type="submit" class="p">ثبت</button>
  </form>
  <p class="info-note">اگر حساب «حرکت نقدی همزمان» را انتخاب کنید، برای بدهی (وام) مبلغ به حساب واریز و برای مطالبه از حساب برداشت می‌شود. در غیر این صورت، فقط بدهی/مطالبه ثبت می‌شود و موجودی نقد تغییر نمی‌کند.</p>
  <form class="f mt-10" data-submit="noop"><label>حساب وصول/پرداخت<select id="dAcc">${accOpts(false)}</select></label><label>تاریخ شمسی<input id="dDate" value="${jNow()}"></label></form></div>${tbl('recv')}${tbl('pay')}`;
}

/* ===== گزارش‌ها ===== */
function repFilter() {
  const cv = s => { if (!s.trim()) return ''; const i = Calc.jToIso(s); if (!i) throw new Error('تاریخ فیلتر نامعتبر است'); return i; };
  return { from: cv(RF.from), to: cv(RF.to), type: RF.type, category: RF.category.trim(), accountId: RF.accountId, party: RF.party.trim(), status: RF.status.trim() };
}
function reportsPage() {
  const sel = (n, o, blank) => `<select name="${n}">${blank ? '<option value="">' + blank + '</option>' : ''}${Object.entries(o).map(([k, v]) => `<option value="${k}" ${RF[n] === k ? 'selected' : ''}>${v}</option>`).join('')}</select>`;
  const accs = Object.fromEntries(Accounts.all(true).map(a => [a.id, a.name + (a.archived ? ' (بایگانی)' : '')]));
  let filterErr = '';
  try { lastRes = Rep.run(RF.id, repFilter()); }
  catch (e) { filterErr = e.message || 'خطا در فیلتر گزارش'; lastRes = { title: 'خطا در فیلتر', cols: ['پیام'], rows: [[filterErr]], foot: null }; }
  const r = lastRes, v = n => esc(RF[n]);
  return `<div class="card noprint"><form class="f" data-submit="apply-report">
    <label>گزارش${sel('id', Rep.LIST)}</label>
    <label>از تاریخ<input name="from" data-kind="date" data-optional="1" value="${v('from')}" placeholder="1405/01/01"></label>
    <label>تا تاریخ<input name="to" data-kind="date" data-optional="1" value="${v('to')}" placeholder="1405/12/29"></label>
    <label>نوع تراکنش${sel('type', Tx.LABEL, 'همه')}</label>
    <label>دسته‌بندی<input name="category" value="${v('category')}"></label>
    <label>حساب${sel('accountId', accs, 'همه')}</label>
    <label>شخص/شرکت<input name="party" value="${v('party')}"></label>
    <label>وضعیت پرداخت<select name="status"><option value="">همه</option><option value="پرداخت نشده" ${RF.status === 'پرداخت نشده' ? 'selected' : ''}>پرداخت نشده</option><option value="پرداخت جزئی" ${RF.status === 'پرداخت جزئی' ? 'selected' : ''}>پرداخت جزئی</option><option value="پرداخت شده" ${RF.status === 'پرداخت شده' ? 'selected' : ''}>پرداخت شده</option><option value="سررسید گذشته" ${RF.status === 'سررسید گذشته' ? 'selected' : ''}>سررسید گذشته</option><option value="لغو شده" ${RF.status === 'لغو شده' ? 'selected' : ''}>لغو شده</option></select></label>
    <button type="submit" class="p">اعمال</button>
  </form>
  <div class="preset-row" role="group" aria-label="بازه‌های تاریخ آماده">
    <button type="button" data-action="rep-preset" data-id="today">امروز</button>
    <button type="button" data-action="rep-preset" data-id="7d">۷ روز اخیر</button>
    <button type="button" data-action="rep-preset" data-id="month">این ماه</button>
    <button type="button" data-action="rep-preset" data-id="year">امسال</button>
    <button type="button" data-action="rep-preset" data-id="clear">پاک‌کردن بازه</button>
  </div>
  ${filterErr ? `<div class="al-bad mt-8" role="alert">${esc(filterErr)}</div>` : ''}
  <div class="mt-8">
    <button type="button" data-action="print">چاپ / ذخیره PDF</button>
    <button type="button" data-action="exp-rep" data-kind="csv">CSV</button>
    <button type="button" data-action="exp-rep" data-kind="xls" title="جدول HTML با پسوند .xls (فایل XLSX باینری نیست؛ برای داده حساس از CSV استفاده کنید)">جدول HTML (.xls)</button>
  </div></div>
  <div class="card"><b>${esc(r.title)}</b> <small>(${esc(DB.get().settings.unit)}) ${RF.from || RF.to ? '| بازه: ' + esc(RF.from || '…') + ' تا ' + esc(RF.to || '…') : ''}</small><div class="tw"><table><tr>${r.cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr>${r.rows.map(x => `<tr>${x.map(c => `<td>${esc(Rep.cell(c))}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${r.cols.length}">داده‌ای یافت نشد</td></tr>`}${r.foot ? `<tr>${r.foot.map(c => `<th>${esc(Rep.cell(c))}</th>`).join('')}</tr>` : ''}</table></div></div>`;
}
function expRep(kind) {
  if (!lastRes) return;
  const n = 'report-' + RF.id + '-' + Calc.todayIso();
  if (kind === 'csv') Backup.dl(n + '.csv', Rep.csv(lastRes), 'text/csv');
  else Backup.dl(n + '.xls', Rep.xls(lastRes), 'application/vnd.ms-excel');
}

/* ===== تقویم و اعلان‌ها ===== */
function calendarPage() {
  const g = Cal.grid(CAL.y, CAL.m), ev = Cal.all(), by = {};
  ev.forEach(e => (by[e.date] = by[e.date] || []).push(e));
  const t = Calc.todayIso(), sel = by[CAL.sel] || [];
  /* P2-4: خانه‌های تقویم دکمه واقعی با aria-label و aria-pressed هستند */
  const cells = Array(g.offset).fill('<div></div>').concat(g.days.map(d => {
    const l = by[d.iso] || [];
    const jLabel = Calc.isoToJ(d.iso) + (l.length ? ` — ${l.length} رویداد` : '');
    return `<button type="button" class="c ${d.iso === t ? 'td' : ''} ${d.iso === CAL.sel ? 'sel' : ''}" data-action="cal-sel" data-date="${d.iso}" aria-label="${esc(jLabel)}" aria-pressed="${d.iso === CAL.sel}"><span>${d.d}</span><span>${l.slice(0, 4).map(e => `<span class="dot k-${e.kind}"></span>`).join('')}${l.length > 4 ? '+' : ''}</span></button>`;
  }));
  return `<div class="card"><div class="noprint flex-row-sm"><button type="button" data-action="cal-go" data-delta="-1">قبلی</button> <b>${Cal.MN[CAL.m - 1]} ${CAL.y}</b> <button type="button" data-action="cal-go" data-delta="1">بعدی</button></div>
    <div class="cal">${['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'].map(h => `<div class="h">${h}</div>`).join('')}${cells.join('')}</div>
    <small><span class="dot k-inst-in"></span> دریافت <span class="dot k-inst-out"></span> پرداخت (کم‌رنگ: برنامه‌ریزی‌شده)</small></div>
    <div class="card"><b>رویدادهای ${Calc.isoToJ(CAL.sel)}</b>${sel.length ? `<div class="tw"><table>${sel.map(e => `<tr><td>${Cal.KIND[e.kind]}</td><td>${esc(e.text)}</td><td>${money(e.amount)}</td><td>${e.pid ? `<button type="button" data-action="real-plan" data-id="${e.pid}">ثبت واقعی</button> <button type="button" class="d" data-action="del-plan" data-id="${e.pid}">حذف</button>` : ''}</td></tr>`).join('')}</table></div>` : '<p>رویدادی نیست.</p>'}</div>
    <div class="card"><b>افزودن برنامه مالی</b><form class="f" data-submit="add-plan">
      <label>نوع<select name="kind"><option value="income">درآمد برنامه‌ریزی‌شده</option><option value="expense">هزینه برنامه‌ریزی‌شده</option></select></label>
      <label>عنوان<input name="title" maxlength="160" required></label>
      <label>مبلغ<input name="amount" inputmode="numeric" required></label>
      <label>تاریخ شمسی<input name="date" value="${Calc.isoToJ(CAL.sel)}"></label>
      <button type="submit" class="p">افزودن</button>
    </form>
    <label class="fs-12">حساب برای «ثبت واقعی»: <select id="calAcc">${accOpts(false)}</select></label></div>${recurringCard()}`;
}
function notifPage() {
  const n = Notif.build();
  return `<div class="card"><b>اعلان‌ها (${n.length})</b> <small>تنظیم روزهای هشدار در «تنظیمات و پشتیبان»</small></div>` +
    (n.map(x => `<div class="card al-${x.level}">${esc(x.text)}</div>`).join('') || '<div class="card">اعلانی وجود ندارد.</div>');
}

/* ===== جستجوی سراسری و دسته‌بندی‌ها ===== */
function searchPage() {
  const g = Search.run(q);
  return `<div class="card"><b>نتایج جستجو برای «${esc(q)}»</b></div>` +
    (g.map(x => `<div class="card"><b>${x.title}</b> <small>(${x.items.length}${x.more ? '+' + x.more : ''})</small>${x.items.map(i => `<div><button type="button" class="link-ok" data-action="go" data-id="${i.page}">${esc(i.text)}</button> <small>${esc(i.sub)}</small></div>`).join('')}</div>`).join('') || '<div class="card">نتیجه‌ای یافت نشد.</div>');
}
function catCard() {
  const blk = (k, t) => `<div class="my-6"><b>${t}</b><div>${Cats.get(k).map(c => `<span class="cat-tag">${esc(c)} <button type="button" class="cat-rm" data-action="rm-cat" data-kind="${k}" data-name="${esc(c)}" aria-label="حذف دسته ${esc(c)}">✕</button></span>`).join('')}</div>
    <form class="f" data-submit="add-cat" data-kind="${k}"><label>دسته جدید<input name="n" maxlength="80"></label><button type="submit">افزودن</button></form></div>`;
  return `<div class="card"><b>دسته‌بندی‌های مالی</b>${blk('income', 'درآمد')}${blk('expense', 'هزینه')}<small>حذف دسته روی تراکنش‌های قبلی اثری ندارد.</small></div>`;
}

/* ===== نمودارهای داشبورد ===== */
function chartsBlock() {
  const c = Dash.compare(), pct = (a, b) => b ? Math.round((a - b) * 100 / b) + '٪' : '—';
  const row = (l, a, b) => `<tr><td>${l}</td><td>${money(a)}</td><td>${money(b)}</td><td>${pct(a, b)}</td></tr>`;
  const card = (t, h) => `<div class="card"><b>${t}</b><div class="mt-8">${h}</div></div>`;
  return `<div class="charts-grid">
    ${card('تغییرات سرمایه (موجودی نقد پایان ماه)', Charts.line(Charts.capitalSeries(6)))}
    ${card('وضعیت اقساط', Charts.donut(Charts.installmentStatus()))}
    ${card('سهم دسته‌های هزینه', Charts.donut(Charts.expenseShare()))}
  </div>
  <div class="card tw"><b>عملکرد ماه جاری نسبت به ماه قبل</b><table><tr><th></th><th>ماه جاری</th><th>ماه قبل (${c.prevKey})</th><th>تغییر</th></tr>${row('درآمد', c.cur.i, c.prev.i)}${row('هزینه', c.cur.e, c.prev.e)}${row('سود/زیان عملیاتی', c.cur.n, c.prev.n)}</table></div>`;
}

/* ===== سرمایه و دارایی ===== */
function capitalPage() {
  const s = Capital.summary();
  const assets = DB.get().assets;
  const opts = accOpts(false);
  const j = Calc.isoToJ(Calc.todayIso());
  const nonCashTypes = Object.entries(Capital.ATYPES).filter(([k]) => !['cash', 'bank'].includes(k));
  return `<div class="grid">
    <div class="kpi"><small>نقد و حساب‌ها</small><b>${money(s.cash)}</b></div>
    ${s.goals ? `<div class="kpi"><small>اهداف پس‌انداز</small><b>${money(s.goals)}</b></div>` : ''}
    <div class="kpi"><small>دارایی‌های غیرنقدی</small><b>${money(s.assets)}</b></div>
    <div class="kpi"><small>مطالبات + اقساط دریافتنی</small><b class="pos">${money(s.recv)}</b></div>
    <div class="kpi"><small>بدهی‌ها + اقساط پرداختنی</small><b class="neg">${money(s.liab)}</b></div>
    <div class="kpi"><small>ارزش خالص</small><b>${money(s.netWorth)}</b></div>
  </div>
  <div class="card"><b>ثبت حرکت سرمایه</b>
    <form class="f" data-submit="add-capital">
      <label>نوع<select name="cap">${Object.entries(Capital.CAP).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <label>مبلغ<input name="amount" inputmode="numeric" required></label>
      <label>حساب<select name="accountId">${opts}</select></label>
      <label>تاریخ<input name="date" value="${j}"></label>
      <button type="submit" class="p">ثبت</button>
    </form></div>
  <div class="card"><b>دارایی غیرنقدی جدید</b>
    <form class="f" data-submit="add-asset" data-preserve="assetForm">
      <label>عنوان<input name="title" maxlength="120" required></label>
      <label>نوع<select name="type">${nonCashTypes.map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <label>ارزش اولیه<input name="initial" value="0" inputmode="numeric"></label>
      <label>ارزش فعلی<input name="current" value="0" inputmode="numeric"></label>
      <label>تاریخ<input name="date" value="${j}"></label>
      <button type="submit" class="p">افزودن دارایی</button>
    </form>
    <p class="info-note">دارایی‌های نقدی و بانکی برای جلوگیری از شمارش مضاعف باید در بخش «حساب‌ها» ثبت شوند و از جمع دارایی‌های غیرنقدی مستثنی هستند.</p>
  </div>
  <div class="card tw"><b>دارایی‌ها</b><table><tr><th>عنوان</th><th>نوع</th><th>اولیه</th><th>فعلی</th><th>سود/زیان</th><th></th></tr>
  ${assets.map(a => `<tr><td>${esc(a.title)}</td><td>${esc(Capital.ATYPES[a.type] || a.type)}</td><td>${money(a.initial)}</td><td>${money(a.current)}</td><td class="${Capital.pl(a) >= 0 ? 'pos' : 'neg'}">${money(Capital.pl(a))}</td>
    <td><button type="button" data-action="set-asset-val" data-id="${a.id}">تغییر ارزش</button> <button type="button" class="d" data-action="del-asset" data-id="${a.id}">حذف</button></td></tr>`).join('') || '<tr><td colspan="6">دارایی ثبت نشده</td></tr>'}
  </table></div>${goalsCard()}`;
}

/* ===== دسترسی سریع با نقش dialog، تله فوکوس، Escape و قفل اسکرول (P2-3) ===== */
function quickMenu() {
  const T = [
    ['income', 'arrowDown', 'ok', 'درآمد جدید'],
    ['expense', 'arrowUp', 'bad', 'هزینه جدید'],
    ['transfer', 'swap', 'n', 'انتقال بین حساب‌ها'],
    ['debt', 'users', 'ok', 'مطالبه یا بدهی']
  ];
  const ov = document.createElement('div');
  ov.className = 'ov';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.setAttribute('aria-labelledby', 'qm-title');
  const prevFocus = document.activeElement;
  const close = () => { ov.remove(); UI.unlockScroll(); if (prevFocus && prevFocus.focus) try { prevFocus.focus(); } catch (_) {} };
  ov.innerHTML = `<div class="pk" role="document"><div class="grab"></div><b id="qm-title">دسترسی سریع</b><div class="qa">${T.map(t => `<button type="button" data-q="${t[0]}"><span class="chip ${t[2]}">${UI.icon(t[1], 20)}</span>${t[3]}</button>`).join('')}</div><div class="modal-actions"><button type="button" class="flex-1" data-close>بستن</button></div></div>`;
  UI.lockScroll();
  document.body.appendChild(ov);
  UI.trapFocus(ov);
  ov.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.preventDefault(); close(); } });
  ov.onclick = ev => {
    if (ev.target === ov || ev.target.closest('[data-close]')) return close();
    const b = ev.target.closest('button[data-q]');
    if (!b) return;
    close();
    quickDo(b.dataset.q);
  };
  const first = ov.querySelector('button[data-q]');
  if (first) first.focus();
}
function quickDo(k) {
  if (k === 'income' || k === 'expense') return quickTx(k);
  if (k === 'transfer') return quickTransfer();
  if (k === 'debt') return quickDebt();
}
function needAcc() { if (Accounts.active().length) return false; toast('ابتدا یک حساب فعال بسازید'); go('accounts'); return true; }
async function quickTx(type) {
  if (needAcc()) return;
  const r = await UI.ask(type === 'income' ? 'ثبت درآمد جدید' : 'ثبت هزینه جدید', [{ name: 'title', label: 'عنوان' }, { name: 'amount', label: 'مبلغ', kind: 'money' }, { name: 'date', label: 'تاریخ', kind: 'date', value: jNow() }, { name: 'accountId', label: 'حساب', kind: 'select', options: accList() }, { name: 'category', label: 'دسته‌بندی', kind: 'select', optional: true, options: [['', 'بدون دسته']].concat(Cats.get(type).map(c => [c, c])) }]);
  if (r) safe(async () => { await Tx.add({ type, title: r.title.trim(), amount: Calc.parseMoney(r.amount), date: Calc.jToIso(r.date), accountId: r.accountId, toAccountId: '', category: r.category, ref: '' }); toast('ثبت شد'); render(); });
}
async function quickTransfer() {
  if (needAcc()) return;
  const r = await UI.ask('انتقال بین حساب‌ها', [{ name: 'amount', label: 'مبلغ', kind: 'money' }, { name: 'from', label: 'از حساب', kind: 'select', options: accList() }, { name: 'to', label: 'به حساب', kind: 'select', options: accList() }, { name: 'date', label: 'تاریخ', kind: 'date', value: jNow() }]);
  if (r) safe(async () => { await Tx.add({ type: 'transfer', title: 'انتقال بین حساب‌ها', amount: Calc.parseMoney(r.amount), date: Calc.jToIso(r.date), accountId: r.from, toAccountId: r.to, category: '', ref: '' }); toast('ثبت شد'); render(); });
}
async function quickDebt() {
  const opts = [['', '— نقد تغییر نکند —']].concat(accList());
  const r = await UI.ask('مطالبه یا بدهی جدید', [{ name: 'kind', label: 'نوع', kind: 'select', options: [['recv', 'مطالبه (باید دریافت کنم)'], ['pay', 'بدهی (باید بپردازم)']] }, { name: 'party', label: 'نام طرف حساب' }, { name: 'total', label: 'مبلغ کل', kind: 'money' }, { name: 'due', label: 'سررسید (اختیاری)', kind: 'date', optional: true }, { name: 'cashAccountId', label: 'حرکت نقدی همزمان', kind: 'select', optional: true, options: opts }]);
  if (r) safe(async () => {
    let due = '';
    if (r.due.trim()) { due = Calc.jToIso(r.due); if (!due) throw new Error('تاریخ نامعتبر است'); }
    const cashOpts = r.cashAccountId ? { accountId: r.cashAccountId, date: Calc.todayIso() } : null;
    await Debts.add(r.kind, r.party, Calc.parseMoney(r.total), due, '', cashOpts);
    toast('ثبت شد'); render();
  });
}
async function quickPlan() {
  const r = await UI.ask('برنامه مالی جدید', [{ name: 'kind', label: 'نوع', kind: 'select', options: [['income', 'درآمد برنامه‌ریزی‌شده'], ['expense', 'هزینه برنامه‌ریزی‌شده']] }, { name: 'title', label: 'عنوان' }, { name: 'amount', label: 'مبلغ', kind: 'money' }, { name: 'date', label: 'تاریخ', kind: 'date', value: jNow() }]);
  if (r) safe(async () => { await Cal.addPlanned(r.kind, r.title, Calc.parseMoney(r.amount), Calc.jToIso(r.date)); toast('ثبت شد'); render(); });
}

/* ===== عملیات واکشی فایل / بازیابی / پاک‌سازی ===== */
async function restoreFile(inp) {
  const file = inp.files && inp.files[0];
  if (!file) return;
  const cur = DB.get();
  const msg = `بازیابی فایل «${file.name}»\n\nتعداد رکوردهای فعلی:\n• حساب‌ها: ${cur.accounts.length}\n• تراکنش‌ها: ${cur.transactions.length}\n• قراردادها: ${cur.contracts.length}\n• دارایی‌ها: ${cur.assets.length}\n• بدهی‌ها: ${cur.debts.length}\n\nداده‌های فعلی جایگزین می‌شوند. ادامه می‌دهید؟`;
  if (!(await UI.confirm('بازیابی پشتیبان', msg, 'بازیابی', true))) { inp.value = ''; return; }
  try {
    if (file.size && file.size > Backup.MAX_IMPORT_BYTES) {
      throw new Error('حجم فایل پشتیبان بیش از حد مجاز (۱۰ مگابایت) است');
    }
    let password = '';
    const peek = await file.text();
    if (/"_encrypted"\s*:\s*true/.test(peek)) {
      const r = await UI.ask('رمز پشتیبان رمزگذاری‌شده', [{ name: 'pw', label: 'رمز عبور', kind: 'password' }]);
      if (!r || !r.pw) { inp.value = ''; return; }
      password = r.pw;
    }
    await Backup.importJSON(file, password, peek);
    toast('بازیابی با موفقیت انجام شد');
    inp.value = '';
    render();
  } catch (e) {
    toast(e.message || 'خطا در بازیابی');
    inp.value = '';
  }
}
async function wipe() {
  if (!(await UI.confirm('پاک‌سازی کامل', 'همه اطلاعات پاک می‌شود. این کار بازگشت‌ناپذیر است.', 'ادامه', true))) return;
  const r = await UI.ask('تأیید نهایی', [{ name: 'w', label: 'برای تأیید بنویسید: حذف', value: '' }]);
  if (!r || (r.w || '').trim() !== 'حذف') { toast('تأیید نشد'); return; }
  await DB.replaceWithLock(DB.empty()); toast('همه داده‌ها پاک شد'); render();
}

/* ===== نگاشت صریح رویدادها (جایگزین کامل handlerهای قدیمی و window.*) (P2-7) ===== */
const ACTIONS = {
  'go': (el, e) => { e.preventDefault(); go(el.dataset.id); },
  'menu': (el, e) => { e.preventDefault(); openMenu(); },
  'void-tx': el => UI.confirm('حذف تراکنش', 'این تراکنش از لیست تراکنش‌ها حذف و اثر آن از موجودی حساب برگردانده می‌شود. ادامه می‌دهید؟', 'حذف', true).then(ok => ok && safe(async () => {
    await Tx.voidTx(el.dataset.id, 'حذف توسط کاربر');
    toast('تراکنش حذف شد'); render();
  })),
  'clear-tx-filter': () => { TXF = { type: '', accountId: '', sort: 'newest', minAmt: '', maxAmt: '', from: '', to: '' }; TXPAGE = 0; render(); },
  'edit-tx': el => { EDIT = el.dataset.id; render(); scrollTo(0, 0); },
  'cancel-edit-tx': () => { EDIT = null; render(); },
  'tx-prev': () => { TXPAGE = Math.max(0, TXPAGE - 1); render(); },
  'tx-next': el => { TXPAGE = Math.min(Number(el.dataset.max || 0), TXPAGE + 1); render(); },
  'wipe': () => wipe(),
  'del-acc': el => UI.confirm('حذف حساب', 'این حساب حذف شود؟ (حساب دارای تراکنش فقط بایگانی می‌شود)', 'حذف', true).then(ok => ok && safe(async () => { await Accounts.remove(el.dataset.id); toast('حذف شد'); render(); })),
  'rename-acc': el => safe(async () => {
    const a = DB.get().accounts.find(x => x.id === el.dataset.id); if (!a) return;
    const r = await UI.ask('تغییر نام حساب', [{ name: 'n', label: 'نام جدید', value: a.name }]);
    if (r) { await Accounts.rename(a.id, r.n); toast('نام تغییر کرد'); render(); }
  }),
  'archive-acc': el => safe(async () => {
    const flag = el.dataset.flag === '1';
    await Accounts.archive(el.dataset.id, flag);
    toast(flag ? 'حساب بایگانی شد' : 'حساب بازگردانی شد');
    render();
  }),
  'toggle-contract': el => { openC = openC === el.dataset.id ? null : el.dataset.id; render(); },
  'del-contract': el => UI.confirm('حذف قرارداد', 'قرارداد و اقساط آن حذف شود؟', 'حذف', true).then(ok => ok && safe(async () => { await Inst.remove(el.dataset.id); toast('حذف شد'); render(); })),
  'void-prepay': el => UI.confirm('ابطال پیش‌پرداخت', 'تراکنش پیش‌پرداخت ابطال شود و مبلغ به مانده قرارداد اضافه شود؟', 'ابطال', true).then(ok => ok && safe(async () => { await Inst.voidPrepay(el.dataset.id, 'ابطال پیش‌پرداخت توسط کاربر'); toast('پیش‌پرداخت ابطال شد'); render(); })),
  'register-prepay': el => UI.ask('ثبت مجدد پیش‌پرداخت', [
    { name: 'acc', label: 'حساب', kind: 'select', options: accList() },
    { name: 'date', label: 'تاریخ', kind: 'date', value: jNow() }
  ]).then(r => r && safe(async () => { await Inst.registerPrepay(el.dataset.id, r.acc, Calc.jToIso(r.date)); toast('پیش‌پرداخت ثبت شد'); render(); })),
  'scroll-form': () => { const f = document.querySelector('#view form'); if (f) f.scrollIntoView({ behavior: 'smooth' }); },
  'pay-multi': el => safe(async () => {
    const r = await UI.ask('پرداخت چند قسط', [{ name: 'a', label: 'مبلغ کل (بر اساس قدیمی‌ترین سررسید توزیع می‌شود)', kind: 'money' }]);
    if (r) { const p = pctx(); await Inst.pay(el.dataset.id, Calc.parseMoney(r.a), p.acc, p.date); render(); }
  }),
  'settle-c': el => safe(async () => {
    const r = await UI.ask('تسویه زودتر از موعد', [{ name: 'a', label: 'مبلغ تخفیف تسویه', kind: 'money', value: '0', allowZero: true }]);
    if (r) { const p = pctx(); await Inst.settle(el.dataset.id, Calc.parseMoney(r.a || '0'), p.acc, p.date); render(); }
  }),
  'pay-inst': el => safe(async () => {
    const n = Number(el.dataset.n);
    const r = await UI.ask('پرداخت قسط ' + n, [{ name: 'a', label: 'مبلغ پرداخت', kind: 'money' }]);
    if (r) { const p = pctx(); await Inst.pay(el.dataset.id, Calc.parseMoney(r.a), p.acc, p.date, n); render(); }
  }),
  'pen-inst': el => safe(async () => {
    const n = Number(el.dataset.n);
    const r = await UI.ask('جریمه دیرکرد قسط ' + n, [{ name: 'a', label: 'مبلغ جریمه', kind: 'money' }]);
    if (r) { await Inst.penalty(el.dataset.id, n, Calc.parseMoney(r.a)); render(); }
  }),
  'due-inst': el => safe(async () => {
    const n = Number(el.dataset.n);
    const c = DB.get().contracts.find(x => x.id === el.dataset.id);
    const i = c && c.installments.find(x => x.n === n);
    if (!i) throw new Error('قسط یافت نشد');
    const r = await UI.ask('تغییر سررسید قسط ' + n, [{ name: 'd', label: 'سررسید جدید', kind: 'date', value: Calc.isoToJ(i.due) }]);
    if (r) { await Inst.setDue(el.dataset.id, n, Calc.jToIso(r.d)); render(); }
  }),
  'canc-inst': el => UI.confirm('لغو قسط', 'این قسط لغو شود؟', 'لغو', true).then(ok => ok && safe(async () => { await Inst.cancelInst(el.dataset.id, Number(el.dataset.n)); toast('لغو شد'); render(); })),
  'void-inst-pay': el => safe(async () => {
    if (!(await UI.confirm('ابطال پرداخت', 'این پرداخت ابطال شود؟ موجودی حساب برمی‌گردد.', 'ابطال', true))) return;
    const r = await UI.ask('دلیل ابطال', [{ name: 'reason', label: 'دلیل (اختیاری)', optional: true, value: 'ابطال توسط کاربر' }]);
    if (r === null) return;
    await Inst.voidPay(el.dataset.id, Number(el.dataset.n), el.dataset.pid, (r.reason || '').trim() || 'ابطال توسط کاربر');
    toast('پرداخت ابطال شد'); render();
  }),
  'edit-debt': el => safe(async () => {
    const d = DB.get().debts.find(x => x.id === el.dataset.id); if (!d) return;
    const r = await UI.ask('ویرایش', [{ name: 'p', label: 'نام طرف حساب', value: d.party }, { name: 't', label: 'مبلغ کل', kind: 'money', value: String(d.total) }, { name: 'u', label: 'سررسید (اختیاری)', kind: 'date', optional: true, value: d.due ? Calc.isoToJ(d.due) : '' }]);
    if (r) {
      let iso = '';
      if (r.u.trim()) { iso = Calc.jToIso(r.u); if (!iso) throw new Error('تاریخ نامعتبر است'); }
      await Debts.update(d.id, { party: r.p, total: Calc.parseMoney(r.t), due: iso });
      render();
    }
  }),
  'pay-debt': el => safe(async () => {
    const r = await UI.ask('ثبت مبلغ', [{ name: 'a', label: 'مبلغ', kind: 'money' }]);
    if (r) { await Debts.pay(el.dataset.id, Calc.parseMoney(r.a), $('#dAcc').value, Calc.jToIso($('#dDate').value)); toast('ثبت شد'); render(); }
  }),
  'del-debt': el => UI.confirm('حذف', 'این مورد حذف شود؟', 'حذف', true).then(ok => ok && safe(async () => { await Debts.remove(el.dataset.id); toast('حذف شد'); render(); })),
  'copy-debt': el => safe(async () => {
    const d = DB.get().debts.find(x => x.id === el.dataset.id); if (!d) return;
    const text = debtReminderText(d);
    let copied = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); copied = true; }
    } catch (_) {}
    if (!copied) {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.className = 'sr-only';
      document.body.appendChild(ta); ta.select();
      try { copied = document.execCommand('copy'); } catch (_) {}
      ta.remove();
    }
    toast(copied ? 'متن یادآوری کپی شد' : text);
  }),
  'del-budget': el => UI.confirm('حذف بودجه', 'بودجه این دسته حذف شود؟', 'حذف', true).then(ok => ok && safe(async () => {
    await DB.commitWithLock(s => { if (s.budgets && Object.prototype.hasOwnProperty.call(s.budgets, el.dataset.id)) { delete s.budgets[el.dataset.id]; pushAudit(s, 'budget_del', el.dataset.id); } });
    toast('بودجه حذف شد'); render();
  })),
  'record-recurring': el => safe(async () => {
    await DB.commitWithLock(s => {
      s.recurring = Array.isArray(s.recurring) ? s.recurring : [];
      const r = s.recurring.find(x => x.id === el.dataset.id);
      if (!r) throw new Error('تراکنش دوره‌ای یافت نشد');
      const acc = (s.accounts || []).find(a => a.id === r.accountId && !a.archived);
      if (!acc) throw new Error('حساب مرتبط فعال نیست');
      const seq = DB.nextSeq ? DB.nextSeq(s) : (s.seq = (s.seq || 0) + 1);
      s.transactions.push({
        id: DB.uid(), type: r.kind, title: r.title, amount: r.amount, date: r.nextDate,
        accountId: r.accountId, toAccountId: '', category: r.category || '', ref: '', seq,
        createdAt: new Date().toISOString()
      });
      r.nextDate = nextRecurringDate(r.nextDate, r.period);
      pushAudit(s, 'recurring_record', r.title + ' (' + r.amount + ')');
    });
    toast('تراکنش این دوره ثبت شد'); render();
  }),
  'del-recurring': el => UI.confirm('حذف تراکنش دوره‌ای', 'این تراکنش دوره‌ای حذف شود؟', 'حذف', true).then(ok => ok && safe(async () => {
    await DB.commitWithLock(s => { s.recurring = (s.recurring || []).filter(x => x.id !== el.dataset.id); });
    toast('حذف شد'); render();
  })),
  'topup-goal': el => safe(async () => {
    if (needAcc()) return;
    const g = (DB.get().goals || []).find(x => x.id === el.dataset.id); if (!g) return;
    const r = await UI.ask('افزودن پس‌انداز', [
      { name: 'amount', label: 'مبلغ اضافه‌شونده به «' + g.title + '»', kind: 'money' },
      { name: 'accountId', label: 'برداشت از کارت / حساب', kind: 'select', options: accList() },
      { name: 'date', label: 'تاریخ', kind: 'date', value: jNow() }
    ]);
    if (!r) return;
    const add = Calc.parseMoney(r.amount);
    const iso = Calc.jToIso(r.date);
    if (!Number.isSafeInteger(add) || add <= 0) throw new Error('مبلغ باید عدد صحیح مثبت باشد');
    if (!iso || !Calc.isValidIso(iso)) throw new Error('تاریخ نامعتبر است');
    await DB.commitWithLock(s => {
      const target = (s.goals || []).find(x => x.id === g.id);
      if (!target) throw new Error('هدف یافت نشد');
      Accounts.assertActive(s, r.accountId);
      const next = target.saved + add;
      if (!Number.isSafeInteger(next)) throw new Error('مجموع از سقف مجاز بیشتر است');
      const seq = DB.nextSeq ? DB.nextSeq(s) : (s.seq = (s.seq || 0) + 1);
      s.transactions.push({
        id: DB.uid(), type: 'withdraw', title: 'افزودن به پس‌انداز: ' + target.title,
        amount: add, date: iso, accountId: r.accountId, toAccountId: '',
        category: 'پس‌انداز', ref: '', goalOf: target.id, seq, createdAt: new Date().toISOString()
      });
      target.saved = next;
      s.audit = s.audit || [];
      s.audit.push({ id: DB.uid(), at: new Date().toISOString(), action: 'goal_topup', detail: target.title + ' +' + add });
      if (s.audit.length > 500) s.audit = s.audit.slice(-500);
    });
    toast('مبلغ از حساب کم و به پس‌انداز اضافه شد'); render();
  }),
  'withdraw-goal': el => safe(async () => {
    if (needAcc()) return;
    const g = (DB.get().goals || []).find(x => x.id === el.dataset.id); if (!g) return;
    if (!g.saved || g.saved <= 0) { toast('موجودی این هدف پس‌انداز صفر است'); return; }
    const r = await UI.ask('برداشت از پس‌انداز', [
      { name: 'amount', label: 'مبلغ برداشت از «' + g.title + '»', kind: 'money' },
      { name: 'accountId', label: 'واریز به کارت / حساب', kind: 'select', options: accList() },
      { name: 'date', label: 'تاریخ', kind: 'date', value: jNow() }
    ]);
    if (!r) return;
    const amt = Calc.parseMoney(r.amount);
    const iso = Calc.jToIso(r.date);
    if (!Number.isSafeInteger(amt) || amt <= 0) throw new Error('مبلغ باید عدد صحیح مثبت باشد');
    if (!iso || !Calc.isValidIso(iso)) throw new Error('تاریخ نامعتبر است');
    await DB.commitWithLock(s => {
      const target = (s.goals || []).find(x => x.id === g.id);
      if (!target) throw new Error('هدف یافت نشد');
      Accounts.assertActive(s, r.accountId);
      if (amt > target.saved) throw new Error('مبلغ برداشت نمی‌تواند بیشتر از موجودی فعلی پس‌انداز باشد');
      const seq = DB.nextSeq ? DB.nextSeq(s) : (s.seq = (s.seq || 0) + 1);
      s.transactions.push({
        id: DB.uid(), type: 'deposit', title: 'برداشت از پس‌انداز: ' + target.title,
        amount: amt, date: iso, accountId: r.accountId, toAccountId: '',
        category: 'پس‌انداز', ref: '', goalOf: target.id, seq, createdAt: new Date().toISOString()
      });
      target.saved -= amt;
      s.audit = s.audit || [];
      s.audit.push({ id: DB.uid(), at: new Date().toISOString(), action: 'goal_withdraw', detail: target.title + ' -' + amt });
      if (s.audit.length > 500) s.audit = s.audit.slice(-500);
    });
    toast('مبلغ از پس‌انداز کم و به حساب اضافه شد'); render();
  }),
  'del-goal': el => UI.confirm('حذف هدف', 'این هدف پس‌انداز حذف شود؟', 'حذف', true).then(ok => ok && safe(async () => {
    await DB.commitWithLock(s => { const g = (s.goals || []).find(x => x.id === el.dataset.id); s.goals = (s.goals || []).filter(x => x.id !== el.dataset.id); if (g) pushAudit(s, 'goal_del', g.title); });
    toast('هدف حذف شد'); render();
  })),
  'void-debt-pay': el => safe(async () => {
    if (!(await UI.confirm('ابطال پرداخت', 'این پرداخت ابطال شود و موجودی حساب بازگردد؟', 'ابطال', true))) return;
    const r = await UI.ask('دلیل ابطال', [{ name: 'reason', label: 'دلیل (اختیاری)', optional: true, value: 'ابطال توسط کاربر' }]);
    if (r === null) return;
    await Debts.voidPay(el.dataset.id, el.dataset.pid, (r.reason || '').trim() || 'ابطال توسط کاربر');
    toast('پرداخت ابطال شد'); render();
  }),
  'cal-go': el => {
    CAL.m += Number(el.dataset.delta);
    if (CAL.m > 12) { CAL.m = 1; CAL.y++; }
    if (CAL.m < 1) { CAL.m = 12; CAL.y--; }
    render();
  },
  'cal-sel': el => { CAL.sel = el.dataset.date; render(); },
  'real-plan': el => safe(async () => { await Cal.realize(el.dataset.id, $('#calAcc').value); toast('تراکنش ثبت شد'); render(); }),
  'del-plan': el => UI.confirm('حذف برنامه', 'این برنامه مالی حذف شود؟', 'حذف', true).then(ok => ok && safe(async () => { await Cal.removePlanned(el.dataset.id); toast('حذف شد'); render(); })),
  'set-asset-val': el => safe(async () => {
    const r = await UI.ask('تغییر ارزش دارایی', [{ name: 'v', label: 'ارزش جدید', kind: 'money' }]);
    if (r) { await Capital.setValue(el.dataset.id, Calc.parseMoney(r.v)); toast('به‌روز شد'); render(); }
  }),
  'del-asset': el => UI.confirm('حذف دارایی', 'این دارایی حذف شود؟', 'حذف', true).then(ok => ok && safe(async () => { await Capital.removeAsset(el.dataset.id); toast('حذف شد'); render(); })),
  'rm-cat': el => UI.confirm('حذف دسته', 'این دسته حذف شود؟', 'حذف', true).then(ok => ok && safe(async () => { await Cats.remove(el.dataset.kind, el.dataset.name); toast('حذف شد'); render(); })),
  'export-json': () => safe(() => Backup.exportJSON().then(() => { toast('پشتیبان JSON دانلود شد'); render(); })),
  'export-json-enc': () => safe(async () => {
    const r = await UI.ask('پشتیبان رمزگذاری‌شده', [{ name: 'pw', label: 'رمز عبور (حداقل ۴ کاراکتر)', kind: 'password' }]);
    if (!r || !r.pw) return;
    await Backup.exportEncryptedJSON(r.pw);
    toast('پشتیبان رمزگذاری‌شده دانلود شد');
  }),
  'export-csv': () => { Backup.exportCSV(); },
  'export-quarantine': () => { Backup.exportQuarantine(); },
  'restore-autosnap': () => UI.confirm('بازگردانی Snapshot', 'آخرین نسخه پشتیبان خودکار درون مرورگر بازگردانی شود؟ داده‌های فعلی جایگزین می‌شوند.', 'بازگردانی', true).then(ok => ok && safe(async () => {
    const snap = DB.getAutoSnapshot && DB.getAutoSnapshot();
    if (!snap || !snap.data) throw new Error('Snapshot خودکاری موجود نیست');
    await DB.recoverWithLock(snap.data);
    toast('Snapshot خودکار بازگردانی شد'); render();
  })),
  'clear-quarantine': () => UI.confirm('پاک‌سازی قرنطینه', 'آیا از پاک‌سازی لیست رکوردهای قرنطینه مطمئن هستید؟ پیشنهاد می‌شود ابتدا خروجی بگیرید.', 'پاک‌سازی', true).then(ok => ok && safe(async () => { await DB.clearQuarantine(); toast('پاک شد'); render(); })),
  'exp-rep': el => expRep(el.dataset.kind),
  'rep-preset': el => {
    const id = el.dataset.id;
    const todayIso = Calc.todayIso();
    const tj = Calc.toJalali(+todayIso.slice(0, 4), +todayIso.slice(5, 7), +todayIso.slice(8, 10));
    const pad = n => String(n).padStart(2, '0');
    const jToday = `${tj[0]}/${pad(tj[1])}/${pad(tj[2])}`;
    if (id === 'today') { RF.from = jToday; RF.to = jToday; }
    else if (id === '7d') { RF.from = Calc.isoToJ(Calc.addDays(todayIso, -6)); RF.to = jToday; }
    else if (id === 'month') { RF.from = `${tj[0]}/${pad(tj[1])}/01`; RF.to = `${tj[0]}/${pad(tj[1])}/${pad(Calc.monthDaysJ(tj[0], tj[1]))}`; }
    else if (id === 'year') { RF.from = `${tj[0]}/01/01`; RF.to = `${tj[0]}/12/${pad(Calc.monthDaysJ(tj[0], 12))}`; }
    else { RF.from = ''; RF.to = ''; }
    render();
  },
  'print': () => window.print(),
  'download-corrupt': () => { const raw = DB.downloadCorruptRaw(); if (raw != null) Backup.dl('capital-manager-corrupt-raw.txt', raw, 'text/plain'); },
  'fresh-recovery': () => UI.confirm('شروع تازه', 'نسخه خام داده خراب جداگانه حفظ می‌شود؛ داده فعال با ساختار خالی جایگزین خواهد شد. ادامه می‌دهید؟', 'شروع تازه', true).then(ok => ok && safe(async () => { await DB.startFreshWithLock(); toast('فضای داده جدید آماده شد'); render(); })),
  'set-pin': () => safe(async () => {
    const r = await UI.ask('تنظیم قفل پین', [{ name: 'pin', label: 'پین جدید (حداقل ۴ رقم)', kind: 'password' }]);
    if (!r || !r.pin || r.pin.length < 4) throw new Error('پین باید حداقل ۴ کاراکتر باشد');
    const hashed = await hashPin(r.pin);
    localStorage.setItem(PIN_KEY, JSON.stringify(hashed));
    pinUnlocked = true;
    toast('قفل پین فعال شد');
    render();
  }),
  'remove-pin': () => UI.confirm('حذف قفل پین', 'قفل پین غیرفعال شود؟', 'حذف', true).then(ok => {
    if (!ok) return;
    localStorage.removeItem(PIN_KEY);
    toast('قفل پین غیرفعال شد');
    render();
  }),
  'sw-reload': () => {
    if (swWaiting && navigator.serviceWorker) {
      let reloaded = false;
      const doReload = () => { if (!reloaded) { reloaded = true; location.reload(); } };
      navigator.serviceWorker.addEventListener('controllerchange', doReload, { once: true });
      swWaiting.postMessage({ type: 'SKIP_WAITING' });
      setTimeout(doReload, 1500);
    } else {
      location.reload();
    }
  }
};

const SUBMITS = {
  'noop': () => {},
  'add-tx': f => safe(async () => {
    const v = fd(f);
    const t = { type: v.type, title: v.title.trim(), amount: Calc.parseMoney(v.amount), date: Calc.jToIso(v.date), accountId: v.accountId, toAccountId: v.type === 'transfer' ? v.toAccountId : '', category: v.category.trim(), ref: v.ref.trim() };
    if (EDIT) { await Tx.update(EDIT, t); EDIT = null; toast('ویرایش شد'); }
    else { await Tx.add(t); toast('ثبت شد'); }
    render();
  }),
  'add-acc': f => safe(async () => { const v = fd(f); await Accounts.add(v.name, v.type, Calc.parseMoney(v.opening)); toast('حساب افزوده شد'); render(); }),
  'save-set': f => safe(async () => {
    const v = fd(f);
    const ad = Calc.parseMoney(v.alertDays), dp = Calc.parseMoney(v.dropPct);
    // P2-9: بازه‌های همساز با DB.validate
    if (!(ad >= 0 && ad <= 3650) || !(dp >= 0 && dp <= 100)) throw new Error('مقادیر هشدار نامعتبر است (روز: ۰ تا ۳۶۵۰، درصد: ۰ تا ۱۰۰)');
    const curUnit = DB.get().settings.unit || 'تومان';
    if (v.unit !== curUnit && DB.convertCurrencyUnit) {
      try { DB.saveAutoSnapshot(DB.get()); } catch (_) {}
    }
    await DB.commitWithLock(s => {
      if (v.unit !== (s.settings.unit || 'تومان') && DB.convertCurrencyUnit) {
        DB.convertCurrencyUnit(s, s.settings.unit || 'تومان', v.unit);
      }
      Object.assign(s.settings, { name: APP_NAME, unit: v.unit, alertDays: ad, dropPct: dp, allowOverdraft: v.allowOverdraft === 'true' });
    });
    render(); toast('ذخیره شد');
  }),
  'add-contract': f => safe(async () => {
    const v = fd(f), m = Calc.parseMoney;
    const prepay = m(v.prepay || '0') || 0;
    const prepayAcc = prepay > 0 ? (v.prepayAccountId || '') : '';
    await Inst.create({
      title: v.title, party: v.party.trim(), number: v.number.trim(), direction: v.direction,
      total: m(v.total), prepay, profit: m(v.profit || '0') || 0, count: m(v.count), amount: m(v.amount),
      startDate: Calc.jToIso(v.startDate), firstDue: Calc.jToIso(v.firstDue), period: v.period,
      days: m(v.days) || 15, notes: v.notes.trim(), prepayAccountId: prepayAcc || undefined
    });
    toast('قرارداد ایجاد شد'); render();
  }),
  'add-debt': f => safe(async () => {
    const v = fd(f);
    let due = '';
    if (v.due.trim()) { due = Calc.jToIso(v.due); if (!due) throw new Error('تاریخ سررسید نامعتبر است'); }
    const cashOpts = v.cashAccountId ? { accountId: v.cashAccountId, date: Calc.todayIso() } : null;
    await Debts.add(v.kind, v.party, Calc.parseMoney(v.total), due, v.notes, cashOpts);
    toast('ثبت شد'); render();
  }),
  'apply-tx-filter': f => safe(() => {
    const v = fd(f);
    const minAmt = (v.minAmt || '').trim();
    const maxAmt = (v.maxAmt || '').trim();
    const from = (v.from || '').trim();
    const to = (v.to || '').trim();
    const minN = minAmt ? Calc.parseMoney(minAmt) : NaN;
    const maxN = maxAmt ? Calc.parseMoney(maxAmt) : NaN;
    if (minAmt && !Number.isSafeInteger(minN)) throw new Error('حداقل مبلغ نامعتبر است');
    if (maxAmt && !Number.isSafeInteger(maxN)) throw new Error('حداکثر مبلغ نامعتبر است');
    if (Number.isSafeInteger(minN) && Number.isSafeInteger(maxN) && minN > maxN) throw new Error('حداقل مبلغ نمی‌تواند بیشتر از حداکثر مبلغ باشد');
    const fromIso = from ? Calc.jToIso(from) : '';
    const toIso = to ? Calc.jToIso(to) : '';
    if (from && (!fromIso || !Calc.isValidIso(fromIso))) throw new Error('تاریخ شروع فیلتر نامعتبر است (نمونه: 1405/01/01)');
    if (to && (!toIso || !Calc.isValidIso(toIso))) throw new Error('تاریخ پایان فیلتر نامعتبر است (نمونه: 1405/12/29)');
    if (fromIso && toIso && fromIso > toIso) throw new Error('تاریخ شروع نمی‌تواند بعد از تاریخ پایان باشد');
    TXF = { type: v.type || '', accountId: v.accountId || '', sort: ['newest','oldest','amount_desc','amount_asc'].includes(v.sort) ? v.sort : 'newest', minAmt, maxAmt, from, to };
    TXPAGE = 0;
    render();
  }),
  'apply-report': f => { RF = fd(f); render(); },
  'add-plan': f => safe(async () => { const v = fd(f); await Cal.addPlanned(v.kind, v.title, Calc.parseMoney(v.amount), Calc.jToIso(v.date)); render(); }),
  'add-cat': f => safe(async () => { await Cats.add(f.dataset.kind, fd(f).n); render(); }),
  'add-capital': f => safe(async () => { const v = fd(f); await Capital.record(v.cap, Calc.parseMoney(v.amount), v.accountId, Calc.jToIso(v.date)); toast('ثبت شد'); render(); }),
  'add-asset': f => safe(async () => { const v = fd(f); await Capital.addAsset(v.title, v.type, Calc.parseMoney(v.initial), Calc.parseMoney(v.current), Calc.jToIso(v.date), ''); toast('دارایی افزوده شد'); render(); }),
  'set-budget': f => safe(async () => {
    const v = fd(f);
    const cat = String(v.category || '').trim();
    const limit = Calc.parseMoney(v.limit);
    if (!cat || ['__proto__','constructor','prototype'].includes(cat)) throw new Error('دسته هزینه نامعتبر است');
    if (!Number.isSafeInteger(limit) || limit <= 0) throw new Error('سقف بودجه باید عدد صحیح مثبت باشد');
    await DB.commitWithLock(s => { s.budgets = s.budgets && typeof s.budgets === 'object' ? s.budgets : {}; s.budgets[cat] = limit; pushAudit(s, 'budget_set', cat + ': ' + limit); });
    toast('بودجه ذخیره شد'); render();
  }),
  'add-recurring': f => safe(async () => {
    const v = fd(f);
    const title = String(v.title || '').trim();
    const amount = Calc.parseMoney(v.amount);
    const nextDate = Calc.jToIso(v.nextDate);
    if (!title) throw new Error('عنوان الزامی است');
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('مبلغ باید عدد صحیح مثبت باشد');
    if (!nextDate || !Calc.isValidIso(nextDate)) throw new Error('تاریخ سررسید نامعتبر است');
    if (!['income','expense'].includes(v.kind) || !['weekly','monthly'].includes(v.period)) throw new Error('نوع یا دوره نامعتبر است');
    await DB.commitWithLock(s => {
      Accounts.assertActive(s, v.accountId);
      s.recurring = Array.isArray(s.recurring) ? s.recurring : [];
      s.recurring.push({ id: DB.uid(), kind: v.kind, title, amount, period: v.period, accountId: v.accountId, category: String(v.category || '').trim(), nextDate });
    });
    toast('تراکنش دوره‌ای افزوده شد'); render();
  }),
  'add-goal': f => safe(async () => {
    const v = fd(f);
    const title = String(v.title || '').trim();
    const target = Calc.parseMoney(v.target);
    const saved = v.saved && String(v.saved).trim() ? Calc.parseMoney(v.saved) : 0;
    const accountId = String(v.accountId || '').trim();
    if (!title) throw new Error('عنوان هدف الزامی است');
    if (!Number.isSafeInteger(target) || target <= 0) throw new Error('مبلغ هدف باید عدد صحیح مثبت باشد');
    if (!Number.isSafeInteger(saved) || saved < 0) throw new Error('موجودی اولیه نامعتبر است');
    if (saved > 0 && !accountId) throw new Error('برای ثبت موجودی اولیه پس‌انداز، باید حساب منبع را انتخاب کنید.');
    await DB.commitWithLock(s => {
      s.goals = Array.isArray(s.goals) ? s.goals : [];
      const gid = DB.uid();
      if (saved > 0) {
        Accounts.assertActive(s, accountId);
        const seq = DB.nextSeq ? DB.nextSeq(s) : (s.seq = (s.seq || 0) + 1);
        s.transactions.push({
          id: DB.uid(), type: 'withdraw', title: 'موجودی اولیه پس‌انداز: ' + title,
          amount: saved, date: Calc.todayIso(), accountId, toAccountId: '',
          category: 'پس‌انداز', ref: '', goalOf: gid, seq, createdAt: new Date().toISOString()
        });
      }
      s.goals.push({ id: gid, title, target, saved, createdAt: new Date().toISOString() });
      pushAudit(s, 'goal_add', title + (saved > 0 ? ' (اولیه: ' + saved + ')' : ''));
    });
    toast('هدف پس‌انداز افزوده شد'); render();
  })
};

const CHANGES = {
  'toggle-archived-acc': el => { SHOW_ARCHIVED_ACC = el.checked; render(); },
  'tx-type-change': el => { const w = document.getElementById('toAccWrap'); if (w) w.classList.toggle('hidden', el.value !== 'transfer'); },
  'restore-file': el => restoreFile(el)
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const fn = ACTIONS[el.dataset.action];
  if (fn) fn(el, e);
});
document.addEventListener('submit', e => {
  const f = e.target.closest('form[data-submit]');
  if (!f) return;
  e.preventDefault();
  if (f.dataset.busy === '1') return;
  const fn = SUBMITS[f.dataset.submit];
  if (!fn) return;
  f.dataset.busy = '1';
  const btns = [...f.querySelectorAll('button[type="submit"]')];
  btns.forEach(b => { b.disabled = true; });
  Promise.resolve().then(() => fn(f, e)).finally(() => {
    delete f.dataset.busy;
    btns.forEach(b => { if (b.isConnected) b.disabled = false; });
  });
});
document.addEventListener('change', e => {
  const el = e.target.closest('[data-change]');
  if (!el) return;
  const fn = CHANGES[el.dataset.change];
  if (fn) fn(el, e);
});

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
    if (!b.innerHTML || b.innerHTML.indexOf('<svg') === -1) b.textContent = on ? '🙈' : '👁';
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
$('#themeBtn').innerHTML = UI.icon('moon', 20);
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

render();
applyTheme(getTheme());
if (getPinRecord() && !pinUnlocked) showLockScreen();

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
