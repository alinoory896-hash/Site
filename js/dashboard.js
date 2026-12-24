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
    const active = Calc.activeTx(DB.get().transactions).filter(t => t.date <= Calc.todayIso());
    const keys = [...new Set(active.map(t => Calc.monthKey(t.date)))].sort().slice(-n);
    return keys.map(k => ({
      k,
      i: active.filter(t => t.type === 'income' && Calc.monthKey(t.date) === k).reduce((a, t) => a + t.amount, 0),
      e: active.filter(t => t.type === 'expense' && Calc.monthKey(t.date) === k).reduce((a, t) => a + t.amount, 0)
    }));
  }
  /* مقایسه ماه جاری با ماه قبل */
  function compare() {
    const active = Calc.activeTx(DB.get().transactions).filter(t => t.date <= Calc.todayIso());
    const cur = Calc.monthKey(Calc.todayIso()), [y, m] = cur.split('/').map(Number);
    const prev = m === 1 ? (y - 1) + '/12' : y + '/' + String(m - 1).padStart(2, '0');
    const sum = (type, k) => active.filter(t => t.type === type && Calc.monthKey(t.date) === k).reduce((a, t) => a + t.amount, 0);
    const c = { i: sum('income', cur), e: sum('expense', cur) }, p = { i: sum('income', prev), e: sum('expense', prev) };
    return { cur: { ...c, n: c.i - c.e }, prev: { ...p, n: p.i - p.e }, prevKey: prev };
  }
  return { stats, monthly, compare };
})();
