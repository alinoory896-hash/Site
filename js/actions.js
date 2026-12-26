/* ===== عملیات واکشی فایل / بازیابی / پاک‌سازی ===== */
async function restoreFile(inp) {
  const file = inp.files && inp.files[0];
  if (!file) return;
  const cur = DB.get();
  const msg = `بازیابی فایل «${file.name}»\n\nتعداد رکوردهای فعلی:\n• حساب‌ها: ${cur.accounts.length}\n• تراکنش‌ها: ${cur.transactions.length}\n• قراردادها: ${cur.contracts.length}\n• دارایی‌ها: ${cur.assets.length}\n• بدهی‌ها: ${cur.debts.length}\n\nداده‌های فعلی جایگزین می‌شوند. ادامه می‌دهید؟`;
  if (!(await UI.confirm('بازیابی پشتیبان', msg, 'بازیابی', true))) { inp.value = ''; return; }
  try {
    if (file.size && file.size > Backup.MAX_IMPORT_BYTES) {
      throw new Error('حجم فایل پشتیبان بیش از حد مجاز (۱۰ مگابایت) است');
    }
    let password = '';
    const peek = await file.text();
    let isEnc = false;
    try { const parsedPeek = JSON.parse(peek); isEnc = !!(parsedPeek && parsedPeek._encrypted === true); } catch (_) {}
    if (isEnc) {
      const r = await UI.ask('رمز پشتیبان رمزگذاری‌شده', [{ name: 'pw', label: 'رمز عبور', kind: 'password' }]);
      if (!r || !r.pw) { inp.value = ''; return; }
      password = r.pw;
    }
    await Backup.importJSON(file, password, peek);
    toast('بازیابی با موفقیت انجام شد');
    inp.value = '';
    render();
  } catch (e) {
    toast(e.message || 'خطا در بازیابی');
    inp.value = '';
  }
}
async function wipe() {
  if (!(await UI.confirm('پاک‌سازی کامل', 'همه اطلاعات پاک می‌شود. این کار بازگشت‌ناپذیر است.', 'ادامه', true))) return;
  const r = await UI.ask('تأیید نهایی', [{ name: 'w', label: 'برای تأیید بنویسید: حذف', value: '' }]);
  if (!r || String(r.w || '').trim() !== 'حذف') { toast('تأیید نشد'); return; }

  // تغییر وضعیت Vault و جایگزینی دیتابیس باید زیر همان قفل بین‌تب انجام شوند.
  // فهرست کلیدهای حساس از تابع مرکزی برنامه دریافت می‌شود.
  await DB.withVaultLock(async () => {
    const sensitiveKeys = getVaultKeys();
    if (Vault.active()) {
      await Vault.disable(null, sensitiveKeys, async () => {
        if (typeof IDBStore !== 'undefined' && IDBStore && IDBStore.isSupported()) await DB.syncToIDB();
      });
    }

    // داخل قفل از replace استفاده می‌کنیم تا قفل تو در تو ایجاد نشود.
    await DB.replace(DB.empty());

    const extraKeys = Object.keys(localStorage).filter(k =>
      k === DB.AUTOSNAP_KEY || k === PIN_KEY || k === ERR_LOG_KEY || k === PIN_LOCK_KEY ||
      k.startsWith(DB.KEY + '-corrupt-')
    );
    for (const key of extraKeys) localStorage.removeItem(key);

    if (typeof IDBStore !== 'undefined' && IDBStore && IDBStore.isSupported()) {
      for (const key of sensitiveKeys) {
        if (key !== DB.KEY) await IDBStore.remove(key);
      }
    }
    DB.notifyVaultChanged(false);
  });

  toast('همه داده‌ها با موفقیت پاک شد');
  render();
}

/* ===== نگاشت صریح رویدادها (جایگزین کامل handlerهای قدیمی و window.*) (P2-7) ===== */
const ACTIONS = {
  'go': (el, e) => { e.preventDefault(); go(el.dataset.id); },
  'dash-range': el => { Dash.setRange(el.dataset.range); render(); },
  'dash-refresh': () => { render(); toast('داشبورد به‌روزرسانی شد'); },
  'quick-menu': () => quickMenu(),
  'clear-err-log': () => { try { localStorage.removeItem(ERR_LOG_KEY); } catch (err) { console.warn('err-log clear failed:', err); } toast('گزارش خطا پاک شد'); render(); },
  'add-amt-chip': el => {
    const wrap = el.closest && el.closest('label');
    const inp = (wrap && wrap.querySelector('input')) || document.getElementById('txAmountInp');
    if (!inp) return;
    const add = Number(el.dataset.amt) || 0;
    const cur = Calc.parseMoney(inp.value) || 0;
    const next = Math.max(0, cur + add);
    inp.value = next ? String(next) : '';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.focus();
  },
  'toggle-hc': () => {
    const next = getTheme() === 'hc' ? 'light' : 'hc';
    setThemePreference(next);
    toast(next === 'hc' ? 'حالت کنتراست بالا فعال شد' : 'حالت کنتراست بالا غیرفعال شد');
    render();
  },
  'menu': (el, e) => { e.preventDefault(); openMenu(); },
  'void-tx': el => UI.confirm('ابطال تراکنش', 'این تراکنش ابطال و اثر آن از موجودی حساب برگردانده می‌شود. ادامه می‌دهید؟', 'ابطال', true).then(ok => ok && safe(async () => {
    await Tx.voidTx(el.dataset.id, 'حذف توسط کاربر');
    toast('تراکنش ابطال شد'); render();
  })),
  'clear-tx-filter': () => { TXF = { type: '', accountId: '', sort: 'newest', minAmt: '', maxAmt: '', from: '', to: '' }; TXPAGE = 0; render(); },
  'edit-tx': el => { EDIT = el.dataset.id; render(); scrollTo(0, 0); },
  'cancel-edit-tx': () => { EDIT = null; render(); },
  'tx-prev': () => { TXPAGE = Math.max(0, TXPAGE - 1); render(); },
  'tx-next': el => { TXPAGE = Math.min(Number(el.dataset.max || 0), TXPAGE + 1); render(); },
  'wipe': () => safe(async () => wipe()),
  'del-acc': el => UI.confirm('حذف حساب', 'این حساب حذف شود؟ (حساب دارای تراکنش فقط بایگانی می‌شود)', 'حذف', true).then(ok => ok && safe(async () => { await Accounts.remove(el.dataset.id); toast('حذف شد'); render(); })),
  'rename-acc': el => safe(async () => {
    const a = DB.get().accounts.find(x => x.id === el.dataset.id); if (!a) return;
    const r = await UI.ask('تغییر نام حساب', [{ name: 'n', label: 'نام جدید', value: a.name }]);
    if (r) { await Accounts.rename(a.id, r.n); toast('نام تغییر کرد'); render(); }
  }),
  'archive-acc': el => safe(async () => {
    const flag = el.dataset.flag === '1';
    await Accounts.archive(el.dataset.id, flag);
    toast(flag ? 'حساب بایگانی شد' : 'حساب بازگردانی شد');
    render();
  }),
  'toggle-contract': el => { openC = openC === el.dataset.id ? null : el.dataset.id; render(); },
  'del-contract': el => UI.confirm('حذف قرارداد', 'قرارداد و اقساط آن حذف شود؟', 'حذف', true).then(ok => ok && safe(async () => { await Inst.remove(el.dataset.id); toast('حذف شد'); render(); })),
  'void-prepay': el => UI.confirm('ابطال پیش‌پرداخت', 'تراکنش پیش‌پرداخت ابطال شود و مبلغ به مانده قرارداد اضافه شود؟', 'ابطال', true).then(ok => ok && safe(async () => { await Inst.voidPrepay(el.dataset.id, 'ابطال پیش‌پرداخت توسط کاربر'); toast('پیش‌پرداخت ابطال شد'); render(); })),
  'register-prepay': el => UI.ask('ثبت مجدد پیش‌پرداخت', [
    { name: 'acc', label: 'حساب', kind: 'select', options: accList() },
    { name: 'date', label: 'تاریخ', kind: 'date', value: jNow() }
  ]).then(r => r && safe(async () => { await Inst.registerPrepay(el.dataset.id, r.acc, Calc.jToIso(r.date)); toast('پیش‌پرداخت ثبت شد'); render(); })),
  'scroll-form': () => {
    const f = document.querySelector('#view form[data-submit="add-contract"]') || document.querySelector('#view form');
    if (!f) return;
    const box = f.closest && f.closest('details.box');
    if (box) box.open = true;
    f.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const first = f.querySelector('input:not([type="hidden"]):not([disabled]), select:not([disabled])');
    if (first) try { first.focus({ preventScroll: true }); } catch (_) {}
  },
  'pay-multi': el => safe(async () => {
    const r = await UI.ask('پرداخت چند قسط', [{ name: 'a', label: 'مبلغ کل (بر اساس قدیمی‌ترین سررسید توزیع می‌شود)', kind: 'money' }]);
    if (r) { const p = pctx(); await Inst.pay(el.dataset.id, Calc.parseMoney(r.a), p.acc, p.date); render(); }
  }),
  'settle-c': el => safe(async () => {
    const r = await UI.ask('تسویه زودتر از موعد', [{ name: 'a', label: 'مبلغ تخفیف تسویه', kind: 'money', value: '0', allowZero: true }]);
    if (r) { const p = pctx(); await Inst.settle(el.dataset.id, Calc.parseMoney(r.a || '0'), p.acc, p.date); render(); }
  }),
  'pay-inst': el => safe(async () => {
    const n = Number(el.dataset.n);
    const r = await UI.ask('پرداخت قسط ' + n, [{ name: 'a', label: 'مبلغ پرداخت', kind: 'money' }]);
    if (r) { const p = pctx(); await Inst.pay(el.dataset.id, Calc.parseMoney(r.a), p.acc, p.date, n); render(); }
  }),
  'pen-inst': el => safe(async () => {
    const n = Number(el.dataset.n);
    const r = await UI.ask('جریمه دیرکرد قسط ' + n, [{ name: 'a', label: 'مبلغ جریمه', kind: 'money' }]);
    if (r) { await Inst.penalty(el.dataset.id, n, Calc.parseMoney(r.a)); render(); }
  }),
  'void-goal-tx': el => UI.confirm('ابطال تراکنش پس‌انداز', 'موجودی حساب و هدف برمی‌گردد. ادامه می‌دهید؟', 'ابطال', true).then(ok => ok && safe(async () => { await Savings.voidTx(el.dataset.id); render(); })),
  'reset-disc': el => UI.confirm('حذف تخفیف‌ها', 'همه تخفیف‌های این قرارداد حذف و به مانده اضافه شود؟', 'حذف', true).then(ok => ok && safe(async () => { await Inst.resetDiscounts(el.dataset.id); render(); })),
  'edit-contract': el => safe(async () => {
    const c = DB.get().contracts.find(x => x.id === el.dataset.id);
    const r = await UI.ask('ویرایش قرارداد', [{ name: 't', label: 'عنوان', value: c.title }, { name: 'p', label: 'طرف قرارداد', value: c.party, optional: true }, { name: 'n', label: 'شماره', value: c.number, optional: true }, { name: 'o', label: 'توضیحات', value: c.notes, optional: true }]);
    if (r) { await Inst.updateContract(c.id, { title: r.t, party: r.p, number: r.n, notes: r.o }); render(); }
  }),
  'edit-goal': el => safe(async () => {
    const g = DB.get().goals.find(x => x.id === el.dataset.id);
    const r = await UI.ask('ویرایش هدف', [{ name: 't', label: 'عنوان', value: g.title }, { name: 'm', label: 'مبلغ هدف', kind: 'money', value: String(g.target) }]);
    if (r) { await Savings.updateGoal(g.id, r.t.trim(), Calc.parseMoney(r.m)); render(); }
  }),
  'edit-rec': el => safe(async () => {
    const x = DB.get().recurring.find(y => y.id === el.dataset.id);
    const r = await UI.ask('ویرایش تراکنش دوره‌ای', [{ name: 't', label: 'عنوان', value: x.title }, { name: 'm', label: 'مبلغ', kind: 'money', value: String(x.amount) }]);
    if (r) { await Savings.updateRecurring(x.id, r.t.trim(), Calc.parseMoney(r.m)); render(); }
  }),
  'clear-pen': el => safe(async () => { await Inst.clearPenalty(el.dataset.id, Number(el.dataset.n)); render(); }),
  'due-inst': el => safe(async () => {
    const n = Number(el.dataset.n);
    const c = DB.get().contracts.find(x => x.id === el.dataset.id);
    const i = c && c.installments.find(x => x.n === n);
    if (!i) throw new Error('قسط یافت نشد');
    const r = await UI.ask('تغییر سررسید قسط ' + n, [{ name: 'd', label: 'سررسید جدید', kind: 'date', value: Calc.isoToJ(i.due) }]);
    if (r) { await Inst.setDue(el.dataset.id, n, Calc.jToIso(r.d)); render(); }
  }),
  'canc-inst': el => UI.confirm('لغو قسط', 'این قسط لغو شود؟', 'لغو', true).then(ok => ok && safe(async () => { await Inst.cancelInst(el.dataset.id, Number(el.dataset.n)); toast('لغو شد'); render(); })),
  'void-inst-pay': el => safe(async () => {
    if (!(await UI.confirm('ابطال پرداخت', 'این پرداخت ابطال شود؟ موجودی حساب برمی‌گردد.', 'ابطال', true))) return;
    const r = await UI.ask('دلیل ابطال', [{ name: 'reason', label: 'دلیل (اختیاری)', optional: true, value: 'ابطال توسط کاربر' }]);
    if (r === null) return;
    await Inst.voidPay(el.dataset.id, Number(el.dataset.n), el.dataset.pid, (r.reason || '').trim() || 'ابطال توسط کاربر');
    toast('پرداخت ابطال شد'); render();
  }),
  'edit-debt': el => safe(async () => {
    const d = DB.get().debts.find(x => x.id === el.dataset.id); if (!d) return;
    const r = await UI.ask('ویرایش', [{ name: 'p', label: 'نام طرف حساب', value: d.party }, { name: 't', label: 'مبلغ کل', kind: 'money', value: String(d.total) }, { name: 'u', label: 'سررسید (اختیاری)', kind: 'date', optional: true, value: d.due ? Calc.isoToJ(d.due) : '' }]);
    if (r) {
      let iso = '';
      if (r.u.trim()) { iso = Calc.jToIso(r.u); if (!iso) throw new Error('تاریخ نامعتبر است'); }
      await Debts.update(d.id, { party: r.p, total: Calc.parseMoney(r.t), due: iso });
      render();
    }
  }),
  'pay-debt': el => safe(async () => {
    const r = await UI.ask('ثبت مبلغ', [{ name: 'a', label: 'مبلغ', kind: 'money' }]);
    if (r) { await Debts.pay(el.dataset.id, Calc.parseMoney(r.a), $('#dAcc').value, Calc.jToIso($('#dDate').value)); toast('ثبت شد'); render(); }
  }),
  'del-debt': el => UI.confirm('حذف', 'این مورد حذف شود؟', 'حذف', true).then(ok => ok && safe(async () => { await Debts.remove(el.dataset.id); toast('حذف شد'); render(); })),
  'copy-debt': el => safe(async () => {
    const d = DB.get().debts.find(x => x.id === el.dataset.id); if (!d) return;
    const text = debtReminderText(d);
    let copied = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); copied = true; }
    } catch (_) {}
    if (!copied) {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.className = 'sr-only';
      document.body.appendChild(ta); ta.select();
      try { copied = document.execCommand('copy'); } catch (_) {}
      ta.remove();
    }
    toast(copied ? 'متن یادآوری کپی شد' : text);
  }),
  'del-budget': el => UI.confirm('حذف بودجه', 'بودجه این دسته حذف شود؟', 'حذف', true).then(ok => ok && safe(async () => {
    await DB.commitWithLock(s => { if (s.budgets && Object.prototype.hasOwnProperty.call(s.budgets, el.dataset.id)) { delete s.budgets[el.dataset.id]; pushAudit(s, 'budget_del', el.dataset.id); } });
    toast('بودجه حذف شد'); render();
  })),
  'record-recurring': el => safe(async () => { await Savings.record(el.dataset.id); toast('تراکنش این دوره ثبت شد'); render(); }),
  'del-recurring': el => UI.confirm('حذف تراکنش دوره‌ای', 'این تراکنش دوره‌ای حذف شود؟', 'حذف', true).then(ok => ok && safe(async () => {
    await Savings.removeRecurring(el.dataset.id);
    toast('حذف شد'); render();
  })),
  'topup-goal': el => safe(async () => {
    if (needAcc()) return;
    const g = (DB.get().goals || []).find(x => x.id === el.dataset.id); if (!g) return;
    const r = await UI.ask('افزودن پس‌انداز', [
      { name: 'amount', label: 'مبلغ اضافه‌شونده به «' + g.title + '»', kind: 'money' },
      { name: 'accountId', label: 'برداشت از کارت / حساب', kind: 'select', options: accList() },
      { name: 'date', label: 'تاریخ', kind: 'date', value: jNow() }
    ]);
    if (!r) return;
    const add = Calc.parseMoney(r.amount);
    const iso = Calc.jToIso(r.date);
    if (!Number.isSafeInteger(add) || add <= 0) throw new Error('مبلغ باید عدد صحیح مثبت باشد');
    if (iso > Calc.todayIso()) throw new Error('تاریخ آینده برای پس‌انداز مجاز نیست');
    if (!iso || !Calc.isValidIso(iso)) throw new Error('تاریخ نامعتبر است');
    await Savings.topup(g.id, add, r.accountId, iso);
    toast('مبلغ از حساب کم و به پس‌انداز اضافه شد'); render();
  }),
  'withdraw-goal': el => safe(async () => {
    if (needAcc()) return;
    const g = (DB.get().goals || []).find(x => x.id === el.dataset.id); if (!g) return;
    if (!g.saved || g.saved <= 0) { toast('موجودی این هدف پس‌انداز صفر است'); return; }
    const r = await UI.ask('برداشت از پس‌انداز', [
      { name: 'amount', label: 'مبلغ برداشت از «' + g.title + '»', kind: 'money' },
      { name: 'accountId', label: 'واریز به کارت / حساب', kind: 'select', options: accList() },
      { name: 'date', label: 'تاریخ', kind: 'date', value: jNow() }
    ]);
    if (!r) return;
    const amt = Calc.parseMoney(r.amount);
    const iso = Calc.jToIso(r.date);
    if (!Number.isSafeInteger(amt) || amt <= 0) throw new Error('مبلغ باید عدد صحیح مثبت باشد');
    if (iso > Calc.todayIso()) throw new Error('تاریخ آینده برای پس‌انداز مجاز نیست');
    if (!iso || !Calc.isValidIso(iso)) throw new Error('تاریخ نامعتبر است');
    await Savings.withdraw(g.id, amt, r.accountId, iso);
    toast('مبلغ از پس‌انداز کم و به حساب اضافه شد'); render();
  }),
  'archive-goal': el => safe(async () => {
    await Savings.archiveGoal(el.dataset.id);
    toast('هدف آرشیو شد (تاریخچه و امکان ابطال حفظ می‌ماند)'); render();
  }),
  'unarchive-goal': el => safe(async () => {
    await Savings.unarchiveGoal(el.dataset.id);
    toast('هدف از آرشیو خارج شد'); render();
  }),
  'del-goal': el => UI.confirm('حذف هدف', 'این هدف پس‌انداز حذف شود؟', 'حذف', true).then(ok => ok && safe(async () => {
    await Savings.removeGoal(el.dataset.id);
    toast('هدف حذف شد'); render();
  })),
  'void-debt-pay': el => safe(async () => {
    if (!(await UI.confirm('ابطال پرداخت', 'این پرداخت ابطال شود و موجودی حساب بازگردد؟', 'ابطال', true))) return;
    const r = await UI.ask('دلیل ابطال', [{ name: 'reason', label: 'دلیل (اختیاری)', optional: true, value: 'ابطال توسط کاربر' }]);
    if (r === null) return;
    await Debts.voidPay(el.dataset.id, el.dataset.pid, (r.reason || '').trim() || 'ابطال توسط کاربر');
    toast('پرداخت ابطال شد'); render();
  }),
  'cal-go': el => {
    CAL.m += Number(el.dataset.delta);
    if (CAL.m > 12) { CAL.m = 1; CAL.y++; }
    if (CAL.m < 1) { CAL.m = 12; CAL.y--; }
    render();
  },
  'cal-sel': el => { CAL.sel = el.dataset.date; render(); },
  'real-plan': el => safe(async () => { await Cal.realize(el.dataset.id, $('#calAcc').value); toast('تراکنش ثبت شد'); render(); }),
  'del-plan': el => UI.confirm('حذف برنامه', 'این برنامه مالی حذف شود؟', 'حذف', true).then(ok => ok && safe(async () => { await Cal.removePlanned(el.dataset.id); toast('حذف شد'); render(); })),
  'set-asset-val': el => safe(async () => {
    const r = await UI.ask('تغییر ارزش دارایی', [
      { name: 'v', label: 'ارزش جدید', kind: 'money' },
      { name: 'd', label: 'تاریخ ارزش‌گذاری (اختیاری)', kind: 'date', optional: true, value: Calc.isoToJ(Calc.todayIso()) }
    ]);
    if (r) {
      const iso = r.d ? Calc.jToIso(r.d) : Calc.todayIso();
      if (!iso || !Calc.isValidIso(iso)) throw new Error('تاریخ ارزش‌گذاری نامعتبر است');
      await Capital.setValue(el.dataset.id, Calc.parseMoney(r.v), iso);
      toast('ارزش و تاریخچه دارایی به‌روز شد'); render();
    }
  }),
  'dup-tx': el => safe(async () => {
    const t = (DB.get().transactions || []).find(x => x.id === el.dataset.id);
    if (!t) throw new Error('تراکنش یافت نشد');
    const ok = await UI.confirm('تکرار تراکنش', `«${t.title}» با مبلغ ${Calc.fmt(t.amount)} با تاریخ امروز دوباره ثبت شود؟`, 'ثبت', false);
    if (!ok) return;
    await Tx.add({
      type: t.type,
      title: t.title,
      amount: t.amount,
      date: Calc.todayIso(),
      accountId: t.accountId,
      toAccountId: t.toAccountId || '',
      category: t.category || '',
      ref: '',
      tags: Array.isArray(t.tags) ? [...t.tags] : []
    });
    toast('تراکنش با تاریخ امروز تکرار شد'); render();
  }),
  'del-asset': el => UI.confirm('حذف دارایی', 'این دارایی حذف شود؟', 'حذف', true).then(ok => ok && safe(async () => { await Capital.removeAsset(el.dataset.id); toast('حذف شد'); render(); })),
  'rm-cat': el => UI.confirm('حذف دسته', 'این دسته حذف شود؟', 'حذف', true).then(ok => ok && safe(async () => { await Cats.remove(el.dataset.kind, el.dataset.name); toast('حذف شد'); render(); })),
  'export-json': () => safe(() => Backup.exportJSON().then(() => { toast('پشتیبان JSON دانلود شد'); render(); })),
  'export-json-enc': () => safe(async () => {
    const r = await UI.ask('پشتیبان رمزگذاری‌شده', [
      { name: 'pw', label: 'رمز عبور (حداقل ۸ کاراکتر)', kind: 'password' },
      { name: 'pw2', label: 'تکرار رمز عبور', kind: 'password' }
    ]);
    if (!r || !r.pw) return;
    if (r.pw !== r.pw2) throw new Error('دو رمز عبور یکسان نیستند');
    await Backup.exportEncryptedJSON(r.pw);
    toast('پشتیبان رمزگذاری‌شده دانلود شد'); render();
  }),
  'export-csv': () => { Backup.exportCSV(); },
  'export-quarantine': () => { Backup.exportQuarantine(); },
  'restore-autosnap': () => UI.confirm('بازگردانی Snapshot', 'آخرین نسخه پشتیبان خودکار درون مرورگر بازگردانی شود؟ داده‌های فعلی جایگزین می‌شوند.', 'بازگردانی', true).then(ok => ok && safe(async () => {
    const snap = DB.getAutoSnapshot && DB.getAutoSnapshot();
    if (!snap || !snap.data) throw new Error('Snapshot خودکاری موجود نیست');
    await DB.recoverWithLock(snap.data);
    toast('Snapshot خودکار بازگردانی شد'); render();
  })),
  'clear-quarantine': () => UI.confirm('پاک‌سازی قرنطینه', 'آیا از پاک‌سازی لیست رکوردهای قرنطینه مطمئن هستید؟ پیشنهاد می‌شود ابتدا خروجی بگیرید.', 'پاک‌سازی', true).then(ok => ok && safe(async () => { await DB.clearQuarantine(); toast('پاک شد'); render(); })),
  'exp-rep': el => expRep(el.dataset.kind),
  'rep-preset': el => {
    const id = el.dataset.id;
    const todayIso = Calc.todayIso();
    const tj = Calc.toJalali(+todayIso.slice(0, 4), +todayIso.slice(5, 7), +todayIso.slice(8, 10));
    const pad = n => String(n).padStart(2, '0');
    const jToday = `${tj[0]}/${pad(tj[1])}/${pad(tj[2])}`;
    if (id === 'today') { RF.from = jToday; RF.to = jToday; }
    else if (id === '7d') { RF.from = Calc.isoToJ(Calc.addDays(todayIso, -6)); RF.to = jToday; }
    else if (id === 'month') { RF.from = `${tj[0]}/${pad(tj[1])}/01`; RF.to = `${tj[0]}/${pad(tj[1])}/${pad(Calc.monthDaysJ(tj[0], tj[1]))}`; }
    else if (id === 'year') { RF.from = `${tj[0]}/01/01`; RF.to = `${tj[0]}/12/${pad(Calc.monthDaysJ(tj[0], 12))}`; }
    else { RF.from = ''; RF.to = ''; }
    render();
  },
  'print': () => window.print(),
  'download-corrupt': () => { const raw = DB.downloadCorruptRaw(); if (raw != null) Backup.dl('capital-manager-corrupt-raw.txt', raw, 'text/plain'); },
  'fresh-recovery': () => UI.confirm('شروع تازه', 'نسخه خام داده خراب جداگانه حفظ می‌شود؛ داده فعال با ساختار خالی جایگزین خواهد شد. ادامه می‌دهید؟', 'شروع تازه', true).then(ok => ok && safe(async () => { await DB.startFreshWithLock(); toast('فضای داده جدید آماده شد'); render(); })),
  'set-pin': () => safe(async () => {
    if (!(await askOldPin())) return;
    const r = await UI.ask('تنظیم قفل پین', [
      { name: 'pin', label: 'پین جدید (حداقل ۶ کاراکتر)', kind: 'password' },
      { name: 'pin2', label: 'تکرار پین جدید', kind: 'password' }
    ]);
    if (!r || !r.pin || r.pin.length < 6) throw new Error('پین باید حداقل ۶ کاراکتر باشد');
    if (r.pin !== r.pin2) throw new Error('دو پین واردشده یکسان نیستند');
    const hashed = await hashPin(r.pin);
    localStorage.setItem(PIN_KEY, JSON.stringify(hashed));
    pinUnlocked = true;
    toast('قفل پین فعال شد');
    render();
  }),
  'remove-pin': () => UI.confirm('حذف قفل پین', 'قفل پین غیرفعال شود؟', 'حذف', true).then(ok => ok && safe(async () => {
    if (!(await askOldPin())) return;
    localStorage.removeItem(PIN_KEY);
    toast('قفل پین غیرفعال شد');
    render();
  })),
  'sw-reload': () => {
    if (swWaiting && navigator.serviceWorker) {
      let reloaded = false;
      const doReload = () => { if (!reloaded) { reloaded = true; location.reload(); } };
      navigator.serviceWorker.addEventListener('controllerchange', doReload, { once: true });
      swWaiting.postMessage({ type: 'SKIP_WAITING' });
      setTimeout(doReload, 1500);
    } else {
      location.reload();
    }
  }
};

const SUBMITS = {
  'noop': () => {},
  'add-tx': f => safe(async () => {
    const v = fd(f);
    const t = { type: v.type, title: v.title.trim(), amount: Calc.parseMoney(v.amount), date: Calc.jToIso(v.date), accountId: v.accountId, toAccountId: v.type === 'transfer' ? v.toAccountId : '', category: v.category.trim(), ref: v.ref.trim(), tags: v.tags || '' };
    if (EDIT) { await Tx.update(EDIT, t); EDIT = null; toast('ویرایش شد'); }
    else { await Tx.add(t); toast('ثبت شد'); }
    render();
  }),
  'add-acc': f => safe(async () => { const v = fd(f); if (v.neg && v.type !== 'credit') throw new Error('موجودی منفی فقط برای حساب اعتباری مجاز است');
    await Accounts.add(v.name, v.type, v.neg ? -Calc.parseMoney(v.opening) : Calc.parseMoney(v.opening)); toast('حساب افزوده شد'); render(); }),
  'save-set': f => safe(async () => {
    const v = fd(f);
    const ad = Calc.parseMoney(v.alertDays), dp = Calc.parseMoney(v.dropPct);
    // P2-9: بازه‌های همساز با DB.validate
    if (!(ad >= 0 && ad <= 3650) || !(dp >= 0 && dp <= 100)) throw new Error('مقادیر هشدار نامعتبر است (روز: ۰ تا ۳۶۵۰، درصد: ۰ تا ۱۰۰)');
    const curUnit = DB.get().settings.unit || 'تومان';
    if (v.unit !== curUnit && DB.convertCurrencyUnit) {
      try { DB.saveAutoSnapshot(DB.get()); } catch (_) {}
    }
    await DB.commitWithLock(s => {
      if (v.unit !== (s.settings.unit || 'تومان') && DB.convertCurrencyUnit) {
        DB.convertCurrencyUnit(s, s.settings.unit || 'تومان', v.unit);
      }
      Object.assign(s.settings, { name: APP_NAME, unit: v.unit, alertDays: ad, dropPct: dp, allowOverdraft: v.allowOverdraft === 'true' });
    });
    render(); toast('ذخیره شد');
  }),
  'add-contract': f => safe(async () => {
    const v = fd(f), m = Calc.parseMoney;
    const prepay = m(v.prepay || '0') || 0;
    const prepayAcc = prepay > 0 ? (v.prepayAccountId || '') : '';
    await Inst.create({
      title: v.title, party: v.party.trim(), number: v.number.trim(), direction: v.direction,
      total: m(v.total), prepay, profit: m(v.profit || '0') || 0, count: m(v.count), amount: m(v.amount),
      startDate: Calc.jToIso(v.startDate), firstDue: Calc.jToIso(v.firstDue), period: v.period,
      days: m(v.days) || 15, notes: v.notes.trim(), prepayAccountId: prepayAcc || undefined
    });
    toast('قرارداد ایجاد شد'); render();
  }),
  'add-debt': f => safe(async () => {
    const v = fd(f);
    let due = '';
    if (v.due.trim()) { due = Calc.jToIso(v.due); if (!due) throw new Error('تاریخ سررسید نامعتبر است'); }
    const cashOpts = v.cashAccountId ? { accountId: v.cashAccountId, date: Calc.todayIso() } : null;
    await Debts.add(v.kind, v.party, Calc.parseMoney(v.total), due, v.notes, cashOpts);
    toast('ثبت شد'); render();
  }),
  'apply-tx-filter': f => safe(() => {
    const v = fd(f);
    const minAmt = (v.minAmt || '').trim();
    const maxAmt = (v.maxAmt || '').trim();
    const from = (v.from || '').trim();
    const to = (v.to || '').trim();
    const minN = minAmt ? Calc.parseMoney(minAmt) : NaN;
    const maxN = maxAmt ? Calc.parseMoney(maxAmt) : NaN;
    if (minAmt && !Number.isSafeInteger(minN)) throw new Error('حداقل مبلغ نامعتبر است');
    if (maxAmt && !Number.isSafeInteger(maxN)) throw new Error('حداکثر مبلغ نامعتبر است');
    if (Number.isSafeInteger(minN) && Number.isSafeInteger(maxN) && minN > maxN) throw new Error('حداقل مبلغ نمی‌تواند بیشتر از حداکثر مبلغ باشد');
    const fromIso = from ? Calc.jToIso(from) : '';
    const toIso = to ? Calc.jToIso(to) : '';
    if (from && (!fromIso || !Calc.isValidIso(fromIso))) throw new Error('تاریخ شروع فیلتر نامعتبر است (نمونه: 1405/01/01)');
    if (to && (!toIso || !Calc.isValidIso(toIso))) throw new Error('تاریخ پایان فیلتر نامعتبر است (نمونه: 1405/12/29)');
    if (fromIso && toIso && fromIso > toIso) throw new Error('تاریخ شروع نمی‌تواند بعد از تاریخ پایان باشد');
    TXF = { type: v.type || '', accountId: v.accountId || '', sort: ['newest','oldest','amount_desc','amount_asc'].includes(v.sort) ? v.sort : 'newest', minAmt, maxAmt, from, to };
    TXPAGE = 0;
    render();
  }),
  'apply-report': f => { RF = fd(f); render(); },
  'add-plan': f => safe(async () => { const v = fd(f); await Cal.addPlanned(v.kind, v.title, Calc.parseMoney(v.amount), Calc.jToIso(v.date)); render(); }),
  'add-cat': f => safe(async () => { await Cats.add(f.dataset.kind, fd(f).n); render(); }),
  'add-capital': f => safe(async () => { const v = fd(f); await Capital.record(v.cap, Calc.parseMoney(v.amount), v.accountId, Calc.jToIso(v.date)); toast('ثبت شد'); render(); }),
  'add-asset': f => safe(async () => { const v = fd(f); await Capital.addAsset(v.title, v.type, Calc.parseMoney(v.initial), Calc.parseMoney(v.current), Calc.jToIso(v.date), ''); toast('دارایی افزوده شد'); render(); }),
  'set-budget': f => safe(async () => {
    const v = fd(f);
    const cat = String(v.category || '').trim();
    const limit = Calc.parseMoney(v.limit);
    if (!cat || ['__proto__','constructor','prototype'].includes(cat)) throw new Error('دسته هزینه نامعتبر است');
    if (!Number.isSafeInteger(limit) || limit <= 0) throw new Error('سقف بودجه باید عدد صحیح مثبت باشد');
    await DB.commitWithLock(s => { s.budgets = s.budgets && typeof s.budgets === 'object' ? s.budgets : {}; s.budgets[cat] = limit; pushAudit(s, 'budget_set', cat + ': ' + limit); });
    toast('بودجه ذخیره شد'); render();
  }),
  'add-recurring': f => safe(async () => {
    const v = fd(f);
    const title = String(v.title || '').trim();
    const amount = Calc.parseMoney(v.amount);
    const nextDate = Calc.jToIso(v.nextDate);
    await Savings.addRecurring({ kind: v.kind, title, amount, period: v.period, accountId: v.accountId, category: String(v.category || '').trim(), nextDate });
    toast('تراکنش دوره‌ای افزوده شد'); render();
  }),
  'add-goal': f => safe(async () => {
    const v = fd(f);
    const title = String(v.title || '').trim();
    const target = Calc.parseMoney(v.target);
    const saved = v.saved && String(v.saved).trim() ? Calc.parseMoney(v.saved) : 0;
    const accountId = String(v.accountId || '').trim();
    await Savings.addGoal(title, target, saved, accountId);
    toast('هدف پس‌انداز افزوده شد'); render();
  })
};

const CHANGES = {
  'toggle-voided': el => { SHOW_VOIDED = el.checked; TXPAGE = 0; render({ preserveForms: true }); },
  'toggle-archived-acc': el => { SHOW_ARCHIVED_ACC = el.checked; render({ preserveForms: true }); },
  'tx-type-change': el => { const w = document.getElementById('toAccWrap'); if (w) w.classList.toggle('hidden', el.value !== 'transfer'); },
  'dryrun-restore-file': el => safe(async () => {
    const f = el.files && el.files[0];
    el.value = '';
    if (!f) return;
    if (f.size > 15 * 1024 * 1024) throw new Error('حجم فایل پشتیبان بیش از ۱۵ مگابایت است');
    const txt = await f.text();
    let parsed;
    try { parsed = JSON.parse(txt); } catch (_) { throw new Error('فایل JSON معتبر نیست'); }
    if (parsed && parsed.encrypted === true) {
      toast('فایل رمزگذاری‌شده است؛ برای بررسی کامل رمز آن را در بازیابی وارد کنید');
      return;
    }
    const payload = parsed && parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;
    const errs = DB.validate(payload, { strict: true });
    if (errs.length) {
      await UI.confirm('خطا در سلامت پشتیبان', errs.slice(0, 6).join('\n'), 'متوجه شدم', true);
      return;
    }
    const summary = `حساب‌ها: ${(payload.accounts || []).length} | تراکنش‌ها: ${(payload.transactions || []).length} | قراردادها: ${(payload.contracts || []).length}`;
    toast('فایل پشتیبان سالم است — ' + summary);
  }),
  'restore-file': el => restoreFile(el)
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const fn = ACTIONS[el.dataset.action];
  if (fn) fn(el, e);
});
document.addEventListener('submit', e => {
  const f = e.target.closest('form[data-submit]');
  if (!f) return;
  e.preventDefault();
  if (f.dataset.busy === '1') return;
  const fn = SUBMITS[f.dataset.submit];
  if (!fn) return;
  f.dataset.busy = '1';
  const btns = [...f.querySelectorAll('button[type="submit"]')];
  btns.forEach(b => { b.disabled = true; });
  Promise.resolve().then(() => fn(f, e)).finally(() => {
    delete f.dataset.busy;
    btns.forEach(b => { if (b.isConnected) b.disabled = false; });
  });
});
document.addEventListener('change', e => {
  const el = e.target.closest('[data-change]');
  if (!el) return;
  const fn = CHANGES[el.dataset.change];
  if (fn) fn(el, e);
});

