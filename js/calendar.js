/* تقویم مالی شمسی + رویدادهای برنامه‌ریزی‌شده */
const Cal = (() => {
  const MN = ['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان','آذر','دی','بهمن','اسفند'];
  const KIND = { 'inst-in': 'قسط دریافتنی', 'inst-out': 'قسط پرداختنی', recv: 'مطالبه', pay: 'بدهی', 'plan-income': 'درآمد برنامه‌ریزی‌شده', 'plan-expense': 'هزینه برنامه‌ریزی‌شده', 'rec-income': 'درآمد دوره‌ای', 'rec-expense': 'هزینه دوره‌ای' };
  /* P3-1: استفاده مستقیم از Calc.monthDaysJ */
  const monthDays = (jy, jm) => Calc.monthDaysJ(jy, jm);
  /* شبکه ماه: روز اول در ستون شنبه=۰ */
  function grid(jy, jm) {
    const g = Calc.toGregorian(jy, jm, 1), dow = new Date(Date.UTC(g[0], g[1] - 1, g[2])).getUTCDay();
    const iso = d => { const x = Calc.toGregorian(jy, jm, d); return x[0] + '-' + String(x[1]).padStart(2, '0') + '-' + String(x[2]).padStart(2, '0'); };
    return { offset: (dow + 1) % 7, days: Array.from({ length: monthDays(jy, jm) }, (_, i) => ({ d: i + 1, iso: iso(i + 1) })) };
  }
  function all() {
    const e = [];
    Inst.all().forEach(c => {
      if (Inst.contractStatus(c) === 'cancelled') return;
      c.installments.forEach(i => { if (Inst.rem(i) > 0) e.push({ date: i.due, kind: c.direction === 'receive' ? 'inst-in' : 'inst-out', text: c.title + ' - قسط ' + i.n, amount: Inst.rem(i) }); });
    });
    Debts.all().forEach(d => { if (d.due && Debts.rem(d) > 0) e.push({ date: d.due, kind: d.kind, text: (d.kind === 'recv' ? 'مطالبه ' : 'بدهی ') + d.party, amount: Debts.rem(d) }); });
    DB.get().planned.forEach(p => { if (!p.done) e.push({ date: p.date, kind: 'plan-' + p.kind, text: p.title, amount: p.amount, pid: p.id }); });
    (DB.get().recurring || []).forEach(r => e.push({ date: r.nextDate, kind: 'rec-' + r.kind, text: r.title, amount: r.amount }));
    return e;
  }
  function addPlanned(kind, title, amount, date) {
    const clean = Calc.trimLimit(title, 160);
    if (!clean) throw new Error('عنوان الزامی است');
    if (!['income','expense'].includes(kind)) throw new Error('نوع برنامه مالی نامعتبر است');
    if (!(Number.isSafeInteger(amount) && amount > 0)) throw new Error('مبلغ نامعتبر است');
    if (!Calc.isValidIso(date)) throw new Error('تاریخ شمسی نامعتبر است');
    return DB.commitWithLock(s => { s.planned.push({ id: DB.uid(), kind, title: clean, amount, date, done: false }); if (DB.pushAudit) DB.pushAudit(s, 'plan_add', clean + ' (' + amount + ')'); });
  }
  /* تحقق مورد برنامه‌ریزی‌شده: علامت done و تراکنش واقعی در یک عملیات اتمیک */
  function realize(id, accountId) {
    return DB.commitWithLock(s => {
      const p = s.planned.find(x => x.id === id); if (!p || p.done) throw new Error('مورد یافت نشد');
      Accounts.assertActive(s, accountId);
      if (p.kind === 'expense') Accounts.assertCanDebit(accountId, p.amount, p.date);
      p.done = true;
      s.transactions.push({
        id: DB.uid(),
        seq: DB.nextSeq(s),
        createdAt: new Date().toISOString(),
        type: p.kind,
        title: p.title,
        amount: p.amount,
        date: p.date,
        accountId,
        category: 'برنامه‌ریزی‌شده',
        ref: ''
      });
      if (DB.pushAudit) DB.pushAudit(s, 'plan_realize', p.title + ' (' + p.amount + ')');
    });
  }
  const removePlanned = id => DB.commitWithLock(s => { const p = s.planned.find(x => x.id === id); s.planned = s.planned.filter(x => x.id !== id); if (p && DB.pushAudit) DB.pushAudit(s, 'plan_del', p.title); });
  return { MN, KIND, monthDays, grid, all, addPlanned, realize, removePlanned };
})();
