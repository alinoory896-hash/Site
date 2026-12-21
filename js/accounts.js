/* حساب‌ها: موجودی همیشه از دفتر تراکنش‌ها بازسازی می‌شود (با کش مبتنی بر epoch) */
const Accounts = (() => {
  const TYPES = { bank: 'بانک', cash: 'صندوق', invest: 'سرمایه‌گذاری', credit: 'اعتباری', other: 'سایر' };
  const IN_TYPES = Calc.IN_TYPES;
  const OUT_TYPES = Calc.OUT_TYPES;

  const delta = (t, id) => {
    if (!t || t.voidedAt) return 0;
    if (t.type === 'transfer') return t.accountId === id ? -t.amount : t.toAccountId === id ? t.amount : 0;
    if (t.accountId !== id) return 0;
    if (IN_TYPES.includes(t.type)) return t.amount;
    if (OUT_TYPES.includes(t.type)) return -t.amount;
    console.warn('نوع تراکنش ناشناخته در delta:', t.type);
    return 0;
  };

  /* کش سبک برای جلوگیری از O(حساب×تراکنش) تکراری در هر render (P1-8) */
  let cachedEpoch = -1;
  const balCache = new Map();
  function ensureCache() {
    const ep = DB.getCacheEpoch ? DB.getCacheEpoch() : -1;
    if (ep !== cachedEpoch) {
      balCache.clear();
      cachedEpoch = ep;
    }
  }

  /* موجودی تا یک تاریخ مشخص (پیش‌فرض امروز در balance()). بدون iso همه تراکنش‌ها */
  const balanceAt = (a, iso) => {
    if (!a) return 0;
    const key = a.id + '|' + (iso || '*');
    ensureCache();
    if (balCache.has(key)) return balCache.get(key);
    const txs = Calc.activeTx(DB.get().transactions);
    let sum = a.opening || 0;
    for (let i = 0; i < txs.length; i++) {
      const t = txs[i];
      if (iso && t.date > iso) continue;
      if (t.accountId !== a.id && t.toAccountId !== a.id) continue;
      const next = sum + delta(t, a.id);
      if (!Number.isSafeInteger(next)) throw new Error('موجودی حساب از محدوده عدد صحیح امن خارج شده است.');
      sum = next;
    }
    balCache.set(key, sum);
    return sum;
  };

  const balance = a => balanceAt(a, Calc.todayIso());
  const all = (includeArchived = true) => (DB.get().accounts || []).filter(a => includeArchived || !a.archived);
  const active = () => all(false);

  function add(name, type, opening, demo) {
    const clean = Calc.trimLimit(name, 80);
    if (!clean) throw new Error('نام حساب الزامی است');
    if (!Object.prototype.hasOwnProperty.call(TYPES, type)) throw new Error('نوع حساب نامعتبر است');
    if (!Number.isSafeInteger(opening)) throw new Error('موجودی اولیه نامعتبر است');
    return DB.commitWithLock(s => {
      if (s.accounts.some(a => !a.archived && Calc.normText(a.name) === Calc.normText(clean))) {
        throw new Error('حساب دیگری با این نام وجود دارد');
      }
      s.accounts.push({ id: DB.uid(), name: clean, type, opening, openedAt: Calc.todayIso(), archived: false, demo: !!demo });
      s.audit = s.audit || [];
      s.audit.push({ id: DB.uid(), at: new Date().toISOString(), action: 'account.add', detail: clean.slice(0, 200) });
      if (s.audit.length > 500) s.audit = s.audit.slice(-500);
    });
  }

  function rename(id, newName) {
    const clean = Calc.trimLimit(newName, 80);
    if (!clean) throw new Error('نام حساب الزامی است');
    return DB.commitWithLock(s => {
      const a = s.accounts.find(x => x.id === id);
      if (!a) throw new Error('حساب یافت نشد');
      if (s.accounts.some(x => x.id !== id && !x.archived && Calc.normText(x.name) === Calc.normText(clean))) {
        throw new Error('حساب دیگری با این نام وجود دارد');
      }
      const prev = a.name;
      a.name = clean;
      s.audit = s.audit || [];
      s.audit.push({ id: DB.uid(), at: new Date().toISOString(), action: 'account.rename', detail: `${prev} ← ${clean}`.slice(0, 200) });
      if (s.audit.length > 500) s.audit = s.audit.slice(-500);
    });
  }

  function archive(id, flag = true) {
    return DB.commitWithLock(s => {
      const a = s.accounts.find(x => x.id === id);
      if (!a) throw new Error('حساب یافت نشد');
      if (!flag && s.accounts.some(x => x.id !== id && !x.archived && Calc.normText(x.name) === Calc.normText(a.name))) {
        throw new Error('حساب فعال دیگری با این نام وجود دارد؛ ابتدا نام حساب را تغییر دهید.');
      }
      a.archived = !!flag;
      s.audit = s.audit || [];
      s.audit.push({ id: DB.uid(), at: new Date().toISOString(), action: flag ? 'account.archive' : 'account.unarchive', detail: a.name.slice(0, 200) });
      if (s.audit.length > 500) s.audit = s.audit.slice(-500);
    });
  }

  /* P0-2: اگر هر تراکنشی (حتی ابطال‌شده) به حساب ارجاع دارد، حذف ممنوع است؛ بایگانی پیشنهاد می‌شود. */
  function remove(id) {
    return DB.commitWithLock(s => {
      if ((s.transactions || []).some(t => t.accountId === id || t.toAccountId === id)) {
        throw new Error('این حساب دارای سابقه تراکنش (فعال یا ابطال‌شده) است و برای حفظ ردپا قابل حذف نیست؛ به‌جای حذف، آن را بایگانی کنید.');
      }
      if ((s.recurring || []).some(r => r && r.accountId === id)) {
        throw new Error('این حساب به یک تراکنش دوره‌ای فعال متصل است؛ ابتدا تراکنش دوره‌ای را حذف یا حساب را بایگانی کنید.');
      }
      s.accounts = s.accounts.filter(a => a.id !== id);
    });
  }

  const name = id => (DB.get().accounts.find(a => a.id === id) || {}).name || '—';

  /* بررسی کفایت موجودی قبل از برداشت/هزینه/انتقال/پرداخت. حساب اعتباری از این محدودیت مستثنی است. */
  /* P5-6: جلوگیری از ثبت تراکنش/حرکت مالی جدید روی حساب بایگانی‌شده در لایه API */
  function assertActive(s, accountId) {
    const a = (s.accounts || []).find(x => x.id === accountId);
    if (!a) throw new Error('حساب انتخاب نشده است');
    if (a.archived) throw new Error('حساب «' + a.name + '» بایگانی شده و پذیرش عملیات جدید ندارد.');
    return a;
  }

  function assertCanDebit(accountId, amount, date) {
    const s = DB.get();
    const allow = !!(s.settings && s.settings.allowOverdraft);
    const a = s.accounts.find(x => x.id === accountId);
    if (!a) throw new Error('حساب یافت نشد');
    if (allow || a.type === 'credit') return;
    const bal = balanceAt(a, date || Calc.todayIso());
    if (bal < amount) throw new Error('موجودی حساب کافی نیست (موجودی: ' + Calc.fmt(bal) + '، مبلغ: ' + Calc.fmt(amount) + ')');
  }

  return { TYPES, delta, balance, balanceAt, all, active, add, rename, archive, remove, name, assertActive, assertCanDebit };
})();
