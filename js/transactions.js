/* دفتر کل تراکنش‌ها؛ انتقال بین حساب‌ها درآمد/هزینه حساب نمی‌شود */
const Tx = (() => {
  const LABEL = { deposit: 'واریز', withdraw: 'برداشت', transfer: 'انتقال', income: 'درآمد', expense: 'هزینه', installment_in: 'دریافت قسط', installment_out: 'پرداخت قسط', capital_in: 'ورود سرمایه', capital_out: 'خروج سرمایه', recv_in: 'وصول مطالبه', pay_out: 'پرداخت بدهی' };
  const BASIC = ['deposit', 'withdraw', 'transfer', 'income', 'expense'];
  const LINKED = ['installment_in', 'installment_out', 'recv_in', 'pay_out'];
  const editable = t => BASIC.includes(t.type) && !t.voidedAt && !t.debtOf && !t.prepayOf && !t.goalOf;
  const canVoid = t => !!t && !t.voidedAt && !LINKED.includes(t.type) && !t.debtOf && !t.prepayOf && !t.goalOf;

  function check(s, t, selfId) {
    if (!BASIC.includes(t.type)) throw new Error('نوع تراکنش نامعتبر است');
    if (!t.title || !String(t.title).trim()) throw new Error('عنوان تراکنش الزامی است');
    if (!(Number.isSafeInteger(t.amount) && t.amount > 0)) throw new Error('مبلغ باید عدد صحیح مثبت باشد');
    if (!t.accountId || !s.accounts.some(a => a.id === t.accountId)) throw new Error('حساب انتخاب نشده است');
    Accounts.assertActive(s, t.accountId);
    if (!Calc.isValidIso(t.date)) throw new Error('تاریخ شمسی نامعتبر است (نمونه: 1405/09/11)');
    if (t.type === 'transfer' && (!t.toAccountId || t.toAccountId === t.accountId || !s.accounts.some(a => a.id === t.toAccountId))) {
      throw new Error('حساب مقصد باید وجود داشته و با حساب مبدأ متفاوت باشد');
    }
    if (t.type === 'transfer') Accounts.assertActive(s, t.toAccountId);
    if (t.type !== 'transfer' && t.toAccountId) throw new Error('حساب مقصد فقط برای انتقال مجاز است');
    if (t.ref && s.transactions.some(x => x.id !== selfId && !x.voidedAt && x.ref === t.ref && x.type === t.type)) {
      throw new Error('تراکنش با این شماره پیگیری قبلاً ثبت شده است');
    }
  }

  function cleanTags(raw) {
    const arr = Array.isArray(raw) ? raw : (typeof raw === 'string' ? raw.split(/[,،;؛]+/) : []);
    const seen = new Set();
    const out = [];
    for (const item of arr) {
      if (typeof item !== 'string' && typeof item !== 'number') continue;
      const tg = Calc.trimLimit(String(item), 32);
      if (!tg || seen.has(tg)) continue;
      seen.add(tg);
      out.push(tg);
      if (out.length >= 10) break;
    }
    return out;
  }

  const fields = ['type', 'title', 'amount', 'date', 'accountId', 'toAccountId', 'category', 'ref', 'tags'];
  const pick = t => {
    const out = {};
    for (const k of fields) {
      if (!Object.prototype.hasOwnProperty.call(t || {}, k)) continue;
      if (k === 'title') out[k] = Calc.trimLimit(t[k], 160);
      else if (k === 'category') out[k] = Calc.trimLimit(t[k], 80);
      else if (k === 'ref') out[k] = Calc.trimLimit(t[k], 80);
      else if (k === 'tags') out[k] = cleanTags(t[k]);
      else out[k] = t[k];
    }
    return out;
  };

  const pushAudit = (s, action, detail) => DB.pushAudit(s, action, detail);

  const add = t => DB.commitWithLock(s => {
    const clean = pick(t);
    check(s, clean);
    s.transactions.push({
      id: DB.uid(),
      seq: DB.nextSeq(s),
      createdAt: new Date().toISOString(),
      ...clean
    });
    pushAudit(s, 'tx.add', `${clean.type} | ${clean.title} | ${clean.amount}`);
  });

  const update = (id, t) => DB.commitWithLock(s => {
    const old = s.transactions.find(x => x.id === id);
    if (!old) throw new Error('تراکنش یافت نشد');
    if (!editable(old)) throw new Error('این تراکنش از ماژول مربوطه ثبت شده و از همان‌جا باید اصلاح شود');
    const clean = pick(t);
    check(s, clean, id);
    const before = `${old.type}/${old.title}/${old.amount}/${old.date}/${old.accountId}`;
    Object.assign(old, clean, {
      toAccountId: clean.type === 'transfer' ? clean.toAccountId : '',
      updatedAt: new Date().toISOString()
    });
    const after = `${old.type}/${old.title}/${old.amount}/${old.date}/${old.accountId}`;
    pushAudit(s, 'tx.update', `${before} ← ${after}`);
  });

  const remove = () => { throw new Error('حذف سخت تراکنش مجاز نیست؛ از ابطال نرم استفاده کنید.'); };

  const sorted = (includeVoided = false) => {
    const list = includeVoided ? [...DB.get().transactions] : Calc.activeTx(DB.get().transactions);
    return list.sort((a, b) => DB.compareTx ? DB.compareTx(b, a) : b.date.localeCompare(a.date));
  };

  function voidTx(id, reason) {
    return DB.commitWithLock(s => {
      const t = s.transactions.find(x => x.id === id);
      if (!t) throw new Error('تراکنش یافت نشد');
      if (t.voidedAt) throw new Error('قبلاً ابطال شده است');
      if (!canVoid(t)) throw new Error('این تراکنش وابسته است و باید از ماژول مربوطه ابطال شود');
      t.voidedAt = Calc.todayIso();
      t.voidReason = Calc.trimLimit(reason || 'ابطال توسط کاربر', 200);
      pushAudit(s, 'tx.void', `${t.type} | ${t.title} | ${t.amount} | ${t.voidReason}`);
    });
  }

  return { LABEL, BASIC, LINKED, editable, canVoid, cleanTags, add, update, remove, sorted, voidTx };
})();
