/* داشبورد: همه ارقام از داده‌های ثبت‌شده و فعال محاسبه می‌شوند */
const Dash = (() => {
  function stats() {
    const s = DB.get(), cur = Calc.monthKey(Calc.todayIso());
    const today = Calc.todayIso();
    const active = Calc.activeTx(s.transactions).filter(t => t.date <= today);
    let inc = 0, exp = 0, mi = 0, me = 0;
    // یک پیمایش با محاسبهٔ یک‌بارهٔ کلید ماه، به‌جای چهار filter مستقل.
    for (const t of active) {
      if (t.type !== 'income' && t.type !== 'expense') continue;
      const isCurrentMonth = t.date && Calc.monthKey(t.date) === cur;
      if (t.type === 'income') {
        inc = Calc.safeAdd(inc, t.amount, 'جمع درآمد داشبورد');
        if (isCurrentMonth) mi = Calc.safeAdd(mi, t.amount, 'درآمد ماه جاری داشبورد');
      } else {
        exp = Calc.safeAdd(exp, t.amount, 'جمع هزینه داشبورد');
        if (isCurrentMonth) me = Calc.safeAdd(me, t.amount, 'هزینه ماه جاری داشبورد');
      }
    }
    const capital = Calc.safeSum(s.accounts, x => Accounts.balance(x), 'جمع موجودی داشبورد');
    const k = Inst.summary();
    const realizedProfit = Calc.safeSum(s.contracts, c => Inst.realized(c), 'جمع سود تحقق‌یافته');
    return { ...k, nw: Capital.summary(), capital, inc, exp, net: Calc.safeSubtract(inc, exp, 'خالص درآمد داشبورد'), mi, me, mnet: Calc.safeSubtract(mi, me, 'خالص ماهانه داشبورد'), realizedProfit };
  }
  function monthly(n) {
    const today = Calc.todayIso();
    const byMonth = new Map();
    const active = Calc.activeTx(DB.get().transactions);
    for (let idx = 0; idx < active.length; idx++) {
      const t = active[idx];
      if (t.date > today) continue;
      const k = Calc.monthKey(t.date);
      let row = byMonth.get(k);
      if (!row) { row = { k, i: 0, e: 0 }; byMonth.set(k, row); }
      if (t.type === 'income') row.i = Calc.safeAdd(row.i, t.amount, 'درآمد ماهانه');
      else if (t.type === 'expense') row.e = Calc.safeAdd(row.e, t.amount, 'هزینه ماهانه');
    }
    return [...byMonth.keys()].sort().slice(-n).map(k => byMonth.get(k));
  }
  /* مقایسه ماه جاری با ماه قبل */
  function compare() {
    const today = Calc.todayIso();
    const cur = Calc.monthKey(today), [y, m] = cur.split('/').map(Number);
    const prev = m === 1 ? (y - 1) + '/12' : y + '/' + String(m - 1).padStart(2, '0');
    const c = { i: 0, e: 0 }, p = { i: 0, e: 0 };
    const active = Calc.activeTx(DB.get().transactions);
    for (let idx = 0; idx < active.length; idx++) {
      const t = active[idx];
      if (t.date > today || (t.type !== 'income' && t.type !== 'expense')) continue;
      const k = Calc.monthKey(t.date);
      if (k === cur) { const key = t.type === 'income' ? 'i' : 'e'; c[key] = Calc.safeAdd(c[key], t.amount, 'مقایسه ماه جاری'); }
      else if (k === prev) { const key = t.type === 'income' ? 'i' : 'e'; p[key] = Calc.safeAdd(p[key], t.amount, 'مقایسه ماه قبل'); }
    }
    return { cur: { ...c, n: Calc.safeSubtract(c.i, c.e, 'خالص ماه جاری') }, prev: { ...p, n: Calc.safeSubtract(p.i, p.e, 'خالص ماه قبل') }, prevKey: prev };
  }
  return { stats, monthly, compare };
})();
