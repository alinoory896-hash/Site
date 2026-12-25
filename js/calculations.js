/* ابزارهای محاسباتی: مبالغ همیشه عدد صحیح (کوچک‌ترین واحد پول) و تاریخ شمسی */
const Calc = (() => {
  const fa = '۰۱۲۳۴۵۶۷۸۹', ar = '٠١٢٣٤٥٦٧٨٩';
  /* تبدیل ارقام فارسی/عربی به لاتین */
  const latin = s => String(s).replace(/[۰-۹]/g, d => fa.indexOf(d)).replace(/[٠-٩]/g, d => ar.indexOf(d));
  /* تبدیل ورودی کاربر به عدد صحیح؛ بدون اعشار شناور */
  function parseMoney(s) {
    const t = latin(s).replace(/[,،٬\s]/g, '');
    if (!/^\d+$/.test(t) || t.length > 15) return NaN;
    const n = parseInt(t, 10); if (!Number.isSafeInteger(n)) return NaN; return n;
  }
  const fmt = n => {
    const sign = n < 0 ? "\u2212" : "";
    return sign + Math.abs(Number(n) || 0).toString().replace(/\B(?=(\d{3})+$)/g, ",");
  };
  const fmtSigned = n => "<bdi dir=\"ltr\">" + fmt(n) + "</bdi>";
  /* محاسبات مالی: هر جمع باید عدد صحیح امن باقی بماند؛ overflow هرگز بی‌صدا گرد نمی‌شود. */
  function safeAdd(a, b, label = 'جمع مالی') {
    if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) throw new Error(label + ': یکی از مقادیر عدد صحیح امن نیست.');
    const result = a + b;
    if (!Number.isSafeInteger(result)) throw new Error(label + ': مجموع از محدوده عدد صحیح امن JavaScript خارج شد.');
    return result;
  }
  function safeSum(values, selector = value => value, label = 'جمع مالی') {
    let total = 0;
    for (const value of values || []) total = safeAdd(total, selector(value), label);
    return total;
  }
  const safeSubtract = (a, b, label = 'تفریق مالی') => safeAdd(a, -b, label);
  const div = (a, b) => ~~(a / b);
  /* میلادی ← شمسی (الگوریتم jalaali) */
  function toJalali(gy, gm, gd) {
    const g = [0,31,59,90,120,151,181,212,243,273,304,334];
    let gy2 = gm > 2 ? gy + 1 : gy;
    let days = 355666 + 365 * gy + div(gy2 + 3, 4) - div(gy2 + 99, 100) + div(gy2 + 399, 400) + gd + g[gm - 1];
    let jy = -1595 + 33 * div(days, 12053); days %= 12053;
    jy += 4 * div(days, 1461); days %= 1461;
    if (days > 365) { jy += div(days - 1, 365); days = (days - 1) % 365; }
    const jm = days < 186 ? 1 + div(days, 31) : 7 + div(days - 186, 30);
    const jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);
    return [jy, jm, jd];
  }
  /* شمسی ← میلادی */
  function toGregorian(jy, jm, jd) {
    jy += 1595;
    let days = -355668 + 365 * jy + div(jy, 33) * 8 + div((jy % 33) + 3, 4) + jd + (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
    let gy = 400 * div(days, 146097); days %= 146097;
    if (days > 36524) { gy += 100 * div(--days, 36524); days %= 36524; if (days >= 365) days++; }
    gy += 4 * div(days, 1461); days %= 1461;
    if (days > 365) { gy += div(days - 1, 365); days = (days - 1) % 365; }
    let gd = days + 1;
    const mdays = [0,31,(gy%4==0&&gy%100!=0)||gy%400==0?29:28,31,30,31,30,31,31,30,31,30,31];
    let gm; for (gm = 1; gm <= 12 && gd > mdays[gm]; gm++) gd -= mdays[gm];
    return [gy, gm, gd];
  }
  const p2 = n => String(n).padStart(2, '0');
  const isoToJ = iso => { const [y,m,d] = iso.split('-').map(Number); const j = toJalali(y,m,d); return j[0]+'/'+p2(j[1])+'/'+p2(j[2]); };
  function monthDaysJ(jy, jm) {
    if (jm < 1 || jm > 12) return 0;
    if (jm <= 6) return 31;
    if (jm <= 11) return 30;
    // اسفند: کبیسه؟
    const g = toGregorian(jy, 12, 30);
    const j = toJalali(g[0], g[1], g[2]);
    return (j[1] === 12 && j[2] === 30) ? 30 : 29;
  }
  function isValidJ(y, m, d) {
    if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
    if (y < 1300 || y > 1500) return false; // محدوده معقول
    if (m < 1 || m > 12) return false;
    const md = monthDaysJ(y, m);
    return d >= 1 && d <= md;
  }
  function jToIso(s) {
    const m = latin(s).trim().match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
    if (!m) return null;
    const [jy, jm, jd] = [+m[1], +m[2], +m[3]];
    if (!isValidJ(jy, jm, jd)) return null;
    const g = toGregorian(jy, jm, jd); return g[0]+'-'+p2(g[1])+'-'+p2(g[2]);
  }
  const todayIso = () => { const d = new Date(); return d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate()); };
  /* اعتبارسنجی مستقل تاریخ ISO؛ توابع تبدیل شمسیِ آزموده‌شده تغییری نکرده‌اند. */
  const _ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  const _MDAYS = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const isValidIso = value => {
    if (typeof value !== 'string' || value.length !== 10) return false;
    const m = _ISO_RE.exec(value);
    if (!m) return false;
    const y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1) return false;
    const max = mo === 2 && ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0) ? 29 : _MDAYS[mo];
    return d <= max;
  };
  const monthKey = iso => isoToJ(iso).slice(0, 7); // مثل 1405/09
  /* جمع روز به تاریخ میلادی ISO */
  const addDays = (iso, n) => { const [y,m,d] = iso.split('-').map(Number); const x = new Date(Date.UTC(y, m-1, d+n)); return x.getUTCFullYear()+'-'+p2(x.getUTCMonth()+1)+'-'+p2(x.getUTCDate()); };
  /* جمع ماه شمسی؛ روز در ماه‌های کوتاه‌تر محدود می‌شود */
  const addMonths = (iso, k) => {
    const [y,m,d] = iso.split('-').map(Number); const j = toJalali(y,m,d);
    const t = j[1]-1+k, jy = j[0]+Math.floor(t/12), jm = ((t % 12) + 12) % 12 + 1;
    const md = monthDaysJ(jy, jm);
    const jd = Math.min(j[2], md); const g = toGregorian(jy, jm, jd);
    return g[0]+'-'+p2(g[1])+'-'+p2(g[2]);
  };

  /* منبع واحد انواع تراکنش و ابزارهای مشترک (P3-1، P0-1، P0-7، P2-8) */
  const IN_TYPES = ['deposit', 'income', 'installment_in', 'capital_in', 'recv_in'];
  const OUT_TYPES = ['withdraw', 'expense', 'installment_out', 'capital_out', 'pay_out'];
  const ALL_TX_TYPES = [...IN_TYPES, ...OUT_TYPES, 'transfer'];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const normText = s => latin(s == null ? '' : s).replace(/ي/g, 'ی').replace(/ك/g, 'ک').toLowerCase();
  const activeTx = list => (Array.isArray(list) ? list : []).filter(t => t && !t.voidedAt);
  const trimLimit = (s, max = 200) => String(s == null ? '' : s).trim().slice(0, max);
  const FORMULA_RE = /^[\u0000-\u0020\u00A0\uFEFF]*[=+\-@|%]/;
  /* محافظ ضد Formula Injection فقط روی رشته‌ها؛ اعداد واقعی به‌صورت عدد خالص و NaN/Infinity خالی برمی‌گردند (P0-1/P5-7) */
  const safeCsvCell = c => {
    if (typeof c === 'number') return Number.isFinite(c) ? String(c) : '""';
    let s = String(c == null ? '' : c);
    if (FORMULA_RE.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  };
  const safeXlsCell = c => {
    if (typeof c === 'number') return Number.isFinite(c) ? c : '';
    const value = String(c == null ? '' : c);
    return esc(FORMULA_RE.test(value) ? "'" + value : value);
  };
  /* checksum سبک و قطعی (FNV-1a 32-bit) برای بررسی یکپارچگی فایل پشتیبان (P1-6) */
  const fnv1a = str => {
    let h = 0x811c9dc5;
    const s = String(str);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return ('00000000' + (h >>> 0).toString(16)).slice(-8);
  };

  return {
    latin, toGregorian, addDays, addMonths, parseMoney, fmt, fmtSigned, isoToJ, jToIso, todayIso, monthKey, toJalali, isValidJ, monthDaysJ, isValidIso,
    IN_TYPES, OUT_TYPES, ALL_TX_TYPES, esc, normText, activeTx, trimLimit, safeCsvCell, safeXlsCell, fnv1a, safeAdd, safeSum, safeSubtract
  };
})();
