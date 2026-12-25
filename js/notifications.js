/* اعلان‌ها: روز هشدار و درصد افت از تنظیمات خوانده می‌شود */
const Notif = (() => {
  const cfg = () => {
    const s = DB.get().settings;
    return {
      days: s.alertDays == null ? 7 : Number(s.alertDays),
      drop: s.dropPct == null ? 30 : Number(s.dropPct)
    };
  };
  /* P3-1: بازاستفاده از Accounts.balanceAt برای حذف محاسبه تکراری */
  const cashAt = iso => Calc.safeSum(DB.get().accounts, x => Accounts.balanceAt(x, iso), 'جمع نقدینگی اعلان‌ها');
  function build() {
    const { days, drop } = cfg(), t = Calc.todayIso(), tm = Calc.addDays(t, 1), lim = Calc.addDays(t, days), out = [], u = DB.get().settings.unit;
    const m = n => Calc.fmt(n) + ' ' + u;
    Cal.all().forEach(e => {
      const w = e.text + ' (' + m(e.amount) + ') - ' + Calc.isoToJ(e.date), L = Cal.KIND[e.kind];
      if (e.date < t) out.push({ level: 'bad', text: L + ' عقب‌افتاده: ' + w });
      else if (e.date === t) out.push({ level: 'bad', text: L + ' امروز سررسید است: ' + w });
      else if (e.date === tm) out.push({ level: 'warn', text: L + ' فردا سررسید است: ' + w });
      else if (e.date <= lim) out.push({ level: 'info', text: L + ' طی ' + days + ' روز آینده: ' + w });
    });
    const now = cashAt(t), prev = cashAt(Calc.addDays(t, -30));
    if (prev > 0 && now < prev * (100 - drop) / 100) out.push({ level: 'warn', text: 'کاهش غیرعادی موجودی نقد: از ' + m(prev) + ' (۳۰ روز پیش) به ' + m(now) });
    const st = DB.get(), last = st.settings.lastBackupAt;
    if (st.transactions.length && (!last || Date.now() - new Date(last).getTime() >= 14 * 86400000)) out.push({ level: 'warn', text: last ? 'بیش از ۱۴ روز است پشتیبان نگرفته‌اید' : 'هنوز هیچ پشتیبانی نگرفته‌اید' });
    const rank = { bad: 0, warn: 1, info: 2 };
    return out.sort((a, b) => rank[a.level] - rank[b.level]);
  }
  return { build, cashAt };
})();
