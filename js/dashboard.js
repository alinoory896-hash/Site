/* داشبورد: همه ارقام از داده‌های ثبت‌شده و فعال محاسبه می‌شوند */
const Dash = (() => {
  let range = 6;
  const setRange = n => { if ([3, 6, 12].includes(Number(n))) range = Number(n); };
  const getRange = () => range;
  function monthKeys(n) {
    const [jy, jm] = Calc.monthKey(Calc.todayIso()).split('/').map(Number);
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      let y = jy, m = jm - i;
      while (m <= 0) { m += 12; y--; }
      out.push(y + '/' + String(m).padStart(2, '0'));
    }
    return out;
  }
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
    return monthKeys(n).map(k => byMonth.get(k) || { k, i: 0, e: 0 });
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
  function categorySpend(monthCount = range) {
    const keys = new Set(monthKeys(monthCount));
    const map = new Map();
    for (const t of Calc.activeTx(DB.get().transactions)) {
      if (t.type !== 'expense' || !t.date || t.date > Calc.todayIso() || !keys.has(Calc.monthKey(t.date))) continue;
      const label = String(t.category || 'بدون دسته').slice(0, 80);
      map.set(label, Calc.safeAdd(map.get(label) || 0, t.amount, 'هزینه دسته داشبورد'));
    }
    return [...map].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 8);
  }
  function commitments(days = 30) {
    const today = Calc.todayIso(), end = Calc.addDays(today, days), out = [];
    for (const c of Inst.all()) for (const i of (c.installments || [])) {
      const amount = Inst.rem(i);
      if (!i.cancelled && amount > 0 && i.due && i.due >= today && i.due <= end && c.direction === 'pay')
        out.push({ date: i.due, title: c.title + ' · قسط ' + i.n, amount, kind: 'قسط', page: 'installments' });
    }
    for (const d of Debts.all('pay')) {
      const amount = Debts.rem(d);
      if (amount > 0 && d.due && d.due >= today && d.due <= end) out.push({ date: d.due, title: d.party, amount, kind: 'بدهی', page: 'debts' });
    }
    for (const r of (DB.get().recurring || [])) {
      if (r.kind === 'expense' && r.nextDate && r.nextDate >= today && r.nextDate <= end && Number.isSafeInteger(r.amount) && r.amount > 0)
        out.push({ date: r.nextDate, title: r.title, amount: r.amount, kind: 'تکرارشونده', page: 'calendar' });
    }
    out.sort((a, b) => a.date.localeCompare(b.date));
    return out;
  }
  function insights() {
    const s = stats(), cmp = compare(), cats = categorySpend(1), notes = [];
    if (s.mnet < 0) notes.push({ tone: 'bad', title: 'هزینه‌ها از درآمد ماه بیشتر است', body: 'خالص جریان عملیاتی ماه جاری منفی است؛ هزینه‌های قابل‌کنترل را بررسی کنید.' });
    if (cmp.prev.e > 0 && cmp.cur.e > cmp.prev.e * 1.2) notes.push({ tone: 'warn', title: 'افزایش هزینه نسبت به ماه قبل', body: 'هزینه ثبت‌شده این ماه بیش از ۲۰٪ نسبت به ماه قبل افزایش یافته است.' });
    if (cats.length && s.me > 0 && cats[0].value >= s.me * .4) notes.push({ tone: 'info', title: 'تمرکز هزینه در یک دسته', body: 'بیشترین دسته هزینه سهم قابل‌توجهی از مخارج ماه جاری دارد: ' + cats[0].label + '.' });
    const due = commitments(7);
    if (due.length) notes.push({ tone: 'warn', title: 'تعهد مالی در هفت روز آینده', body: due.length + ' مورد با مجموع ' + Calc.fmt(Calc.safeSum(due, x => x.amount, 'تعهدات هفت روز')) + ' ' + (DB.get().settings.unit || 'تومان') + ' سررسید می‌شود.' });
    if (!notes.length) notes.push({ tone: 'ok', title: 'وضعیت مالی بدون هشدار شاخص', body: 'در داده‌های ثبت‌شده فعلاً الگوی هشداردهنده‌ای با قواعد پایه شناسایی نشد.' });
    return notes;
  }
  return { stats, monthly, compare, setRange, getRange, categorySpend, commitments, insights };
})();
