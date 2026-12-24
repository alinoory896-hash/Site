/* داشبورد: همه ارقام از داده‌های ثبت‌شده و فعال محاسبه می‌شوند */
const Dash = (() => {
  function stats() {
    const s = DB.get(), cur = Calc.monthKey(Calc.todayIso());
    const active = Calc.activeTx(s.transactions).filter(t => t.date <= Calc.todayIso());
    const sum = (type, m) => active.filter(t => t.type === type && (!m || Calc.monthKey(t.date) === m)).reduce((a, t) => a + t.amount, 0);
    const capital = s.accounts.reduce((a, x) => a + Accounts.balance(x), 0);
    const inc = sum('income'), exp = sum('expense'), mi = sum('income', cur), me = sum('expense', cur);
    const k = Inst.summary();
    const realizedProfit = s.contracts.reduce((a, c) => a + Inst.realized(c), 0);
    return { ...k, nw: Capital.summary(), capital, inc, exp, net: inc - exp, mi, me, mnet: mi - me, realizedProfit };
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
      if (t.type === 'income') row.i += t.amount;
      else if (t.type === 'expense') row.e += t.amount;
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
      if (k === cur) c[t.type === 'income' ? 'i' : 'e'] += t.amount;
      else if (k === prev) p[t.type === 'income' ? 'i' : 'e'] += t.amount;
    }
    return { cur: { ...c, n: c.i - c.e }, prev: { ...p, n: p.i - p.e }, prevKey: prev };
  }
  return { stats, monthly, compare };
})();
