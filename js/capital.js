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
    });
  }

  function addAsset(title, type, initial, current, date, notes) {
    const cleanTitle = Calc.trimLimit(title, 120);
    if (!cleanTitle) throw new Error('عنوان دارایی الزامی است');
    if (!Object.prototype.hasOwnProperty.call(ATYPES, type)) throw new Error('نوع دارایی نامعتبر است');
    if (date && !Calc.isValidIso(date)) throw new Error('تاریخ دارایی نامعتبر است');
    if (!(Number.isSafeInteger(initial) && initial >= 0) || !(Number.isSafeInteger(current) && current >= 0)) throw new Error('ارزش‌ها نامعتبر است');
    return DB.commitWithLock(s => s.assets.push({
      id: DB.uid(),
      title: cleanTitle,
      type,
      initial,
      current,
      date: date || Calc.todayIso(),
      notes: Calc.trimLimit(notes || '', 300)
    }));
  }

  const setValue = (id, v) => DB.commitWithLock(s => {
    if (!(Number.isSafeInteger(v) && v >= 0)) throw new Error('ارزش نامعتبر است');
    const a = s.assets.find(x => x.id === id);
    if (!a) throw new Error('دارایی یافت نشد');
    a.current = v;
  });

  const removeAsset = id => DB.commitWithLock(s => { s.assets = s.assets.filter(a => a.id !== id); });
  const pl = a => a.current - a.initial; // سود و زیان مستقل از جریان نقدی

  function summary(asOf = Calc.todayIso()) {
    const s = DB.get();
    const active = Calc.activeTx(s.transactions);
    const sumT = f => active.filter(t => (!t.date || t.date <= asOf) && f(t)).reduce((a, t) => a + t.amount, 0);
    const cash = s.accounts.reduce((a, x) => a + Accounts.balanceAt(x, asOf), 0);
    // دارایی‌های cash/bank برای جلوگیری از شمارش مضاعف با حساب‌ها در جمع دارایی‌های غیرنقدی نمی‌آیند (P0-9)
    const assets = s.assets.filter(x => !['cash','bank'].includes(x.type)).reduce((a, x) => a + x.current, 0);
    const side = d => Inst.all().filter(c => c.direction === d).reduce((a, c) => a + Inst.sumC(c).remaining, 0);
    const engaged = side('receive');
    const recv = Debts.remaining('recv') + engaged;
    const liab = Debts.remaining('pay') + side('pay');
    return {
      cash, free: cash, assets, engaged, recv, liab,
      netWorth: cash + assets + recv - liab,
      initial: sumT(t => t.cap === 'initial'),
      injected: sumT(t => t.type === 'capital_in' && t.cap !== 'initial') - sumT(t => t.type === 'capital_out')
    };
  }

  return { CAP, ATYPES, record, addAsset, setValue, removeAsset, pl, summary };
})();
