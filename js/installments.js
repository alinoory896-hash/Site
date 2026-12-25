/* اقساط: همه مبالغ عدد صحیح؛ مانده هر قسط از روی پرداخت‌ها محاسبه می‌شود.
   معنای حسابداری پیش‌پرداخت (P0-3):
   - گزینه انتخاب‌شده: «پیش‌پرداخت ثبت‌شده در دفتر نقدی»
   - وقتی prepay > 0 و prepayRegistered === true (یا داده قدیمی بدون فیلد)، پیش‌پرداخت در موجودی حساب نقد لحاظ شده
     و سهم سود آن در realized() شمارده می‌شود.
   - وقتی پیش‌پرداخت ابطال می‌شود (voidPrepay)، تراکنش نقدی ابطال نرم می‌شود، prepayRegistered = false می‌شود،
     مبلغ پیش‌پرداخت به مانده مطالبه/بدهی قرارداد (sumC().remaining) اضافه می‌شود تا ارزش خالص بی‌دلیل کم نشود،
     و realized() آن پیش‌پرداخت را دیگر نمی‌شمارد.
*/
const Inst = (() => {
  const PERIOD = { monthly: 'ماهانه', weekly: 'هفتگی', daily: 'روزانه', custom: 'سفارشی' };
  const due = i => Calc.safeSubtract(Calc.safeAdd(i.amount, i.penalty || 0, 'مبلغ قسط با جریمه'), i.discount || 0, 'مبلغ نهایی قسط');
  const paid = (i, asOf = Calc.todayIso()) => Calc.safeSum((i.payments || []).filter(p => p && !p.voidedAt && (!p.date || p.date <= asOf)), p => p.amount, 'جمع پرداخت‌های قسط');
  const rem = i => (i.cancelled ? 0 : Math.max(0, Calc.safeSubtract(due(i), paid(i), 'مانده قسط')));
  const status = i => i.cancelled ? 'لغو شده' : rem(i) === 0 ? 'پرداخت شده' : i.due < Calc.todayIso() ? 'سررسید گذشته' : paid(i) > 0 ? 'پرداخت جزئی' : 'پرداخت نشده';
  const all = () => DB.get().contracts;
  const find = (s, id) => { const c = s.contracts.find(x => x.id === id); if (!c) throw new Error('قرارداد یافت نشد'); return c; };

  /* P0-6: وضعیت قرارداد همیشه از روی اقساط مشتق می‌شود تا هیچ‌گاه با واقعیت ناسازگار نباشد */
  const contractStatus = c => {
    const insts = Array.isArray(c && c.installments) ? c.installments : [];
    const activeInsts = insts.filter(i => !i.cancelled);
    const unpaidPrepay = (c && c.prepay > 0 && c.prepayRegistered === false) ? c.prepay : 0;
    if (insts.length > 0 && activeInsts.length === 0 && unpaidPrepay === 0) return 'cancelled';
    if (unpaidPrepay === 0 && activeInsts.every(i => rem(i) === 0)) return 'settled';
    return 'active';
  };
  const syncStatus = c => { c.status = contractStatus(c); };

  const CONTRACT_STATUS_LABEL = { active: 'فعال', settled: 'تسویه‌شده', cancelled: 'لغوشده' };

  /* ساخت قرارداد و جدول اقساط؛ قسط آخر باقی‌مانده را جذب می‌کند تا مجموع دقیق بماند */
  function build(p) {
    const { total, prepay, count, amount } = p;
    if (!p.title || !p.title.trim()) throw new Error('عنوان قرارداد الزامی است');
    if (![total, prepay, count, amount].every(Number.isSafeInteger) || total <= 0 || count < 1 || count > 1200 || prepay < 0 || amount <= 0) throw new Error('مبالغ و تعداد اقساط نامعتبر است');
    if (!Calc.isValidIso(p.startDate) || !Calc.isValidIso(p.firstDue)) throw new Error('تاریخ شمسی نامعتبر است');
    if (!Object.prototype.hasOwnProperty.call(PERIOD, p.period) || !['receive','pay'].includes(p.direction)) throw new Error('جهت یا دوره قرارداد نامعتبر است');
    const profit = p.profit || 0;
    if (!Number.isSafeInteger(profit) || profit < 0 || profit > total) throw new Error('سود قرارداد نامعتبر است');
    const base = total - prepay, last = base - amount * (count - 1);
    if (last <= 0) throw new Error('مجموع اقساط با مبلغ کل و پیش‌پرداخت نمی‌خواند (مبلغ قسط را کمتر کنید)');
    const step = p.period === 'custom' ? p.days : p.period === 'weekly' ? 7 : 1;
    if (p.period === 'custom' && !(Number.isSafeInteger(p.days) && p.days > 0 && p.days <= 3650)) throw new Error('تعداد روز دوره سفارشی نامعتبر است');
    const items = [];
    for (let k = 0; k < count; k++) {
      items.push({
        n: k + 1,
        amount: k === count - 1 ? last : amount,
        due: p.period === 'monthly' ? Calc.addMonths(p.firstDue, k) : Calc.addDays(p.firstDue, k * step),
        payments: [],
        penalty: 0,
        discount: 0,
        cancelled: false
      });
    }
    return {
      id: DB.uid(),
      title: Calc.trimLimit(p.title, 160),
      party: Calc.trimLimit(p.party || '', 120),
      number: Calc.trimLimit(p.number || '', 80),
      total, prepay, profit, count,
      period: p.period,
      startDate: p.startDate,
      direction: p.direction,
      notes: Calc.trimLimit(p.notes || '', 300),
      status: 'active',
      installments: items
    };
  }

  /* ثبت پرداخت روی اقساط به ترتیب قدیمی‌ترین سررسید (P1-4) + یک تراکنش دفتر کل */
  function applyPay(s, c, amount, accountId, date, only) {
    Accounts.assertActive(s, accountId);
    if (!(amount > 0) || !Number.isSafeInteger(amount)) throw new Error('مبلغ نامعتبر است');
    if (!Calc.isValidIso(date)) throw new Error('تاریخ شمسی نامعتبر است');
    if (date > Calc.todayIso()) throw new Error('پرداخت قسط با تاریخ آینده مجاز نیست؛ در تاریخ واقعی پرداخت ثبت کنید.');
    if (c.startDate && Calc.isValidIso(c.startDate) && date < c.startDate) {
      throw new Error('تاریخ پرداخت نمی‌تواند قبل از تاریخ شروع قرارداد باشد.');
    }
    if (c.direction === 'pay') Accounts.assertCanDebit(accountId, amount, date);
    const payGroupId = DB.uid();
    const txType = c.direction === 'receive' ? 'installment_in' : 'installment_out';
    let left = amount;
    const allocs = [];
    // مرتب‌سازی بر اساس قدیمی‌ترین سررسید (due) سپس شماره قسط (n)
    const ordered = c.installments.slice().sort((a, b) => String(a.due || '').localeCompare(String(b.due || '')) || a.n - b.n);
    for (const i of ordered) {
      if (only && i.n !== only) continue;
      const take = Math.min(left, rem(i));
      if (take <= 0) continue;
      const txId = DB.uid();
      allocs.push({ i, take, txId });
      left -= take;
    }
    if (left > 0) throw new Error('مبلغ بیشتر از مانده قابل پرداخت است');
    // هر تخصیص قسط تراکنش یک‌به یک (1:1) خود را با payGroupId مشترک دارد تا ابطال تکی هرگز مغایرت ایجاد نکند
    for (const { i, take, txId } of allocs) {
      i.payments.push({ id: DB.uid(), date, amount: take, txId, payGroupId });
      s.transactions.push({
        id: txId,
        seq: DB.nextSeq(s),
        createdAt: new Date().toISOString(),
        type: txType,
        title: 'قسط ' + c.title + ' (قسط ' + i.n + ')',
        amount: take, date, accountId,
        category: 'اقساط',
        ref: '',
        payGroupId
      });
    }
    syncStatus(c);
  }

  /* ابطال پرداخت، تسویه را باطل می‌کند و تخفیف تسویه برمی‌گردد */
  const unsettle = c => c.installments.forEach(i => { if (i.settleDiscount) { i.discount = Math.max(0, i.discount - i.settleDiscount); delete i.settleDiscount; } });
  const clearPenalty = (cid, n) => DB.commitWithLock(s => {
    const c = find(s, cid), i = c.installments.find(x => x.n === n);
    if (!i || !i.penalty) throw new Error('این قسط جریمه‌ای ندارد');
    if (paid(i) > due(i) - i.penalty) throw new Error('جریمه پرداخت شده است؛ ابتدا پرداخت را ابطال کنید');
    i.penalty = 0; syncStatus(c); DB.pushAudit(s, 'inst_penalty_clear', c.title + ' قسط ' + n);
  });

  /* حذف دستی همه تخفیف‌ها، شامل تسویه‌های قدیمی و پیش‌پرداخت بخشیده‌شده */
  const resetDiscounts = cid => DB.commitWithLock(s => {
    const c = find(s, cid);
    c.installments.forEach(i => { i.discount = 0; delete i.settleDiscount; });
    if (c.prepayReceived === 0) { c.prepayRegistered = false; delete c.prepayReceived; }
    syncStatus(c); DB.pushAudit(s, 'inst_discount_reset', c.title);
  });

  const create = p => DB.commitWithLock(s => {
    const c = build(p);
    s.contracts.push(c);
    if (c.prepay > 0 && !p.prepayAccountId) throw new Error('برای پیش‌پرداخت، انتخاب حساب الزامی است');
    if (c.prepay > 0 && p.prepayAccountId) {
      Accounts.assertActive(s, p.prepayAccountId);
      if (c.direction === 'pay') Accounts.assertCanDebit(p.prepayAccountId, c.prepay, c.startDate || Calc.todayIso());
      const txType = c.direction === 'receive' ? 'installment_in' : 'installment_out';
      s.transactions.push({
        id: DB.uid(),
        seq: DB.nextSeq(s),
        createdAt: new Date().toISOString(),
        type: txType,
        title: 'پیش‌پرداخت ' + c.title,
        amount: c.prepay,
        date: c.startDate || Calc.todayIso(),
        accountId: p.prepayAccountId,
        category: 'اقساط',
        ref: '',
        prepayOf: c.id
      });
      c.prepayRegistered = true;
    }
    syncStatus(c);
    if (DB.pushAudit) DB.pushAudit(s, 'inst_create', c.title + ' (' + c.total + ')');
  });

  const pay = (cid, amount, accId, date, only) => DB.commitWithLock(s => { const c = find(s, cid); applyPay(s, c, amount, accId, date, only); if (DB.pushAudit) DB.pushAudit(s, 'inst_pay', c.title + (only ? ' قسط ' + only : '') + ': ' + amount); });

  const penalty = (cid, n, amt) => DB.commitWithLock(s => {
    if (!(Number.isSafeInteger(amt) && amt > 0)) throw new Error('مبلغ جریمه نامعتبر است');
    const c = find(s, cid);
    const inst = c.installments.find(i => i.n === n);
    if (!inst) throw new Error('قسط یافت نشد');
    if (inst.cancelled) throw new Error('برای قسط لغوشده نمی‌توان جریمه ثبت کرد');
    inst.penalty = (inst.penalty || 0) + amt;
    if (!Number.isSafeInteger(inst.penalty)) throw new Error('مبلغ جریمه از محدوده عدد صحیح امن خارج می‌شود');
    syncStatus(c);
    if (DB.pushAudit) DB.pushAudit(s, 'inst_penalty', c.title + ' قسط ' + n + ': ' + amt);
  });

  const setDue = (cid, n, iso) => DB.commitWithLock(s => {
    if (!Calc.isValidIso(iso)) throw new Error('تاریخ نامعتبر است');
    const c = find(s, cid);
    const inst = c.installments.find(i => i.n === n);
    if (!inst) throw new Error('قسط موردنظر یافت نشد');
    if (inst.cancelled) throw new Error('سررسید قسط لغوشده قابل تغییر نیست');
    if (c.startDate && Calc.isValidIso(c.startDate) && iso < c.startDate) throw new Error('تاریخ سررسید نمی‌تواند قبل از تاریخ شروع قرارداد باشد');
    inst.due = iso;
    if (DB.pushAudit) DB.pushAudit(s, 'inst_due', c.title + ' قسط ' + n + ' -> ' + iso);
  });

  /* لغو قسط: مانده قسط صفر می‌شود (جمع اقساط فعال در sumC به‌صورت پویا کاهش می‌یابد) */
  const cancelInst = (cid, n) => DB.commitWithLock(s => {
    const c = find(s, cid);
    const i = c.installments.find(x => x.n === n);
    if (!i) throw new Error('قسط موردنظر یافت نشد');
    if (paid(i) > 0) throw new Error('قسط دارای پرداخت قابل لغو نیست');
    i.cancelled = true;
    syncStatus(c);
    if (DB.pushAudit) DB.pushAudit(s, 'inst_cancel', c.title + ' قسط ' + n);
  });

  function voidPay(cid, instN, payId, reason) {
    return DB.commitWithLock(s => {
      const c = find(s, cid);
      const inst = c.installments.find(i => i.n === instN);
      if (!inst) throw new Error('قسط یافت نشد');
      const p = (inst.payments || []).find(x => x.id === payId);
      if (!p) throw new Error('پرداخت یافت نشد');
      if (p.voidedAt) throw new Error('این پرداخت قبلاً ابطال شده است');
      const vDate = Calc.todayIso();
      const vReason = Calc.trimLimit(reason || 'ابطال توسط کاربر', 200);
      // سازگاری با بکاپ‌های قدیمی: اگر چند پرداخت به یک txId مشترک وصل بودند، همه اتمیک باطل می‌شوند
      const shared = [];
      for (const it of (c.installments || [])) {
        for (const pay of (it.payments || [])) {
          if (pay && !pay.voidedAt && p.txId && pay.txId === p.txId) shared.push({ it, pay });
        }
      }
      if (!shared.length) shared.push({ it: inst, pay: p });
      const groupReason = shared.length > 1 ? Calc.trimLimit(vReason + ' (ابطال گروهی پرداخت مشترک)', 200) : vReason;
      for (const { pay } of shared) {
        pay.voidedAt = vDate;
        pay.voidReason = groupReason;
      }
      const tx = s.transactions.find(t => t.id === p.txId);
      if (tx && !tx.voidedAt) {
        tx.voidedAt = vDate;
        tx.voidReason = groupReason;
      }
      if (shared.some(x => x.pay.settle)) unsettle(c);
      syncStatus(c);
      const voidSum = Calc.safeSum(shared, x => x.pay.amount || 0, 'جمع پرداخت‌های ابطال‌شده');
      if (DB.pushAudit) DB.pushAudit(s, 'inst_void_pay', c.title + ' قسط ' + instN + (shared.length > 1 ? ' (گروهی ' + shared.length + ' قسط)' : '') + ': ' + voidSum);
    });
  }

  function updateContract(cid, fields) {
    return DB.commitWithLock(s => {
      const c = find(s, cid);
      if (fields.title != null) c.title = Calc.trimLimit(fields.title, 160) || c.title;
      if (fields.party != null) c.party = Calc.trimLimit(fields.party, 120);
      if (fields.number != null) c.number = Calc.trimLimit(fields.number, 80);
      if (fields.notes != null) c.notes = Calc.trimLimit(fields.notes, 300);
      if (DB.pushAudit) DB.pushAudit(s, 'inst_update', c.title);
    });
  }

  /* P5-3: ثبت مجدد پیش‌پرداخت پس از ابطال */
  function registerPrepay(cid, accountId, date) {
    return DB.commitWithLock(s => {
      const c = find(s, cid);
      if (!(c.prepay > 0)) throw new Error('این قرارداد پیش‌پرداخت ندارد');
      if (c.prepayRegistered !== false) throw new Error('پیش‌پرداخت قبلاً ثبت شده است');
      const d = date || c.startDate || Calc.todayIso();
      if (!Calc.isValidIso(d)) throw new Error('تاریخ نامعتبر است');
      Accounts.assertActive(s, accountId);
      if (c.direction === 'pay') Accounts.assertCanDebit(accountId, c.prepay, d);
      const txType = c.direction === 'receive' ? 'installment_in' : 'installment_out';
      s.transactions.push({
        id: DB.uid(),
        seq: DB.nextSeq(s),
        createdAt: new Date().toISOString(),
        type: txType,
        title: 'پیش‌پرداخت ' + c.title,
        amount: c.prepay,
        date: d,
        accountId,
        category: 'اقساط',
        ref: '',
        prepayOf: c.id
      });
      c.prepayRegistered = true;
      syncStatus(c);
      if (DB.pushAudit) DB.pushAudit(s, 'inst_register_prepay', c.title + ': ' + c.prepay);
    });
  }

  /* تسویه زودتر از موعد با تخفیف؛ بررسی صریح Number.isSafeInteger(discount) (P0-5) و پوشش پیش‌پرداخت ابطال‌شده (P5-3) */
  function settle(cid, discount, accId, date) {
    return DB.commitWithLock(s => {
      const c = find(s, cid);
      const instRem = Calc.safeSum(c.installments, i => rem(i), 'جمع مانده اقساط');
      const unpaidPrepay = (c.prepay > 0 && c.prepayRegistered === false) ? c.prepay : 0;
      const R = Calc.safeAdd(instRem, unpaidPrepay, 'مانده کل قرارداد');
      if (R === 0) throw new Error('بدهی باقی‌مانده‌ای نیست');
      if (!Number.isSafeInteger(discount) || discount < 0 || discount > R) throw new Error('تخفیف نامعتبر است');
      const netPay = R - discount;
      // اگر پیش‌پرداخت ابطال شده وجود دارد، ابتدا آن را تسویه کن تا remaining واقعاً صفر شود
      let remToPay = netPay;
      if (unpaidPrepay > 0) {
        const prePayAmt = Math.min(unpaidPrepay, remToPay);
        const d = date || Calc.todayIso();
        if (prePayAmt > 0) {
          if (!Calc.isValidIso(d)) throw new Error('تاریخ نامعتبر است');
          Accounts.assertActive(s, accId);
          if (c.direction === 'pay') Accounts.assertCanDebit(accId, prePayAmt, d);
          const txType = c.direction === 'receive' ? 'installment_in' : 'installment_out';
          s.transactions.push({
            id: DB.uid(),
            seq: DB.nextSeq(s),
            createdAt: new Date().toISOString(),
            type: txType,
            title: 'تسویه پیش‌پرداخت ' + c.title,
            amount: prePayAmt,
            date: d,
            accountId: accId,
            category: 'اقساط',
            ref: '',
            prepayOf: c.id,
            settle: true
          });
          remToPay -= prePayAmt;
        }
        c.prepayRegistered = true;
        c.prepayReceived = prePayAmt;
      }
      if (remToPay > 0) {
        const old = new Set(c.installments.flatMap(i => i.payments.map(p => p.id)));
        applyPay(s, c, remToPay, accId, date);
        c.installments.forEach(i => i.payments.forEach(p => { if (!old.has(p.id)) p.settle = true; }));
      }
      c.installments.forEach(i => {
        const extra = rem(i);
        if (extra) i.settleDiscount = (i.settleDiscount || 0) + extra;
        i.discount = (i.discount || 0) + extra;
        if (!Number.isSafeInteger(i.discount)) throw new Error('تخفیف از محدوده عدد صحیح امن خارج می‌شود');
      });
      syncStatus(c);
      if (DB.pushAudit) DB.pushAudit(s, 'inst_settle', c.title + ' (تخفیف: ' + discount + ')');
    });
  }

  const remove = cid => DB.commitWithLock(s => {
    const c = find(s, cid);
    if (c.installments.some(i => paid(i) > 0)) throw new Error('قرارداد دارای پرداخت است و قابل حذف نیست');
    s.transactions.forEach(t => {
      if (t.prepayOf === cid && !t.voidedAt) {
        t.voidedAt = Calc.todayIso();
        t.voidReason = 'حذف قرارداد و ابطال پیش‌پرداخت';
      }
    });
    s.contracts = s.contracts.filter(x => x.id !== cid);
    if (DB.pushAudit) DB.pushAudit(s, 'inst_remove', c.title);
  });

  /* P0-3: پس از ابطال پیش‌پرداخت، prepayRegistered = false می‌شود */
  function voidPrepay(cid, reason) {
    return DB.commitWithLock(s => {
      const c = find(s, cid);
      const tx = s.transactions.find(t => t.prepayOf === cid && !t.voidedAt);
      if (!tx) throw new Error('پیش‌پرداخت فعالی یافت نشد');
      tx.voidedAt = Calc.todayIso();
      tx.voidReason = Calc.trimLimit(reason || 'ابطال پیش‌پرداخت', 200);
      c.prepayRegistered = false;
      delete c.prepayReceived;
      if (tx.settle) unsettle(c);
      syncStatus(c);
      if (DB.pushAudit) DB.pushAudit(s, 'inst_void_prepay', c.title);
    });
  }

  const rows = () => all().filter(c => contractStatus(c) !== 'cancelled').flatMap(c => c.installments.filter(i => rem(i) > 0).map(i => ({ c, i })));
  const sumC = c => {
    const instPaid = Calc.safeSum(c.installments, i => paid(i), 'جمع پرداخت اقساط قرارداد');
    const instRem = Calc.safeSum(c.installments, i => rem(i), 'جمع مانده اقساط قرارداد');
    // P0-3: اگر پیش‌پرداخت ابطال شده (prepayRegistered === false)، مبلغ آن در مانده مطالبه/بدهی دیده می‌شود
    const unpaidPrepay = (c.prepay > 0 && c.prepayRegistered === false) ? c.prepay : 0;
    return {
      paid: instPaid,
      remaining: Calc.safeAdd(instRem, unpaidPrepay, 'مانده کل قرارداد'),
      paidCount: c.installments.filter(i => !i.cancelled && rem(i) === 0).length,
      remCount: c.installments.filter(i => rem(i) > 0).length
    };
  };

  /* سود تحقق‌یافته: سهم سود به نسبت وصول (پیش‌پرداخت فعال + اقساط پرداخت‌شده)؛ با fallback بدون BigInt (P1-4) */
  const realized = c => {
    if (!c.profit || !c.total) return 0;
    const pre = Calc.safeAdd((c.prepayRegistered !== false ? (c.prepayReceived ?? c.prepay) : 0), sumC(c).paid, 'مجموع وصول قرارداد');
    if (typeof BigInt === 'function') {
      return Number(BigInt(c.profit) * BigInt(pre) / BigInt(c.total));
    }
    // fallback برای مرورگرهای قدیمی بدون BigInt
    return Math.floor((c.profit * (pre / c.total)) + 1e-9);
  };

  function summary() {
    const t = Calc.todayIso();
    const rawDays = DB.get().settings.alertDays;
    const days = rawDays == null ? 7 : rawDays;
    const lim = Calc.addDays(t, days), r = rows();
    let paidRecv = 0, paidPay = 0, remRecv = 0, remPay = 0;
    for (const c of all()) {
      const x = sumC(c);
      if (c.direction === 'receive') { paidRecv = Calc.safeAdd(paidRecv, x.paid, 'اقساط وصول‌شده'); remRecv = Calc.safeAdd(remRecv, x.remaining, 'مطالبات اقساطی'); }
      else { paidPay = Calc.safeAdd(paidPay, x.paid, 'اقساط پرداخت‌شده'); remPay = Calc.safeAdd(remPay, x.remaining, 'بدهی اقساطی'); }
    }
    return {
      paid: Calc.safeAdd(paidRecv, paidPay, 'جمع اقساط پرداخت‌شده'),
      remaining: Calc.safeAdd(remRecv, remPay, 'جمع مانده اقساط'),
      paidRecv, paidPay, remRecv, remPay,
      overdue: r.filter(x => x.i.due < t),
      soon: r.filter(x => x.i.due >= t && x.i.due <= lim)
    };
  }

  return { PERIOD, CONTRACT_STATUS_LABEL, due, paid, rem, status, contractStatus, all, build, applyPay, create, pay, penalty, clearPenalty, resetDiscounts, setDue, cancelInst, voidPay, updateContract, settle, remove, voidPrepay, registerPrepay, sumC, realized, summary };
})();
