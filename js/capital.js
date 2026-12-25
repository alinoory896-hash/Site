/* سرمایه و دارایی‌ها */
const Capital = (() => {
  const CAP = { initial: 'سرمایه اولیه', increase: 'افزایش سرمایه', injection: 'تزریق سرمایه جدید', decrease: 'کاهش سرمایه', withdrawal: 'برداشت از سرمایه' };
  const OUT = ['decrease', 'withdrawal'];
  const ATYPES = { cash: 'وجه نقد', bank: 'موجودی بانکی', gold: 'طلا', fx: 'ارز', realestate: 'املاک', car: 'خودرو', invest: 'سرمایه‌گذاری', other: 'سایر' };

  function record(cap, amount, accountId, date) {
    if (!(Number.isSafeInteger(amount) && amount > 0)) throw new Error('مبلغ نامعتبر است');
    if (!Calc.isValidIso(date)) throw new Error('تاریخ شمسی نامعتبر است');
    if (!Object.prototype.hasOwnProperty.call(CAP, cap)) throw new Error('نوع عملیات سرمایه نامعتبر است');
    return DB.commitWithLock(s => {
      Accounts.assertActive(s, accountId);
      if (OUT.includes(cap)) Accounts.assertCanDebit(accountId, amount, date);
      // P0-4: تراکنش‌های ابطال‌شده نادیده گرفته می‌شوند تا پس از ابطال، ثبت مجدد سرمایه اولیه ممکن باشد
      if (cap === 'initial' && s.transactions.some(t => !t.voidedAt && t.cap === 'initial')) {
        throw new Error('سرمایه اولیه قبلاً ثبت شده است');
      }
      s.transactions.push({
        id: DB.uid(),
        seq: DB.nextSeq(s),
        createdAt: new Date().toISOString(),
        type: OUT.includes(cap) ? 'capital_out' : 'capital_in',
        cap,
        title: CAP[cap],
        amount,
        date,
        accountId,
        category: 'سرمایه',
        ref: ''
      });
      if (DB.pushAudit) DB.pushAudit(s, 'capital_record', CAP[cap] + ': ' + amount);
    });
  }

  function addAsset(title, type, initial, current, date, notes) {
    const cleanTitle = Calc.trimLimit(title, 120);
    if (!cleanTitle) throw new Error('عنوان دارایی الزامی است');
    if (!Object.prototype.hasOwnProperty.call(ATYPES, type)) throw new Error('نوع دارایی نامعتبر است');
    if (date && !Calc.isValidIso(date)) throw new Error('تاریخ دارایی نامعتبر است');
    if (!(Number.isSafeInteger(initial) && initial >= 0) || !(Number.isSafeInteger(current) && current >= 0)) throw new Error('ارزش‌ها نامعتبر است');
    const assetDate = date || Calc.todayIso();
    return DB.commitWithLock(s => s.assets.push({
      id: DB.uid(),
      title: cleanTitle,
      type,
      initial,
      current,
      date: assetDate,
      history: [{ date: assetDate, value: current }],
      notes: Calc.trimLimit(notes || '', 300)
    }) && (!DB.pushAudit || (DB.pushAudit(s, 'asset_add', cleanTitle + ' (' + current + ')'), true)));
  }

  const setValue = (id, v, atDate) => DB.commitWithLock(s => {
    if (!(Number.isSafeInteger(v) && v >= 0)) throw new Error('ارزش نامعتبر است');
    const d = atDate || Calc.todayIso();
    if (!Calc.isValidIso(d)) throw new Error('تاریخ نامعتبر است');
    const a = s.assets.find(x => x.id === id);
    if (!a) throw new Error('دارایی یافت نشد');
    const oldV = a.current;
    a.current = v;
    if (!Array.isArray(a.history)) a.history = [{ date: a.date || d, value: oldV }];
    const existing = a.history.find(h => h && h.date === d);
    if (existing) existing.value = v;
    else {
      a.history.push({ date: d, value: v });
      a.history.sort((x, y) => String(x.date).localeCompare(String(y.date)));
    }
    if (DB.pushAudit) DB.pushAudit(s, 'asset_val', a.title + ': ' + oldV + ' -> ' + v);
  });

  function assetValueAt(a, asOf) {
    if (!a) return 0;
    if (Array.isArray(a.history) && a.history.length) {
      let val = null;
      for (let i = 0; i < a.history.length; i++) {
        const h = a.history[i];
        if (h && h.date && h.date <= asOf && Number.isSafeInteger(h.value)) val = h.value;
      }
      if (val !== null) return val;
      return (a.date && a.date > asOf) ? 0 : (a.current || 0);
    }
    if (a.date && a.date > asOf) return 0;
    return a.current || 0;
  }

  const removeAsset = id => DB.commitWithLock(s => { const a = s.assets.find(x => x.id === id); s.assets = s.assets.filter(x => x.id !== id); if (a && DB.pushAudit) DB.pushAudit(s, 'asset_del', a.title); });
  const pl = a => Calc.safeSubtract(a.current, a.initial, 'سود و زیان دارایی'); // سود و زیان مستقل از جریان نقدی

  function summary(asOf = Calc.todayIso()) {
    const s = DB.get();
    const active = Calc.activeTx(s.transactions);
    const sumT = f => Calc.safeSum(active.filter(t => (!t.date || t.date <= asOf) && f(t)), t => t.amount, 'جمع تراکنش‌های سرمایه');
    const cash = s.accounts
      .filter(x => !x.openedAt || x.openedAt <= asOf)
      .reduce((a, x) => Calc.safeAdd(a, Accounts.balanceAt(x, asOf), 'جمع موجودی حساب‌ها'), 0);
    const isHist = asOf < Calc.todayIso();
    // موجودی اهداف پس‌انداز: در تاریخ گذشته از روی تراکنش‌های goalOf تا asOf محاسبه می‌شود
    let partialHistorical = false;
    const goalTxMap = new Map();
    for (let i = 0; i < active.length; i++) {
      const t = active[i];
      if (!t.goalOf) continue;
      const cur = goalTxMap.get(t.goalOf) || { total: 0, atAsOf: 0 };
      const sign = t.type === 'withdraw' ? 1 : (t.type === 'deposit' ? -1 : 0);
      cur.total = Calc.safeAdd(cur.total, sign * t.amount, 'جمع تراکنش‌های هدف پس‌انداز');
      if (!t.date || t.date <= asOf) cur.atAsOf = Calc.safeAdd(cur.atAsOf, sign * t.amount, 'جمع تاریخی هدف پس‌انداز');
      goalTxMap.set(t.goalOf, cur);
    }
    const goals = (s.goals || []).reduce((a, g) => {
      if (!g) return a;
      if (!isHist) return Calc.safeAdd(a, (Number.isSafeInteger(g.saved) && g.saved > 0 ? g.saved : 0), 'جمع اهداف پس‌انداز');
      const txStats = goalTxMap.get(g.id);
      if (txStats) return Calc.safeAdd(a, Math.max(0, txStats.atAsOf), 'جمع تاریخی اهداف پس‌انداز');
      if (g.saved > 0) partialHistorical = true;
      return Calc.safeAdd(a, (Number.isSafeInteger(g.saved) && g.saved > 0 ? g.saved : 0), 'جمع اهداف پس‌انداز');
    }, 0);
    // دارایی‌های cash/bank برای جلوگیری از شمارش مضاعف با حساب‌ها در جمع دارایی‌های غیرنقدی نمی‌آیند (P0-9)
    const nonCashAssets = s.assets.filter(x => !['cash','bank'].includes(x.type));
    const assets = nonCashAssets.reduce((a, x) => {
      if (isHist && (!Array.isArray(x.history) || !x.history.length)) partialHistorical = true;
      return Calc.safeAdd(a, (isHist ? assetValueAt(x, asOf) : x.current), 'جمع دارایی‌های غیرنقدی');
    }, 0);
    const instRemAt = i => i.cancelled ? 0 : Math.max(0, Calc.safeSubtract(Inst.due(i), Inst.paid(i, asOf), 'مانده قسط'));
    const side = d => Inst.all().filter(c => c.direction === d).reduce((a, c) => {
      const unpaidPrepay = (c.prepay > 0 && c.prepayRegistered === false) ? c.prepay : 0;
      const remain = Calc.safeSum(c.installments, instRemAt, 'مانده اقساط قرارداد');
      return Calc.safeAdd(a, Calc.safeAdd(remain, unpaidPrepay, 'مانده قرارداد'), 'جمع قراردادها');
    }, 0);
    const debtRemAt = k => Calc.safeSum(Debts.all(k), d => Math.max(0, Calc.safeSubtract(d.total, Debts.paid(d, asOf), 'مانده بدهی/مطالبه')), 'جمع بدهی‌ها و مطالبات');
    const engaged = side('receive');
    const recv = Calc.safeAdd(debtRemAt('recv'), engaged, 'جمع مطالبات');
    const liab = Calc.safeAdd(debtRemAt('pay'), side('pay'), 'جمع بدهی‌ها');
    return {
      cash, free: cash, goals, assets, engaged, recv, liab,
      netWorth: Calc.safeSubtract(Calc.safeAdd(Calc.safeAdd(Calc.safeAdd(cash, goals, 'ارزش خالص'), assets, 'ارزش خالص'), recv, 'ارزش خالص'), liab, 'ارزش خالص'),
      initial: sumT(t => t.cap === 'initial'),
      injected: Calc.safeSubtract(sumT(t => t.type === 'capital_in' && t.cap !== 'initial'), sumT(t => t.type === 'capital_out'), 'خالص تزریق سرمایه'),
      // اگر دارایی یا هدف قدیمی فاقد تاریخچه کامل باشد در تاریخ‌های گذشته true برمی‌گردد
      partialHistorical: isHist && partialHistorical
    };
  }

  return { CAP, ATYPES, record, addAsset, setValue, removeAsset, assetValueAt, pl, summary };
})();
