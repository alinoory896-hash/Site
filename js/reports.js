/* گزارش‌های مالی: هر گزارش {title, cols, rows, foot} برمی‌گرداند؛ عدد = مبلغ، رشته = متن */
const Rep = (() => {
  const LIST = { income: 'گزارش جامع درآمدها', expense: 'گزارش جامع هزینه‌ها', pl: 'گزارش سود و زیان', flow: 'گزارش گردش حساب‌ها', instPaid: 'اقساط پرداخت‌شده', instRem: 'اقساط باقی‌مانده', instLate: 'اقساط معوق', recv: 'گزارش مطالبات', pay: 'گزارش بدهی‌ها', monthly: 'عملکرد ماهانه', yearly: 'عملکرد سالانه', tx: 'تراکنش‌های یک بازه', contract: 'سود و جریمه هر قرارداد', party: 'عملکرد هر طرف قرارداد' };
  const inR = (d, F) => (!F.from || d >= F.from) && (!F.to || d <= F.to);
  const match = (t, F) => inR(t.date, F) && (!F.type || t.type === F.type) && (!F.category || Calc.normText(t.category || '').includes(Calc.normText(F.category))) && (!F.accountId || t.accountId === F.accountId || t.toAccountId === F.accountId) && (!F.party || Calc.normText(t.title || '').includes(Calc.normText(F.party)));
  const txs = (F, types) => Tx.sorted(false).filter(t => match(t, F) && (!types || types.includes(t.type)));
  const TXC = ['تاریخ', 'نوع', 'عنوان', 'دسته', 'حساب', 'مبلغ'];
  const txRows = l => l.map(t => [Calc.isoToJ(t.date), Tx.LABEL[t.type], t.title, t.category || '', Accounts.name(t.accountId), t.amount]);
  const sum = (rows, i) => Calc.safeSum(rows, r => r[i], 'جمع گزارش');
  const foot = (rows, n, idx) => { const f = Array(n).fill(''); f[0] = 'جمع'; idx.forEach(i => f[i] = sum(rows, i)); return f; };
  const pOk = (F, ...names) => !F.party || names.some(n => Calc.normText(n || '').includes(Calc.normText(F.party)));
  const sOk = (F, st) => !F.status || st.includes(F.status);

  /* ردیف‌های اقساط با فیلتر؛ در حالت payMode فقط پرداخت‌های ابطال‌نشده (P0-7) */
  function instRows(F, pred, payMode) {
    const out = [];
    Inst.all().forEach(c => {
      if (!pOk(F, c.party, c.title)) return;
      c.installments.forEach(i => {
        if (!sOk(F, Inst.status(i))) return;
        if (payMode) {
          (i.payments || []).filter(p => p && !p.voidedAt).forEach(p => {
            if (inR(p.date, F)) out.push([Calc.isoToJ(p.date), c.title, c.party, String(i.n), p.amount]);
          });
        } else if (pred(i) && inR(i.due, F)) {
          out.push([c.title, c.party, String(i.n), Calc.isoToJ(i.due), Inst.rem(i), Inst.status(i)]);
        }
      });
    });
    return out;
  }

  function period(F, keyf, title) {
    const m = {};
    txs(F, ['income', 'expense']).forEach(t => {
      const k = keyf(t.date), r = m[k] = m[k] || [k, 0, 0, 0, 0];
      if (t.type === 'income') r[1] = Calc.safeAdd(r[1], t.amount, 'درآمد دوره‌ای گزارش'); else r[2] = Calc.safeAdd(r[2], t.amount, 'هزینه دوره‌ای گزارش');
      r[3] = Calc.safeSubtract(r[1], r[2], 'سود/زیان دوره‌ای گزارش');
      r[4]++;
    });
    const rows = Object.values(m).sort((a, b) => a[0].localeCompare(b[0])).map(r => [r[0], r[1], r[2], r[3], String(r[4])]);
    return { title, cols: ['دوره', 'درآمد', 'هزینه', 'سود/زیان', 'تعداد تراکنش'], rows, foot: foot(rows, 5, [1, 2, 3]) };
  }

  function debtRep(F, kind) {
    const rows = Debts.all(kind).filter(d => pOk(F, d.party) && sOk(F, Debts.status(d).replace('پرداخت/وصول', 'پرداخت').replace('وصول', 'پرداخت')) && (!d.due || inR(d.due, F))).map(d => [d.party, d.total, Debts.paid(d), Debts.rem(d), d.due ? Calc.isoToJ(d.due) : '—', Debts.status(d)]);
    return { title: LIST[kind], cols: ['طرف حساب', 'مبلغ کل', kind === 'recv' ? 'دریافت‌شده' : 'پرداخت‌شده', 'مانده', 'سررسید', 'وضعیت'], rows, foot: foot(rows, 6, [1, 2, 3]) };
  }

  function run(id, F) {
    const S = DB.get(), T = LIST[id];
    const active = Calc.activeTx(S.transactions);
    if (id === 'income' || id === 'expense') { const rows = txRows(txs(F, [id])); return { title: T, cols: TXC, rows, foot: foot(rows, 6, [5]) }; }
    if (id === 'tx') { const rows = txRows(txs(F)); return { title: T, cols: TXC, rows }; }
    if (id === 'pl') {
      const l = txs(F, ['income', 'expense']), cat = {};
      // یک جمع امن به‌ازای هر دسته؛ جمع کل از دسته‌ها استخراج می‌شود تا هر تراکنش دوبار جمع نشود.
      l.forEach(t => {
        const k = t.type + '|' + (t.category || 'بدون دسته');
        cat[k] = Calc.safeAdd(cat[k] || 0, t.amount, 'جمع دسته‌بندی گزارش');
      });
      const entries = Object.entries(cat);
      const inc = Calc.safeSum(entries.filter(([k]) => k.startsWith('income|')), ([, value]) => value, 'درآمد گزارش سود و زیان');
      const exp = Calc.safeSum(entries.filter(([k]) => k.startsWith('expense|')), ([, value]) => value, 'هزینه گزارش سود و زیان');
      // سود عملیاتی (درآمد - هزینه) جدا از سود تحقق‌یافته اقساط گزارش می‌شود تا دو مفهوم مخلوط نشوند (P3-2)
      const rows = [['درآمد کل', inc]]
        .concat(Object.entries(cat).filter(([k]) => k.startsWith('income')).map(([k, v]) => ['   ' + k.split('|')[1], v]),
          [['هزینه کل', exp]],
          Object.entries(cat).filter(([k]) => k.startsWith('expense')).map(([k, v]) => ['   ' + k.split('|')[1], v]),
          [['سود/زیان عملیاتی (درآمد − هزینه)', Calc.safeSubtract(inc, exp, 'سود/زیان عملیاتی')]]);
      return { title: T, cols: ['شرح', 'مبلغ'], rows };
    }
    if (id === 'monthly') return period(F, d => Calc.monthKey(d), T);
    if (id === 'yearly') return period(F, d => Calc.isoToJ(d).slice(0, 4), T);
    if (id === 'flow') {
      const rows = S.accounts.filter(a => !F.accountId || a.id === F.accountId).map(a => {
        const before = F.from ? Calc.safeAdd(a.opening, Calc.safeSum(active.filter(t => t.date < F.from), t => Accounts.delta(t, a.id), 'گردش قبل از بازه'), 'مانده ابتدای گزارش') : a.opening;
        const l = active.filter(t => inR(t.date, F)).map(t => Accounts.delta(t, a.id));
        const inn = Calc.safeSum(l.filter(x => x > 0), x => x, 'ورودی حساب در بازه'), out = -Calc.safeSum(l.filter(x => x < 0), x => x, 'خروجی حساب در بازه');
        return [a.name, before, inn, out, Calc.safeSubtract(Calc.safeAdd(before, inn, 'مانده انتهای بازه'), out, 'مانده انتهای بازه')];
      });
      return { title: T, cols: ['حساب', 'مانده ابتدا', 'ورودی', 'خروجی', 'مانده انتها'], rows, foot: foot(rows, 5, [1, 2, 3, 4]) };
    }
    if (id === 'instPaid') { const rows = instRows(F, null, true); return { title: T, cols: ['تاریخ پرداخت', 'قرارداد', 'طرف قرارداد', 'قسط', 'مبلغ'], rows, foot: foot(rows, 5, [4]) }; }
    const IC = ['قرارداد', 'طرف قرارداد', 'قسط', 'سررسید', 'مانده', 'وضعیت'];
    if (id === 'instRem') { const rows = instRows(F, i => Inst.rem(i) > 0); return { title: T, cols: IC, rows, foot: foot(rows, 6, [4]) }; }
    if (id === 'instLate') { const rows = instRows(F, i => Inst.rem(i) > 0 && i.due < Calc.todayIso()); return { title: T, cols: IC, rows, foot: foot(rows, 6, [4]) }; }
    if (id === 'recv' || id === 'pay') return debtRep(F, id);
    if (id === 'contract') {
      const rows = S.contracts.filter(c => pOk(F, c.party, c.title) && (!(F.from || F.to) || (c.startDate && inR(c.startDate, F)))).map(c => {
        const x = Inst.sumC(c);
        return [c.title, c.party, c.direction === 'receive' ? 'دریافتی' : 'پرداختی', c.total, c.prepay, x.paid, x.remaining, Calc.safeSum(c.installments, i => i.penalty || 0, 'جمع جریمه‌های قرارداد'), Calc.safeSum(c.installments, i => i.discount || 0, 'جمع تخفیف‌های قرارداد'), c.profit || 0, Inst.realized(c)];
      });
      return { title: T, cols: ['قرارداد', 'طرف', 'جهت', 'مبلغ کل', 'پیش‌پرداخت', 'پرداخت‌شده اقساط', 'مانده', 'جریمه‌ها', 'تخفیف‌ها', 'سود قرارداد', 'سود تحقق‌یافته'], rows, foot: foot(rows, 11, [3, 4, 5, 6, 7, 8, 9, 10]) };
    }
    if (id === 'party') {
      const m = {}, g = n => m[n || '—'] = m[n || '—'] || [n || '—', 0, 0, 0, 0, 0, 0];
      const hasRange = !!(F.from || F.to);
      S.contracts.filter(c => !hasRange || (c.startDate && inR(c.startDate, F))).forEach(c => { const r = g(c.party), x = Inst.sumC(c); r[1]++; r[2] = Calc.safeAdd(r[2], x.paid, 'پرداخت‌های طرف حساب'); if (c.direction === 'receive') r[3] = Calc.safeAdd(r[3], x.remaining, 'مطالبات قراردادی طرف حساب'); else r[4] = Calc.safeAdd(r[4], x.remaining, 'بدهی قراردادی طرف حساب'); });
      S.debts.filter(d => !hasRange || !d.due || inR(d.due, F)).forEach(d => { const r = g(d.party); if (d.kind === 'recv') r[5] = Calc.safeAdd(r[5], Debts.rem(d), 'مطالبات طرف حساب'); else r[6] = Calc.safeAdd(r[6], Debts.rem(d), 'بدهی طرف حساب'); });
      const rows = Object.values(m).filter(r => pOk(F, r[0])).map(r => [r[0], String(r[1]), r[2], r[3], r[4], r[5], r[6]]);
      return { title: T, cols: ['طرف حساب', 'تعداد قرارداد', 'اقساط پرداخت‌شده', 'اقساط دریافتنی', 'اقساط پرداختنی', 'مطالبات', 'بدهی‌ها'], rows };
    }
    throw new Error('گزارش نامعتبر');
  }

  const cell = v => typeof v === 'number' ? Calc.fmt(v) : v;
  const safeCsvCell = Calc.safeCsvCell;
  const csv = r => '\uFEFF' + [r.cols].concat(r.rows, r.foot ? [r.foot] : []).map(x => x.map(safeCsvCell).join(',')).join('\n');
  /* خروجی جدول HTML با پسوند .xls (فایل XLSX باینری نیست؛ در UI به‌صراحت اطلاع داده می‌شود - P3-4) */
  const xls = r => '<html dir="rtl"><head><meta charset="UTF-8"></head><body><table border="1"><tr>' +
    r.cols.map(c => '<th>' + Calc.esc(c) + '</th>').join('') + '</tr>' +
    r.rows.concat(r.foot ? [r.foot] : []).map(x => '<tr>' + x.map(c => '<td>' + Calc.safeXlsCell(c) + '</td>').join('') + '</tr>').join('') +
    '</table></body></html>';

  return { LIST, run, cell, csv, xls, safeCsvCell };
})();
