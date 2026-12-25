/* اهداف پس‌انداز و تراکنش‌های دوره‌ای (منطق داده، بدون DOM) */
const Savings = (() => {
  const pos = n => { if (!Number.isSafeInteger(n) || n <= 0) throw new Error('مبلغ باید عدد صحیح مثبت باشد'); };
  const past = iso => {
    if (!Calc.isValidIso(iso)) throw new Error('تاریخ نامعتبر است');
    if (iso > Calc.todayIso()) throw new Error('تاریخ آینده برای پس‌انداز مجاز نیست');
  };
  const goal = (s, id) => { const g = (s.goals || []).find(x => x.id === id); if (!g) throw new Error('هدف یافت نشد'); return g; };
  const push = (s, fields) => s.transactions.push({ id: DB.uid(), seq: DB.nextSeq(s), createdAt: new Date().toISOString(), toAccountId: '', ref: '', ...fields });
  const move = (s, type, label, g, amount, accountId, date) => {
    Accounts.assertActive(s, accountId);
    push(s, { type, title: label + ': ' + g.title, amount, date, accountId, category: 'پس‌انداز', goalOf: g.id });
  };

  const addGoal = (title, target, saved, accountId) => DB.commitWithLock(s => {
    if (!title) throw new Error('عنوان هدف الزامی است');
    pos(target);
    if (!Number.isSafeInteger(saved) || saved < 0) throw new Error('موجودی اولیه نامعتبر است');
    const g = { id: DB.uid(), title, target, saved, createdAt: new Date().toISOString() };
    if (saved > 0 && !accountId) throw new Error('برای ثبت موجودی اولیه پس‌انداز، باید حساب منبع را انتخاب کنید.');
    if (saved > 0) move(s, 'withdraw', 'موجودی اولیه پس‌انداز', g, saved, accountId, Calc.todayIso());
    s.goals.push(g);
    DB.pushAudit(s, 'goal_add', title);
  });
  const topup = (id, amount, accountId, date) => DB.commitWithLock(s => {
    pos(amount); past(date);
    const g = goal(s, id);
    if (g.archived) throw new Error('این هدف آرشیو شده است؛ ابتدا آن را بازیابی کنید');
    Calc.safeAdd(g.saved, amount, 'مجموع پس‌انداز');
    move(s, 'withdraw', 'افزودن به پس‌انداز', g, amount, accountId, date);
    g.saved = Calc.safeAdd(g.saved, amount, 'مجموع پس‌انداز');
    DB.pushAudit(s, 'goal_topup', g.title + ' +' + amount);
  });
  const withdraw = (id, amount, accountId, date) => DB.commitWithLock(s => {
    pos(amount); past(date);
    const g = goal(s, id);
    if (g.archived) throw new Error('این هدف آرشیو شده است؛ ابتدا آن را بازیابی کنید');
    if (amount > g.saved) throw new Error('مبلغ برداشت نمی‌تواند بیشتر از موجودی فعلی پس‌انداز باشد');
    move(s, 'deposit', 'برداشت از پس‌انداز', g, amount, accountId, date);
    g.saved = Calc.safeSubtract(g.saved, amount, 'برداشت از پس‌انداز');
    DB.pushAudit(s, 'goal_withdraw', g.title + ' -' + amount);
  });
  const archiveGoal = id => DB.commitWithLock(s => {
    const g = goal(s, id);
    if (g.archived) return;
    g.archived = true;
    g.archivedAt = Calc.todayIso();
    DB.pushAudit(s, 'goal_archive', g.title);
  });
  const unarchiveGoal = id => DB.commitWithLock(s => {
    const g = goal(s, id);
    if (!g.archived) return;
    g.archived = false;
    delete g.archivedAt;
    DB.pushAudit(s, 'goal_unarchive', g.title);
  });
  const removeGoal = id => DB.commitWithLock(s => {
    const g = goal(s, id);
    if (g.saved > 0) throw new Error('ابتدا موجودی این هدف را به حساب برداشت کنید');
    for (const t of (s.transactions || [])) {
      if (t && t.goalOf === id) {
        t.deletedGoalId = id;
        t.deletedGoalTitle = g.title;
        delete t.goalOf;
      }
    }
    s.goals = s.goals.filter(x => x.id !== id);
    DB.pushAudit(s, 'goal_del', g.title);
  });

  function nextDate(iso, period, day) {
    if (period === 'weekly') return Calc.addDays(iso, 7);
    const [jy, jm, jd] = Calc.isoToJ(iso).split('/').map(Number);
    const y = jm === 12 ? jy + 1 : jy, m = jm === 12 ? 1 : jm + 1;
    const g = Calc.toGregorian(y, m, Math.min(day || jd, Calc.monthDaysJ(y, m)));
    return g.map((n, i) => String(n).padStart(i ? 2 : 4, '0')).join('-');
  }
  const addRecurring = r => DB.commitWithLock(s => {
    if (!r.title) throw new Error('عنوان الزامی است');
    pos(r.amount);
    if (!Calc.isValidIso(r.nextDate)) throw new Error('تاریخ سررسید نامعتبر است');
    if (!['income', 'expense'].includes(r.kind) || !['weekly', 'monthly'].includes(r.period)) throw new Error('نوع یا دوره نامعتبر است');
    Accounts.assertActive(s, r.accountId);
    s.recurring.push({ id: DB.uid(), ...r });
  });
  const record = id => DB.commitWithLock(s => {
    const r = (s.recurring || []).find(x => x.id === id);
    if (!r) throw new Error('تراکنش دوره‌ای یافت نشد');
    if (r.nextDate > Calc.todayIso()) throw new Error('هنوز سررسید این دوره نرسیده است');
    Accounts.assertActive(s, r.accountId);
    push(s, { type: r.kind, title: r.title, amount: r.amount, date: r.nextDate, accountId: r.accountId, category: r.category || '' });
    r.day = r.day || Number(Calc.isoToJ(r.nextDate).slice(8));
    r.nextDate = nextDate(r.nextDate, r.period, r.day);
    DB.pushAudit(s, 'recurring_record', r.title + ' (' + r.amount + ')');
  });
  const removeRecurring = id => DB.commitWithLock(s => {
    const r = s.recurring.find(x => x.id === id);
    s.recurring = s.recurring.filter(x => x.id !== id);
    if (r) DB.pushAudit(s, 'recurring_del', r.title);
  });
  const updateRecurring = (id, title, amount) => DB.commitWithLock(s => {
    const r = s.recurring.find(x => x.id === id);
    if (!r || !title) throw new Error('عنوان الزامی است');
    pos(amount); Object.assign(r, { title, amount }); DB.pushAudit(s, 'recurring_update', title);
  });
  const updateGoal = (id, title, target) => DB.commitWithLock(s => {
    if (!title) throw new Error('عنوان هدف الزامی است');
    pos(target); Object.assign(goal(s, id), { title, target }); DB.pushAudit(s, 'goal_update', title);
  });
  const voidTx = txId => DB.commitWithLock(s => {
    const anyTx = s.transactions.find(x => x.id === txId && !x.voidedAt);
    if (anyTx && anyTx.deletedGoalId) throw new Error('هدف این تراکنش حذف شده است و امکان ابطال آن وجود ندارد');
    const t = anyTx && anyTx.goalOf ? anyTx : null;
    if (!t) throw new Error('تراکنش پس‌انداز یافت نشد');
    const g = goal(s, t.goalOf), saved = Calc.safeAdd(g.saved, (t.type === 'withdraw' ? -t.amount : t.amount), 'موجودی هدف پس‌انداز');
    if (saved < 0) throw new Error('موجودی هدف برای ابطال کافی نیست؛ ابتدا برداشت‌های بعدی را ابطال کنید');
    g.saved = saved; t.voidedAt = Calc.todayIso(); t.voidReason = 'ابطال توسط کاربر';
    DB.pushAudit(s, 'goal_void', g.title + ' ' + t.amount);
  });

  return { addGoal, topup, withdraw, archiveGoal, unarchiveGoal, removeGoal, nextDate, addRecurring, record, removeRecurring, updateRecurring, updateGoal, voidTx };
})();
