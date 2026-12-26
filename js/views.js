/* نمودار میله‌ای ماهانه با SVG بدون inline style (P2-12) */
function monthlyBarSvg(m) {
  if (!m.length) return '<small>داده‌ای نیست</small>';
  const mx = Math.max(1, ...m.flatMap(x => [x.i, x.e]));
  const w = 420, h = 140, padB = 22, barArea = h - padB - 10;
  const slot = w / m.length, bw = Math.min(22, slot * 0.34);
  const bars = m.map((x, idx) => {
    const cx = idx * slot + slot / 2;
    const ih = Math.max(2, Math.round((x.i / mx) * barArea));
    const eh = Math.max(2, Math.round((x.e / mx) * barArea));
    return `<rect x="${(cx - bw - 1).toFixed(1)}" y="${(h - padB - ih).toFixed(1)}" width="${bw.toFixed(1)}" height="${ih}" rx="4" fill="var(--ok)"><title>درآمد ${esc(x.k)}: ${Calc.fmt(x.i)}</title></rect>` +
      `<rect x="${(cx + 1).toFixed(1)}" y="${(h - padB - eh).toFixed(1)}" width="${bw.toFixed(1)}" height="${eh}" rx="4" fill="var(--bad)"><title>هزینه ${esc(x.k)}: ${Calc.fmt(x.e)}</title></rect>` +
      `<text x="${cx.toFixed(1)}" y="${h - 6}" font-size="10" text-anchor="middle" fill="var(--mut)">${esc(x.k.slice(2))}</text>`;
  }).join('');
  return `<svg class="bar-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="نمودار درآمد و هزینه ماهانه">${bars}</svg>`;
}

/* ===== بودجه ماهانه، تراکنش دوره‌ای، اهداف پس‌انداز و یادآوری بدهی (v17) ===== */
function pushAudit(s, action, detail) {
  if (DB.pushAudit) return DB.pushAudit(s, action, detail);
}
function currentMonthKeyJ() {
  const iso = Calc.todayIso();
  const [jy, jm] = Calc.toJalali(+iso.slice(0, 4), +iso.slice(5, 7), +iso.slice(8, 10));
  return `${jy}-${String(jm).padStart(2, '0')}`;
}
function budgetSummary() {
  const st = DB.get();
  const budgets = st.budgets && typeof st.budgets === 'object' ? st.budgets : {};
  const keys = Object.keys(budgets).filter(k => Number.isSafeInteger(budgets[k]) && budgets[k] > 0);
  if (!keys.length) return [];
  const [jy, jm] = currentMonthKeyJ().split('-').map(Number);
  const gStart = Calc.toGregorian(jy, jm, 1), gEnd = Calc.toGregorian(jy, jm, Calc.monthDaysJ(jy, jm));
  const p2 = n => String(n).padStart(2, '0');
  const startIso = `${gStart[0]}-${p2(gStart[1])}-${p2(gStart[2])}`;
  const endIso = `${gEnd[0]}-${p2(gEnd[1])}-${p2(gEnd[2])}`;
  const spent = {};
  for (const t of (st.transactions || [])) {
    if (!t || t.voidedAt || t.type !== 'expense' || !t.date || t.date < startIso || t.date > endIso || !Calc.isValidIso(t.date)) continue;
    const cat = String(t.category || '').trim();
    if (cat && Number.isSafeInteger(t.amount) && t.amount > 0) {
      spent[cat] = Calc.safeAdd(spent[cat] || 0, t.amount, 'جمع هزینه بودجه ماهانه');
    }
  }
  return keys.map(cat => {
    const limit = budgets[cat];
    const used = spent[cat] || 0;
    const pct = Math.round((used / limit) * 100);
    const level = pct >= 100 ? 'over' : pct >= 80 ? 'warn' : 'ok';
    return { cat, limit, used, rem: limit - used, pct, level };
  });
}
function budgetsDashboardCard() {
  const items = budgetSummary();
  if (!items.length) return '';
  return `<div class="card"><b>بودجه ماهانه دسته‌ها</b><div class="budget-list">${items.map(b => {
    const badge = b.level === 'over'
      ? '<span class="st chip-bad">عبور از سقف</span>'
      : b.level === 'warn'
        ? '<span class="st chip-warn">هشدار ۸۰٪+</span>'
        : '<span class="st chip-ok">در محدوده</span>';
    const remTxt = b.rem >= 0 ? `مانده: ${money(b.rem)}` : `اضافه‌خرج: ${money(-b.rem)}`;
    return `<div class="budget-item">
      <div class="budget-head"><b>${esc(b.cat)}</b>${badge}</div>
      <progress class="budget-progress ${b.level === 'ok' ? '' : b.level}" value="${Math.min(100, b.pct)}" max="100" aria-label="پیشرفت بودجه ${esc(b.cat)}"></progress>
      <div class="budget-meta"><span>${money(b.used)} از ${money(b.limit)} (${b.pct}٪)</span><span>${remTxt}</span></div>
    </div>`;
  }).join('')}</div></div>`;
}
function budgetSettingsCard() {
  const budgets = DB.get().budgets || {};
  const entries = Object.entries(budgets).filter(([, v]) => Number.isSafeInteger(v) && v > 0);
  const expCats = Cats.get('expense');
  const opts = expCats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
  return `<div class="card"><b>بودجه ماهانه دسته‌های هزینه</b>
    <form class="f mt-8" data-submit="set-budget">
      <label>دسته هزینه${expCats.length ? `<select name="category">${opts}</select>` : `<input name="category" maxlength="80" placeholder="مثلاً خوراک" required>`}</label>
      <label>سقف ماهانه<input name="limit" data-kind="money" inputmode="numeric" placeholder="مبلغ" required></label>
      <button type="submit" class="p">ذخیره بودجه</button>
    </form>
    ${entries.length ? `<div class="budget-list">${entries.map(([k, v]) => `<div class="budget-item"><div class="budget-head"><b>${esc(k)}</b><span>${money(v)}</span><button type="button" class="d" data-action="del-budget" data-id="${esc(k)}">حذف</button></div></div>`).join('')}</div>` : '<p class="info-note">هنوز بودجه‌ای تعریف نشده است.</p>'}
  </div>`;
}
function recurringCard() {
  const list = (DB.get().recurring || []).slice().sort((a, b) => String(a.nextDate).localeCompare(String(b.nextDate)));
  const today = Calc.todayIso();
  const cats = [...new Set([...Cats.get('expense'), ...Cats.get('income')])].map(c => `<option value="${esc(c)}">`).join('');
  const hasActiveAcc = Accounts.active().length > 0;
  return `<div class="card"><b>تراکنش‌های دوره‌ای (هفتگی / ماهانه)</b>
    ${!hasActiveAcc ? '<p class="info-note">برای افزودن تراکنش دوره‌ای، ابتدا یک حساب فعال در بخش «حساب‌ها» بسازید.</p>' : ''}
    <form class="f mt-8" data-submit="add-recurring">
      <label>نوع<select name="kind"><option value="expense">هزینه دوره‌ای</option><option value="income">درآمد دوره‌ای</option></select></label>
      <label>عنوان<input name="title" maxlength="120" placeholder="مثلاً اجاره یا حقوق" required></label>
      <label>مبلغ<input name="amount" inputmode="numeric" required></label>
      <label>دوره<select name="period"><option value="monthly">ماهانه</option><option value="weekly">هفتگی</option></select></label>
      <label>حساب<select name="accountId">${accOpts(false)}</select></label>
      <label>تاریخ شروع / سررسید بعدی<input name="nextDate" data-kind="date" value="${Calc.isoToJ(CAL.sel)}"></label>
      <label>دسته<input name="category" list="recCatList" maxlength="80"></label><datalist id="recCatList">${cats}</datalist>
      <button type="submit" class="p"${hasActiveAcc ? '' : ' disabled'}>افزودن</button>
    </form>
    ${list.length ? `<div class="rec-list">${list.map(r => {
      const due = r.nextDate <= today;
      return `<div class="rec-item">
        <div class="rec-head"><b>${esc(r.title)}</b>${due ? '<span class="st chip-warn">سررسید رسیده</span>' : '<span class="st chip-muted">' + (r.period === 'weekly' ? 'هفتگی' : 'ماهانه') + '</span>'}</div>
        <div class="rec-meta"><span>${r.kind === 'income' ? 'درآمد' : 'هزینه'} · ${money(r.amount)} · ${esc(Accounts.name(r.accountId))}</span><span>سررسید: ${Calc.isoToJ(r.nextDate)}</span></div>
        <div class="rec-actions">
          <button type="button" class="p" data-action="record-recurring" data-id="${esc(r.id)}">ثبت این دوره</button>
          <button type="button" data-action="edit-rec" data-id="${esc(r.id)}">ویرایش</button>
          <button type="button" class="d" data-action="del-recurring" data-id="${esc(r.id)}">حذف</button>
        </div>
      </div>`;
    }).join('')}</div>` : '<p class="info-note">تراکنش دوره‌ای ثبت نشده است.</p>'}
  </div>`;
}
function goalsCard() {
  const list = DB.get().goals || [];
  return `<div class="card"><b>اهداف پس‌انداز</b>
    <form class="f mt-8" data-submit="add-goal">
      <label>عنوان هدف<input name="title" maxlength="120" placeholder="مثلاً خرید لپ‌تاپ" required></label>
      <label>مبلغ هدف<input name="target" data-kind="money" inputmode="numeric" required></label>
      <label>موجودی اولیه پس‌انداز<input name="saved" data-kind="money" inputmode="numeric" value="0"></label>
      <label>حساب منبع (اگر موجودی اولیه بیشتر از ۰ باشد)<select name="accountId"><option value="">— بدون موجودی اولیه —</option>${accOpts(false)}</select></label>
      <button type="submit" class="p">افزودن هدف</button>
    </form>
    ${list.length ? `<div class="goal-list">${list.map(g => {
      const pct = Math.min(100, Math.round((g.saved / g.target) * 100));
      const rem = Math.max(0, g.target - g.saved);
      const done = g.saved >= g.target;
      return `<div class="goal-item">
        <div class="goal-head"><b>${esc(g.title)}</b>${g.archived ? '<span class="st chip-muted">آرشیو شده</span>' : (done ? '<span class="st chip-ok">تکمیل شده</span>' : `<span class="st chip-muted">${pct}٪</span>`)}</div>
        <progress class="budget-progress" value="${pct}" max="100" aria-label="پیشرفت هدف ${esc(g.title)}"></progress>
        <div class="goal-meta"><span>${money(g.saved)} از ${money(g.target)}</span><span>مانده: ${money(rem)}</span></div>
        <div class="goal-actions">
          <button type="button" class="p" data-action="topup-goal" data-id="${esc(g.id)}"${g.archived ? ' disabled' : ''}>افزودن پس‌انداز</button>
          <button type="button" data-action="withdraw-goal" data-id="${esc(g.id)}"${!g.archived && g.saved > 0 ? '' : ' disabled'}>برداشت از پس‌انداز</button>
          <button type="button" data-action="edit-goal" data-id="${esc(g.id)}">ویرایش</button>
          ${g.archived ? `<button type="button" data-action="unarchive-goal" data-id="${esc(g.id)}">بازیابی</button>` : `<button type="button" data-action="archive-goal" data-id="${esc(g.id)}">آرشیو</button>`}
          <button type="button" class="d" data-action="del-goal" data-id="${esc(g.id)}">حذف</button>
        </div>
      </div>`;
    }).join('')}</div>` : '<p class="info-note">هنوز هدف پس‌اندازی ثبت نشده است.</p>'}
  </div>`;
}
function debtReminderText(d) {
  const unit = (DB.get().settings && DB.get().settings.unit) || 'تومان';
  const rem = Debts.rem(d);
  const label = d.kind === 'recv' ? 'مطالبه' : 'بدهی';
  const due = d.due ? ` (سررسید: ${Calc.isoToJ(d.due)})` : '';
  return `یادآوری ${label} — طرف حساب: ${d.party} | مبلغ باقی‌مانده: ${Calc.fmt(rem)} ${unit}${due}`;
}

function backupReminderBanner() {
  const st = DB.get();
  if (!st.accounts.length && !st.transactions.length) return '';
  const last = st.settings && st.settings.lastBackupAt;
  const ageDays = last ? Math.floor((Date.now() - Date.parse(last)) / 86400000) : Infinity;
  if (ageDays < 14) return '';
  const msg = Number.isFinite(ageDays) ? `${ageDays} روز از آخرین پشتیبان‌گیری گذشته است.` : 'هنوز فایل پشتیبانی تهیه نکرده‌اید.';
  return `<div class="card noprint"><p class="info-note">${msg} برای امنیت داده‌ها یک نسخه پشتیبان جدید ذخیره کنید.</p><button type="button" data-action="go" data-id="settings">رفتن به پشتیبان‌گیری</button></div>`;
}

function dashboard() {
  if (!DB.get().accounts.length) {
    return `<div class="card empty-welcome">
      <h2>خوش آمدید به مدیریت سرمایه</h2>
      <p>همه اطلاعات شما کاملاً آفلاین و روی همین مرورگر ذخیره می‌شود. برای شروع این مراحل را دنبال کنید:</p>
      <div class="onboard-steps">
        <div class="onboard-step"><b>۱. ساخت اولین حساب</b><small>بانک، صندوق نقدی یا کیف‌پول خود را تعریف کنید.</small></div>
        <div class="onboard-step"><b>۲. ثبت سرمایه یا تراکنش</b><small>درآمد، هزینه یا موجودی اولیه را ثبت کنید.</small></div>
        <div class="onboard-step"><b>۳. پشتیبان‌گیری منظم</b><small>از بخش تنظیمات هر زمان خروجی پشتیبان JSON یا رمزگذاری‌شده بگیرید.</small></div>
      </div>
      <div class="modal-actions"><button type="button" class="p" data-action="go" data-id="accounts">ساخت اولین حساب</button></div>
    </div>`;
  }
  const s = Dash.stats(), range = Dash.getRange(), m = Dash.monthly(range), c = Dash.compare();
  const unit = esc(DB.get().settings.unit || 'تومان');
  const row = r => `<div class="dash-due-row"><span><b>${esc(r.c.title)}</b><small>قسط ${r.i.n} · ${Calc.isoToJ(r.i.due)}</small></span><b>${money(Inst.rem(r.i))}</b></div>`;
  const kpi = (ic, tone, l, v, sub = '') => `<div class="kpi dash-kpi"><span class="chip ${tone}">${UI.icon(ic, 20)}</span><small>${l}</small><b>${v}</b>${sub ? `<span class="dash-kpi-sub">${sub}</span>` : ''}</div>`;
  const commitments = Dash.commitments(30), commitmentTotal = Calc.safeSum(commitments, x => x.amount, 'جمع تعهدات داشبورد');
  const projectedCash = Calc.safeSubtract(s.capital, commitmentTotal, 'برآورد نقد پس از تعهدات');
  const savingsRate = s.mi > 0 ? Math.round((s.mnet / s.mi) * 100) : null;
  const accounts = DB.get().accounts.filter(a => !a.archived).map(a => ({ name: a.name, balance: Accounts.balance(a) })).sort((a,b) => b.balance-a.balance).slice(0,4);
  const insights = Dash.insights();
  const trend = c.prev.n === 0 ? 'مبنای مقایسه ماه قبل صفر است' : `${Math.abs(Math.round((c.cur.n-c.prev.n)*100/Math.abs(c.prev.n)))}٪ ${c.cur.n >= c.prev.n ? 'بالاتر' : 'پایین‌تر'} از ماه قبل`;
  return backupReminderBanner() + `
  <section class="dash-welcome"><div><span class="dash-eyebrow">نمای کلی وضعیت مالی</span><h2>خلاصه سرمایه شما</h2><p>تصویر روشن‌تری از جریان پول، دارایی‌ها و تعهدات پیش رو داشته باشید.</p></div><button type="button" class="dash-refresh" data-action="dash-refresh" aria-label="به‌روزرسانی داشبورد">${UI.icon('trend',18)} به‌روزرسانی</button></section>
  <section class="dash-hero-grid">
    <div class="hero dash-main-balance"><div class="dash-balance-head"><small>موجودی نقد تمام حساب‌ها</small><span class="dash-live-dot">محاسبه‌شده از دفتر مالی</span></div><div class="big">${money(s.capital)}</div><div class="dash-networth"><span>ارزش خالص کل</span><b>${money(s.nw.netWorth)}</b></div><div class="dash-mini-grid"><div><small>درآمد این ماه</small><b>${money(s.mi)}</b></div><div><small>هزینه این ماه</small><b>${money(s.me)}</b></div><div><small>خالص عملیاتی</small><b class="${s.mnet >= 0 ? 'pos' : 'neg'}">${money(s.mnet)}</b></div></div></div>
    <div class="dash-side-kpis">${kpi('wallet','ok','دارایی نقدی',money(s.nw.cash))}${kpi('account_balance','g','دارایی غیرنقدی',money(s.nw.assets))}${kpi('users','ok','مطالبات باز',money(s.nw.recv))}${kpi('card','bad','بدهی و اقساط پرداختنی',money(s.nw.liab))}</div>
  </section>
  <section class="dash-kpi-grid">${kpi('arrowDown','ok','درآمد کل ثبت‌شده',money(s.inc))}${kpi('arrowUp','bad','هزینه کل ثبت‌شده',money(s.exp))}${kpi('trend',s.net >= 0 ? 'ok' : 'bad','خالص عملیاتی کل',money(s.net))}${kpi('bell',s.overdue.length ? 'bad' : 'ok','اقساط معوق',String(s.overdue.length),s.overdue.length ? 'نیازمند پیگیری' : 'بدون مورد معوق')}${kpi('trend',savingsRate !== null && savingsRate >= 0 ? 'ok' : 'bad','نرخ پس‌انداز ماه',savingsRate === null ? '—' : savingsRate + '٪','خالص ماه ÷ درآمد ماه')}</section>
  ${s.overdue.length ? `<div class="card al-bad dash-alert"><b>اقساط عقب‌افتاده</b>${s.overdue.slice(0,4).map(row).join('')}<button type="button" data-action="go" data-id="installments">مشاهده همه اقساط</button></div>` : ''}
  ${debtAlert()}
  <section class="card dash-chart-card"><div class="dash-section-head"><div><b>روند درآمد و هزینه</b><small>مقایسه جریان عملیاتی در بازه انتخابی</small></div><div class="dash-range" role="group" aria-label="بازه نمودار">${[3,6,12].map(n => `<button type="button" data-action="dash-range" data-range="${n}" class="${range === n ? 'active' : ''}" aria-pressed="${range === n}">${n} ماه</button>`).join('')}</div></div><div class="dash-main-chart">${monthlyBarSvg(m)}</div><div class="dash-legend"><span><i class="legend-swatch legend-ok"></i> درآمد</span><span><i class="legend-swatch legend-bad"></i> هزینه</span></div></section>
  <section class="charts-grid dash-analytics-grid"><div class="card"><div class="dash-section-head"><b>ترکیب هزینه‌ها</b><small>در ${range} ماه اخیر</small></div>${Charts.donut(Dash.categorySpend(range))}</div><div class="card"><div class="dash-section-head"><b>روند موجودی نقد</b><small>پایان هر ماه</small></div>${Charts.line(Charts.capitalSeries(range))}</div></section>
  <section class="card tw dash-compare"><div class="dash-section-head"><div><b>مقایسه عملکرد ماهانه</b><small>${trend}</small></div><button type="button" data-action="go" data-id="reports">گزارش کامل</button></div><table><thead><tr><th></th><th>ماه جاری</th><th>ماه قبل</th><th>تغییر</th></tr></thead><tbody>${(() => { const pct = (a,b) => b ? `${Math.round((a-b)*100/Math.abs(b))}٪` : '—'; return [['درآمد',c.cur.i,c.prev.i],['هزینه',c.cur.e,c.prev.e],['خالص عملیاتی',c.cur.n,c.prev.n]].map(([l,a,b]) => `<tr><td>${l}</td><td>${money(a)}</td><td>${money(b)}</td><td>${pct(a,b)}</td></tr>`).join(''); })()}</tbody></table></section>
  <section class="dash-lower-grid"><div class="card dash-insights"><div class="dash-section-head"><div><b>بینش‌ها و هشدارهای مالی</b><small>تحلیل قواعدمحور بر اساس داده‌های ثبت‌شده</small></div><span class="dash-ai-mark">تحلیل هوشمند</span></div>${insights.map(x => `<div class="dash-insight ${x.tone}"><span class="dash-insight-icon">${UI.icon(x.tone === 'bad' || x.tone === 'warn' ? 'alert-triangle' : x.tone === 'ok' ? 'check-circle' : 'lightbulb',18)}</span><div><b>${esc(x.title)}</b><p>${esc(x.body)}</p></div></div>`).join('')}</div>
  <div class="card dash-commitments"><div class="dash-section-head"><div><b>تعهدات ۳۰ روز آینده</b><small>اقساط، بدهی‌ها و هزینه‌های دوره‌ای</small></div><div class="dash-commitment-total"><b>${money(commitmentTotal)}</b><small>برآورد نقد پس از پرداخت‌ها: <strong class="${projectedCash >= 0 ? 'pos' : 'neg'}">${money(projectedCash)}</strong></small></div></div>${commitments.length ? commitments.slice(0,6).map(x => `<div class="dash-commitment-row"><span><b>${esc(x.title)}</b><small>${esc(x.kind)} · ${Calc.isoToJ(x.date)}</small></span><b>${money(x.amount)}</b></div>`).join('') : '<p class="muted-note">در ۳۰ روز آینده تعهد پرداخت ثبت‌شده‌ای وجود ندارد.</p>'}<button type="button" data-action="go" data-id="calendar">مشاهده تقویم مالی</button></div></section>
  <section class="dash-lower-grid"><div class="card"><div class="dash-section-head"><b>موجودی حساب‌ها</b><button type="button" data-action="go" data-id="accounts">مدیریت حساب‌ها</button></div>${accounts.map(a => `<div class="dash-account-row"><span>${esc(a.name)}</span><b>${money(a.balance)}</b></div>`).join('')}</div><div class="card"><div class="dash-section-head"><b>بودجه‌های ماهانه</b><button type="button" data-action="go" data-id="settings">تنظیم بودجه</button></div>${budgetsDashboardCard() || '<p class="muted-note">برای کنترل مخارج، بودجه دسته‌های هزینه را در تنظیمات تعریف کنید.</p>'}</div></section>
  <div class="card dash-recent"><div class="dash-section-head"><div><b>آخرین تراکنش‌ها</b><small>آخرین فعالیت‌های ثبت‌شده در دفتر مالی</small></div><button type="button" data-action="go" data-id="transactions">مشاهده همه</button></div>${txTable(Tx.sorted().slice(0,8), false)}</div>
  <section class="dash-shortcuts"><button type="button" data-action="quick-menu">${UI.icon('plus',18)} ثبت تراکنش جدید</button><button type="button" data-action="go" data-id="reports">${UI.icon('chart',18)} گزارش‌های مالی</button><button type="button" data-action="go" data-id="capital">${UI.icon('account_balance',18)} دارایی و سرمایه</button></section>`;
}

function txTable(list, del = true, groupByDay = true) {
  if (!list.length) return '<p>تراکنشی ثبت نشده است.</p>';
  const todayIso = Calc.todayIso();
  const yestIso = Calc.addDays(todayIso, -1);
  let lastDate = '';
  return `<div class="tx-list">${list.map(t => {
    const dayHead = groupByDay && t.date && t.date !== lastDate
      ? (() => { lastDate = t.date; const j = Calc.isoToJ(t.date); const lbl = t.date === todayIso ? `امروز — ${j}` : t.date === yestIso ? `دیروز — ${j}` : j; return `<div class="tx-day-head">${lbl}</div>`; })()
      : '';
    const amtCls = Calc.IN_TYPES.includes(t.type) ? 'pos' : t.type === 'transfer' ? '' : 'neg';
    const accText = esc(Accounts.name(t.accountId)) + (t.toAccountId ? ' ← ' + esc(Accounts.name(t.toAccountId)) : '');
    const canDup = !t.voidedAt && !t.instOf && !t.debtOf && !t.goalOf && !t.deletedGoalId && ['income','expense','deposit','withdraw','transfer'].includes(t.type);
    const actions = del ? `<div class="tx-actions">${canDup ? `<button type="button" data-action="dup-tx" data-id="${esc(t.id)}">تکرار</button>` : ''}${t.goalOf && !t.voidedAt ? `<button type="button" class="d" data-action="void-goal-tx" data-id="${esc(t.id)}">ابطال</button>` : ''}${Tx.editable(t) ? `<button type="button" data-action="edit-tx" data-id="${esc(t.id)}">ویرایش</button>` : ''}${Tx.canVoid(t) ? `<button type="button" class="d" data-action="void-tx" data-id="${esc(t.id)}">ابطال</button>` : t.voidedAt ? '<span class="tag">ابطال‌شده</span>' : ''}</div>` : '';
    return `${dayHead}<details class="tx-item${t.voidedAt ? ' tx-voided' : ''}">
      <summary class="tx-sum">
        <span class="tx-date">${Calc.isoToJ(t.date)}</span>
        <span class="tx-title">${esc(t.title)}<small>${esc(t.category || Tx.LABEL[t.type] || '')}</small></span>
        <span class="tx-amt ${amtCls}"><bdi dir="ltr">${amtCls === 'pos' ? '+' : amtCls === 'neg' ? '−' : ''}</bdi> ${money(t.amount)}</span>
      </summary>
      <div class="tx-body">
        <div class="tx-row"><span>نوع</span><b>${esc(Tx.LABEL[t.type] || t.type)}</b></div>
        <div class="tx-row"><span>عنوان</span><b>${esc(t.title)}</b></div>
        <div class="tx-row"><span>حساب</span><b>${accText}</b></div>
        <div class="tx-row"><span>دسته</span><b>${esc(t.category || '—')}</b></div>
        ${t.ref ? `<div class="tx-row"><span>شماره پیگیری</span><b data-latin>${esc(t.ref)}</b></div>` : ''}
        ${Array.isArray(t.tags) && t.tags.length ? `<div class="tx-row"><span>برچسب‌ها</span><b>${t.tags.map(tg => `<span class="tag">${esc(tg)}</span>`).join(' ')}</b></div>` : ''}
        ${t.voidedAt ? `<div class="tx-row"><span>وضعیت</span><b>ابطال‌شده${t.voidReason ? ' (' + esc(t.voidReason) + ')' : ''}</b></div>` : ''}
        ${actions}
      </div>
    </details>`;
  }).join('')}</div>`;
}

function transactions() {
  const e = EDIT ? DB.get().transactions.find(t => t.id === EDIT) : null;
  const v = e || { type: 'expense', date: Calc.todayIso(), title: '', amount: '', category: '', ref: '' };
  const accSel = id => accOpts(true).replace(`value="${id}"`, `value="${id}" selected`);
  const nq = Calc.normText(q);
  const minN = TXF.minAmt ? Calc.parseMoney(TXF.minAmt) : NaN;
  const maxN = TXF.maxAmt ? Calc.parseMoney(TXF.maxAmt) : NaN;
  const fromIso = TXF.from ? Calc.jToIso(TXF.from) : '';
  const toIso = TXF.to ? Calc.jToIso(TXF.to) : '';
  const all = Tx.sorted(SHOW_VOIDED).filter(t => {
    if (nq && !Calc.normText(t.title + ' ' + (t.category || '') + ' ' + (t.ref || '') + ' ' + Accounts.name(t.accountId)).includes(nq)) return false;
    if (TXF.type && t.type !== TXF.type) return false;
    if (TXF.accountId && t.accountId !== TXF.accountId && t.toAccountId !== TXF.accountId) return false;
    if (Number.isSafeInteger(minN) && t.amount < minN) return false;
    if (Number.isSafeInteger(maxN) && t.amount > maxN) return false;
    if (fromIso && Calc.isValidIso(fromIso) && t.date < fromIso) return false;
    if (toIso && Calc.isValidIso(toIso) && t.date > toIso) return false;
    return true;
  });
  if (TXF.sort === 'oldest') all.reverse();
  else if (TXF.sort === 'amount_desc') all.sort((a, b) => b.amount - a.amount || String(b.date).localeCompare(String(a.date)));
  else if (TXF.sort === 'amount_asc') all.sort((a, b) => a.amount - b.amount || String(b.date).localeCompare(String(a.date)));
  const totalPages = Math.max(1, Math.ceil(all.length / TXPAGE_SIZE));
  if (TXPAGE >= totalPages) TXPAGE = totalPages - 1;
  if (TXPAGE < 0) TXPAGE = 0;
  const list = all.slice(TXPAGE * TXPAGE_SIZE, (TXPAGE + 1) * TXPAGE_SIZE);
  const cats = [...Cats.get('income'), ...Cats.get('expense')].map(c => `<option value="${esc(c)}">`).join('');
  const SORT_LABELS = { newest: 'جدیدترین', oldest: 'قدیمی‌ترین', amount_desc: 'بیشترین مبلغ', amount_asc: 'کمترین مبلغ' };
  const sortActive = TXF.sort && TXF.sort !== 'newest';
  const activeCount = [TXF.type, TXF.accountId, sortActive ? TXF.sort : '', TXF.minAmt, TXF.maxAmt, TXF.from, TXF.to].filter(Boolean).length;
  const activeChips = activeCount ? `<div class="txf-chips">
    ${TXF.type ? `<span class="txf-chip">${esc(Tx.LABEL[TXF.type] || TXF.type)}</span>` : ''}
    ${TXF.accountId ? `<span class="txf-chip">${esc(Accounts.name(TXF.accountId))}</span>` : ''}
    ${sortActive ? `<span class="txf-chip">${esc(SORT_LABELS[TXF.sort] || TXF.sort)}</span>` : ''}
    ${TXF.minAmt ? `<span class="txf-chip">از ${esc(TXF.minAmt)}</span>` : ''}
    ${TXF.maxAmt ? `<span class="txf-chip">تا ${esc(TXF.maxAmt)}</span>` : ''}
    ${TXF.from ? `<span class="txf-chip">از ${esc(TXF.from)}</span>` : ''}
    ${TXF.to ? `<span class="txf-chip">تا ${esc(TXF.to)}</span>` : ''}
    <button type="button" class="txf-reset-link" data-action="clear-tx-filter">پاک‌کردن</button>
  </div>` : '';
  const txAccOpts = Accounts.all(true).map(a => `<option value="${esc(a.id)}" ${TXF.accountId === a.id ? 'selected' : ''}>${esc(a.name)}${a.archived ? ' (بایگانی)' : ''}</option>`).join('');
  const filterBar = `<details class="txf"${activeCount ? ' open' : ''}>
    <summary class="txf-toggle">${UI.icon('settings', 16)}<span>فیلتر</span>${activeCount ? `<span class="txf-badge">${activeCount}</span>` : ''}</summary>
    <form class="txf-panel" data-submit="apply-tx-filter">
      <div class="txf-pair">
        <label>نوع تراکنش<select name="type"><option value="">همه انواع</option>${Object.entries(Tx.LABEL).map(([k, l]) => `<option value="${k}" ${TXF.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>حساب<select name="accountId"><option value="">همه حساب‌ها</option>${txAccOpts}</select></label>
      </div>
      <div class="txf-field"><label>مرتب‌سازی<select name="sort">${Object.entries(SORT_LABELS).map(([k, l]) => `<option value="${k}" ${(TXF.sort || 'newest') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      <div class="txf-pair">
        <label>از مبلغ<input name="minAmt" value="${esc(TXF.minAmt)}" inputmode="numeric" placeholder="حداقل"></label>
        <label>تا مبلغ<input name="maxAmt" value="${esc(TXF.maxAmt)}" inputmode="numeric" placeholder="حداکثر"></label>
      </div>
      <div class="txf-pair">
        <label>از تاریخ<input name="from" data-kind="date" data-optional="1" value="${esc(TXF.from)}" placeholder="1405/01/01"></label>
        <label>تا تاریخ<input name="to" data-kind="date" data-optional="1" value="${esc(TXF.to)}" placeholder="1405/12/29"></label>
      </div>
      <div class="txf-actions">
        <button type="submit" class="p">اعمال فیلتر</button>
        <button type="button" class="txf-ghost" data-action="clear-tx-filter">پاک‌کردن</button>
      </div>
    </form>
  </details>${activeChips}`;
  const pager = all.length > TXPAGE_SIZE ? `<div class="flex-center mt-10">
    <button type="button" data-action="tx-prev" ${TXPAGE === 0 ? 'disabled' : ''}>قبلی</button>
    <small>صفحه ${TXPAGE + 1} از ${totalPages} (${all.length} مورد)</small>
    <button type="button" data-action="tx-next" data-max="${totalPages - 1}" ${TXPAGE >= totalPages - 1 ? 'disabled' : ''}>بعدی</button>
  </div>` : '';
  const editForm = e ? `<div class="card"><b>ویرایش تراکنش</b><form class="f" data-submit="add-tx" data-preserve="txForm">
  <div class="edit-banner form-span-all">در حال ویرایش تراکنش — پس از ذخیره یا انصراف، حالت ویرایش بسته می‌شود.</div>
  <label>نوع<select name="type" id="txType" data-change="tx-type-change">${Object.entries(Tx.LABEL).filter(([k]) => Tx.BASIC.includes(k)).map(([k, l]) => `<option value="${k}" ${v.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
  <label>عنوان<input name="title" value="${esc(v.title)}" maxlength="160" required></label>
  <label>مبلغ<input name="amount" id="txAmountInp" value="${v.amount}" inputmode="numeric" required><div class="amt-chips"><button type="button" class="amt-chip" data-action="add-amt-chip" data-amt="100000">+۱۰۰٬۰۰۰</button><button type="button" class="amt-chip" data-action="add-amt-chip" data-amt="500000">+۵۰۰٬۰۰۰</button><button type="button" class="amt-chip" data-action="add-amt-chip" data-amt="1000000">+۱٬۰۰۰٬۰۰۰</button></div></label>
  <label>تاریخ شمسی<input name="date" value="${Calc.isoToJ(v.date)}"></label>
  <label>حساب<select name="accountId">${accSel(v.accountId)}</select></label>
  <label id="toAccWrap" class="${v.type === 'transfer' ? '' : 'hidden'}">حساب مقصد (فقط انتقال)<select name="toAccountId"><option value="">—</option>${v.toAccountId ? accSel(v.toAccountId) : accOpts(false)}</select></label>
  <label>دسته<input name="category" list="catlist" value="${esc(v.category)}" maxlength="80"></label><datalist id="catlist">${cats}</datalist>
  <label>شماره پیگیری<input name="ref" value="${esc(v.ref)}" maxlength="80" data-latin></label>
  <label>برچسب‌ها (با ویرگول جدا کنید)<input name="tags" value="${esc(Array.isArray(v.tags) ? v.tags.join('، ') : '')}" maxlength="350" placeholder="مثلاً: ضروری، پروژه"></label>
  <button type="submit" class="p">ذخیره ویرایش</button><button type="button" data-action="cancel-edit-tx">انصراف</button></form></div>` : '';
  return `${editForm}<div class="card"><div class="flex-row"><b>دفتر تراکنش‌ها</b></div><div class="mt-6 flex-row"><button type="button" class="p" data-action="quick-menu">+ تراکنش جدید</button><label class="toggle-row"><input type="checkbox" ${SHOW_VOIDED ? 'checked' : ''} data-change="toggle-voided"> نمایش ابطال‌شده‌ها</label></div>${filterBar}${txTable(list, true, !(TXF.sort && TXF.sort.startsWith('amount')))}${pager}</div>`;
}

function accounts() {
  const nq = Calc.normText(q);
  const all = Accounts.all(SHOW_ARCHIVED_ACC).filter(x => !nq || Calc.normText(x.name).includes(nq));
  return `<div class="card"><b>افزودن حساب جدید</b><form class="f" data-submit="add-acc" data-preserve="accForm">
    <label>نام حساب<input name="name" maxlength="80" required></label>
    <label>نوع<select name="type">${Object.entries(Accounts.TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
    <label>موجودی اولیه<input name="opening" value="0" inputmode="numeric"></label>
    <label class="toggle-row"><input type="checkbox" name="neg"> موجودی اولیه منفی است (فقط اعتباری)</label>
    <button type="submit" class="p">افزودن</button>
  </form><p class="info-note">حساب‌های نوع «اعتباری» می‌توانند موجودی منفی داشته باشند (خط اعتباری). سایر حساب‌ها از قانون اضافه‌برداشت پیروی می‌کنند.</p></div>
  <div class="card tw">
    <label class="toggle-row"><input type="checkbox" ${SHOW_ARCHIVED_ACC ? 'checked' : ''} data-change="toggle-archived-acc"> نمایش حساب‌های بایگانی‌شده</label>
    ${all.length ? `<table><thead><tr><th scope="col">نام</th><th scope="col">نوع</th><th scope="col">موجودی فعلی</th><th scope="col">وضعیت</th><th scope="col"></th></tr></thead><tbody>
    ${all.map(x => `<tr><td>${esc(x.name)}</td><td>${esc(Accounts.TYPES[x.type] || x.type)}</td><td>${money(Accounts.balance(x))}</td><td>${x.archived ? '<span class="st chip-muted">بایگانی</span>' : '<span class="st chip-ok">فعال</span>'}</td><td><button type="button" data-action="rename-acc" data-id="${esc(x.id)}">تغییر نام</button> <button type="button" data-action="archive-acc" data-id="${esc(x.id)}" data-flag="${x.archived ? '0' : '1'}">${x.archived ? 'بازگردانی' : 'بایگانی'}</button> <button type="button" class="d" data-action="del-acc" data-id="${esc(x.id)}">حذف</button></td></tr>`).join('')}
  </tbody></table>` : '<div class="empty-cta"><p>هنوز حسابی ثبت نشده است. برای شروع از فرم «+ حساب جدید» اولین حساب بانکی یا نقدی خود را بسازید.</p></div>'}</div>`;
}

function settings() {
  const s = DB.get().settings;
  const st = DB.storageStats ? DB.storageStats() : { pct: 0, nearLimit: false, bytes: 0 };
  const pinSet = !!getPinRecord();
  const alertVal = s.alertDays == null ? 7 : s.alertDays;
  const dropVal = s.dropPct == null ? 30 : s.dropPct;
  const qList = DB.get().quarantine || [];
  return `<div class="card"><b>تنظیمات عمومی</b><form class="f" data-submit="save-set" data-preserve="settingsForm">
    <label>واحد پول<select name="unit"><option ${s.unit === 'تومان' ? 'selected' : ''}>تومان</option><option ${s.unit === 'ریال' ? 'selected' : ''}>ریال</option></select></label>
    <label>روزهای هشدار سررسید (۰ تا ۳۶۵۰)<input name="alertDays" value="${alertVal}" inputmode="numeric"></label>
    <label>هشدار افت سرمایه نقد (۰ تا ۱۰۰ درصد)<input name="dropPct" value="${dropVal}" inputmode="numeric"></label>
    <label>اجازه اضافه‌برداشت (موجودی منفی)<select name="allowOverdraft"><option value="false" ${!s.allowOverdraft ? 'selected' : ''}>خیر</option><option value="true" ${s.allowOverdraft ? 'selected' : ''}>بله</option></select></label>
    <button type="submit" class="p">ذخیره</button>
    <button type="button" data-action="toggle-hc" aria-pressed="${getTheme() === 'hc'}">${getTheme() === 'hc' ? 'خروج از کنتراست بالا' : 'حالت کنتراست بالا (High Contrast)'}</button>
  </form></div>
  <div class="card"><b>ظرفیت ذخیره‌سازی</b>
    <p class="info-note">مصرف تخمینی localStorage: ${Math.round(st.bytes / 1024)} کیلوبایت (${st.pct}٪ از سقف تقریبی ۵ مگابایت).${st.nearLimit ? ' <b>هشدار: ظرفیت نزدیک به تکمیل است! پشتیبان بگیرید.</b>' : ''}</p>
    <progress class="storage-progress ${st.nearLimit ? 'warn' : ''}" value="${st.pct}" max="100" aria-label="درصد مصرف حافظه مرورگر"></progress>
    ${s.lastBackupAt ? `<p class="info-note">آخرین پشتیبان: ${esc(s.lastBackupAt.slice(0, 10))}</p>` : '<p class="info-note">هنوز پشتیبان گرفته نشده است.</p>'}
  </div>
  ${catCard()}
  ${budgetSettingsCard()}
  ${!DB.supportsAtomicLocks() ? '<div class="card"><p class="info-note">مرورگر شما Web Locks ندارد. تا وقتی IndexedDB تراکنشی یا Vault رمزنگاری‌شده فعال نباشد، تضمین هم‌زمانی چندتب وجود ندارد؛ برای جلوگیری از بازنویسی، فقط یک تب را برای ثبت اطلاعات باز نگه دارید.</p></div>' : ''}
  <div class="card"><b>پشتیبان‌گیری و بازیابی</b>
    <p class="info-note">وضعیت واقعی ذخیره‌سازی: <b>${({ 'localStorage-primary': 'ذخیره‌سازی اصلی: localStorage', 'dual-write': 'ثبت تأییدشده در IndexedDB و نسخه محلی', 'IndexedDB-only': 'ثبت تأییدشده فقط در IndexedDB', 'degraded': 'وضعیت ذخیره‌سازی هنوز در این نشست تأیید نشده', 'error': 'خطای ذخیره‌سازی — ثبت جدید تأیید نمی‌شود' })[DB.storageMode()] || 'نامشخص'}</b></p>
    <p class="info-note">آخرین ذخیره پایدار: ${DB.storageHealth().lastPersistedAt ? esc(DB.storageHealth().lastPersistedAt.replace('T', ' ').slice(0, 19)) + ' (نسخه ' + DB.storageHealth().lastPersistedRev + ')' : 'هنوز ثبت تأییدشده‌ای در این نشست گزارش نشده است.'}</p>
    ${DB.storageHealth().lastError ? `<p class="neg" role="alert">خطای آخر ذخیره‌سازی: ${esc(DB.storageHealth().lastError)}</p>` : ''}
    <div class="backup-grid mt-8">
      <button type="button" class="bk-btn" data-action="export-json">پشتیبان JSON</button>
      <button type="button" class="bk-btn" data-action="export-json-enc">پشتیبان رمزگذاری‌شده</button>
      <button type="button" class="bk-btn" data-action="export-csv">خروجی CSV</button>
      <label class="bk-btn bk-file">بازیابی از فایل<input type="file" accept=".json,application/json" data-change="restore-file"></label>
      <label class="bk-btn bk-file">تست سلامت پشتیبان<input type="file" accept=".json,application/json" data-change="dryrun-restore-file"></label>
      ${DB.getAutoSnapshot && DB.getAutoSnapshot() ? '<button type="button" class="bk-btn" data-action="restore-autosnap">بازگردانی آخرین Snapshot</button>' : ''}
    </div>
    <p class="info-note">حداکثر حجم فایل ورودی: ۱۰ مگابایت. پیش از بازیابی، نسخه پشتیبان خودکار درون localStorage ذخیره می‌شود.</p>
  </div>
  <div class="card"><b>امنیت محلی (PIN)</b>
    <p class="info-note"><b>قفل پین (فقط UI):</b> ${pinSet ? 'فعال' : 'غیرفعال'} — فقط نمایش رابط کاربری را قفل می‌کند و داده را رمز نمی‌کند. <b>رمزنگاری داده‌ها (Vault):</b> ${Vault.active() ? 'فعال (AES-GCM)' : 'غیرفعال — برای محافظت واقعی از داده‌ها در برابر دسترسی محلی توصیه می‌شود آن را فعال کنید'}.</p>
    <div class="mt-8">
      <button type="button" data-action="vault-toggle">${Vault.active() ? 'خاموش کردن رمزنگاری داده‌ها' : 'رمزنگاری داده‌ها'}</button>
      <button type="button" data-action="set-pin">${pinSet ? 'تغییر پین' : 'فعال‌سازی پین'}</button>
      ${pinSet ? '<button type="button" class="d" data-action="remove-pin">حذف پین</button>' : ''}
    </div>
  </div>
  ${qList.length ? `<div class="card neg"><b>مدیریت رکوردهای قرنطینه (${qList.length})</b>
    <div class="mt-8">
      <button type="button" data-action="export-quarantine">خروجی JSON قرنطینه</button>
      <button type="button" class="d" data-action="clear-quarantine">پاک‌سازی لیست قرنطینه</button>
    </div></div>` : ''}
  <div class="card">
    <button type="button" class="d" data-action="wipe">پاک‌سازی کامل</button>
  </div>
  ${(() => {
    const logs = (DB.get().audit || []).slice(-30).reverse();
    let errLogs = [];
    try { errLogs = JSON.parse(localStorage.getItem(ERR_LOG_KEY) || '[]').slice(-20).reverse(); } catch (_) {}
    const errCard = errLogs.length ? `<div class="card"><details class="txf"><summary class="txf-toggle">گزارش خطاهای محلی (${errLogs.length})</summary>
    <div class="mt-8"><button type="button" class="d" data-action="clear-err-log">پاک‌سازی گزارش خطا</button></div>
    <div class="tw mt-8"><table><thead><tr><th scope="col">تاریخ</th><th scope="col">نوع</th><th scope="col">پیام</th></tr></thead><tbody>
    ${errLogs.map(x => `<tr><td data-latin>${esc(String(x.at || '').slice(0, 19).replace('T', ' '))}</td><td data-latin>${esc(x.kind)}</td><td>${esc(x.msg)}</td></tr>`).join('')}
    </tbody></table></div></details></div>` : '';
    return `<div class="card"><details class="txf"><summary class="txf-toggle">آخرین فعالیت‌ها (${logs.length} مورد اخیر از سقف ۵۰۰ رویداد)</summary>
    <div class="tw mt-8"><table><thead><tr><th scope="col">تاریخ</th><th scope="col">عملیات</th><th scope="col">جزئیات</th></tr></thead><tbody>
    ${logs.map(a => `<tr><td data-latin>${esc(String(a.at || '').slice(0, 19).replace('T', ' '))}</td><td data-latin>${esc(a.action)}</td><td>${esc(a.detail)}</td></tr>`).join('') || '<tr><td colspan="3">موردی نیست</td></tr>'}
    </tbody></table></div></details></div>` + errCard;
  })()}`;
}

/* ===== صفحه اقساط ===== */
function instPage() {
  const opts = accOpts(false);
  const j = Calc.isoToJ(Calc.todayIso());
  const nq = Calc.normText(q);
  const list = Inst.all().filter(c => !nq || Calc.normText(c.title + ' ' + c.party + ' ' + c.number).includes(nq));
  const form = `<div class="card"><form class="f" data-submit="add-contract" data-preserve="contractForm">
    <div class="section-title form-span-all">مشخصات قرارداد</div>
    <label>عنوان<input name="title" maxlength="160" required></label>
    <label>طرف قرارداد<input name="party" maxlength="120"></label>
    <label>شماره قرارداد<input name="number" maxlength="80" data-latin></label>
    <label>جهت<select name="direction"><option value="receive">دریافت قسط (طلب من)</option><option value="pay">پرداخت قسط (بدهی من)</option></select></label>
    <div class="section-title form-span-all">مبالغ</div>
    <label>مبلغ کل<input name="total" inputmode="numeric" required></label>
    <label>سود (اختیاری)<input name="profit" value="0" inputmode="numeric"></label>
    <label>پیش‌پرداخت<input name="prepay" value="0" inputmode="numeric"></label>
    <label>حساب ثبت پیش‌پرداخت<select name="prepayAccountId">${opts ? opts : '<option value="">ابتدا حساب بسازید</option>'}</select></label>
    <div class="section-title form-span-all">زمان‌بندی اقساط</div>
    <label>تعداد اقساط<input name="count" inputmode="numeric" required></label>
    <label>مبلغ هر قسط<input name="amount" inputmode="numeric" required></label>
    <label>تاریخ شروع<input name="startDate" value="${j}"></label>
    <label>اولین سررسید<input name="firstDue" value="${j}"></label>
    <label>دوره<select name="period">${Object.entries(Inst.PERIOD).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
    <label>روز (دوره سفارشی)<input name="days" value="15" inputmode="numeric"></label>
    <label>توضیحات<input name="notes" maxlength="300"></label>
    <button type="submit" class="p">ایجاد قرارداد</button>
  </form><p class="info-note">در صورت ثبت پیش‌پرداخت مثبت، انتخاب حساب الزامی است تا تراکنش نقدی متناظر در دفتر کل ثبت شود.</p></div>`;
  const cards = list.map(c => {
    const x = Inst.sumC(c), open = openC === c.id;
    const st = Inst.contractStatus(c);
    const hasActivePrepay = c.prepayRegistered !== false && DB.get().transactions.some(t => t.prepayOf === c.id && !t.voidedAt);
    return `<div class="card"><b>${esc(c.title)}</b> <small>${esc(c.party)} | ${c.direction === 'receive' ? 'دریافتی' : 'پرداختی'} | ${Inst.CONTRACT_STATUS_LABEL[st] || st}</small>
      ${c.profit ? `<div>سود قرارداد: ${money(c.profit)} | تحقق‌یافته: ${money(Inst.realized(c))}</div>` : ''}
      <div>پرداخت‌شده: ${money(x.paid)} (${x.paidCount} قسط) | مانده: <b class="${x.remaining ? 'neg' : 'pos'}">${money(x.remaining)}</b> (${x.remCount} قسط)</div>
      <div class="mt-6">
        <button type="button" data-action="toggle-contract" data-id="${esc(c.id)}">${open ? 'بستن' : 'جزئیات'}</button>
        <button type="button" data-action="edit-contract" data-id="${esc(c.id)}">ویرایش</button>
        ${c.prepayReceived === 0 || c.installments.some(i => i.discount) ? `<button type="button" data-action="reset-disc" data-id="${esc(c.id)}">حذف تخفیف‌ها</button>` : ''}
        <button type="button" class="d" data-action="del-contract" data-id="${esc(c.id)}">حذف</button>
        ${hasActivePrepay ? `<button type="button" class="d" data-action="void-prepay" data-id="${esc(c.id)}">ابطال پیش‌پرداخت</button>` : (c.prepay > 0 && c.prepayRegistered === false ? `<button type="button" class="g" data-action="register-prepay" data-id="${esc(c.id)}">ثبت مجدد پیش‌پرداخت</button>` : '')}
      </div>
      ${open ? contractDetail(c, opts, j) : ''}
    </div>`;
  }).join('');
  return form + (cards || '<div class="empty-cta"><p>هنوز قراردادی ثبت نشده است.</p><button type="button" class="p" data-action="scroll-form">ایجاد اولین قرارداد</button></div>');
}

function contractDetail(c, opts, j) {
  return `<div class="mt-10"><form class="f" data-submit="noop">
    <label>حساب پرداخت/دریافت<select id="payAcc">${opts}</select></label>
    <label>تاریخ شمسی<input id="payDate" value="${j}"></label>
    <button type="button" class="p" data-action="pay-multi" data-id="${esc(c.id)}">پرداخت چند قسط هم‌زمان</button>
    <button type="button" data-action="settle-c" data-id="${esc(c.id)}">تسویه زودتر با تخفیف</button>
  </form>
  <div class="tw"><table><thead><tr><th scope="col">#</th><th scope="col">مبلغ</th><th scope="col">سررسید</th><th scope="col">جریمه</th><th scope="col">پرداخت‌شده</th><th scope="col">مانده</th><th scope="col">وضعیت</th><th scope="col"></th></tr></thead><tbody>
  ${c.installments.map(i => `<tr><td>${i.n}</td><td>${money(i.amount)}</td><td>${Calc.isoToJ(i.due)}</td><td>${money(i.penalty || 0)}</td><td>${money(Inst.paid(i))}</td><td>${money(Inst.rem(i))}</td><td>${UI.statusChip(Inst.status(i))}</td>
    <td><button type="button" data-action="pay-inst" data-id="${esc(c.id)}" data-n="${i.n}">پرداخت</button> <button type="button" data-action="pen-inst" data-id="${esc(c.id)}" data-n="${i.n}">جریمه</button> ${i.penalty ? `<button type="button" data-action="clear-pen" data-id="${esc(c.id)}" data-n="${i.n}">حذف جریمه</button>` : ''} <button type="button" data-action="due-inst" data-id="${esc(c.id)}" data-n="${i.n}">تغییر سررسید</button> <button type="button" class="d" data-action="canc-inst" data-id="${esc(c.id)}" data-n="${i.n}">لغو</button></td></tr>
    ${(i.payments || []).filter(p => !p.voidedAt).map(p => `<tr><td colspan="7" class="fs-12 text-mut">پرداخت ${Calc.isoToJ(p.date)}: ${money(p.amount)}</td><td><button type="button" class="d" data-action="void-inst-pay" data-id="${esc(c.id)}" data-n="${i.n}" data-pid="${p.id}">ابطال</button></td></tr>`).join('')}`).join('')}
  </tbody></table></div></div>`;
}
const pctx = () => ({ acc: $('#payAcc') ? $('#payAcc').value : '', date: $('#payDate') ? Calc.jToIso($('#payDate').value) : Calc.todayIso() });

/* ===== مطالبات و بدهی‌ها ===== */
function debtAlert() {
  const raw = DB.get().settings.alertDays;
  const days = raw == null ? 7 : raw;
  const a = Debts.alerts(days);
  const row = d => `<div>${d.kind === 'recv' ? 'مطالبه' : 'بدهی'}: ${esc(d.party)} - ${Calc.isoToJ(d.due)} - ${money(Debts.rem(d))}</div>`;
  return (a.overdue.length ? `<div class="card neg"><b>مطالبات/بدهی‌های عقب‌افتاده</b>${a.overdue.map(row).join('')}</div>` : '') +
    (a.soon.length ? `<div class="card"><b>مطالبات/بدهی‌های نزدیک سررسید</b>${a.soon.map(row).join('')}</div>` : '');
}
function debtsPage() {
  const nq = Calc.normText(q);
  const tbl = k => `<div class="card tw"><b>${k === 'recv' ? 'مطالبات' : 'بدهی‌ها'}</b><table><thead><tr><th scope="col">طرف حساب</th><th scope="col">کل</th><th scope="col">${k === 'recv' ? 'دریافت‌شده' : 'پرداخت‌شده'}</th><th scope="col">مانده</th><th scope="col">سررسید</th><th scope="col">وضعیت</th><th scope="col"></th></tr></thead><tbody>${Debts.all(k).filter(d => !nq || Calc.normText(d.party).includes(nq)).map(d => `<tr><td>${esc(d.party)}</td><td>${money(d.total)}</td><td>${money(Debts.paid(d))}</td><td>${money(Debts.rem(d))}</td><td>${d.due ? Calc.isoToJ(d.due) : '—'}</td><td>${UI.statusChip(Debts.status(d))}</td><td><button type="button" data-action="edit-debt" data-id="${d.id}">ویرایش</button> <button type="button" data-action="pay-debt" data-id="${d.id}">${k === 'recv' ? 'ثبت وصول' : 'ثبت پرداخت'}</button> ${Debts.rem(d) > 0 ? `<button type="button" data-action="copy-debt" data-id="${d.id}">کپی یادآوری</button> ` : ''}<button type="button" class="d" data-action="del-debt" data-id="${d.id}">حذف</button></td></tr>${(d.payments || []).map(p => `<tr><td colspan="6">پرداخت ${Calc.isoToJ(p.date)} — ${money(p.amount)} ${p.voidedAt ? '<span class="tag">ابطال‌شده</span>' : ''}</td><td>${!p.voidedAt ? `<button type="button" class="d" data-action="void-debt-pay" data-id="${d.id}" data-pid="${p.id}">ابطال پرداخت</button>` : ''}</td></tr>`).join('')}`).join('')}</tbody></table></div>`;
  return `<div class="card"><form class="f" data-submit="add-debt" data-preserve="debtForm">
    <label>نوع<select name="kind"><option value="recv">مطالبه (باید دریافت کنم)</option><option value="pay">بدهی (باید بپردازم)</option></select></label>
    <label>نام طرف حساب<input name="party" maxlength="120" required></label>
    <label>مبلغ کل<input name="total" inputmode="numeric" required></label>
    <label>تاریخ سررسید (اختیاری)<input name="due" placeholder="1405/10/01"></label>
    <label>حرکت نقدی همزمان<select name="cashAccountId"><option value="">— نقد تغییر نکند —</option>${accOpts(false)}</select></label>
    <label>توضیحات<input name="notes" maxlength="300"></label>
    <button type="submit" class="p">ثبت</button>
  </form>
  <p class="info-note">اگر حساب «حرکت نقدی همزمان» را انتخاب کنید، برای بدهی (وام) مبلغ به حساب واریز و برای مطالبه از حساب برداشت می‌شود. در غیر این صورت، فقط بدهی/مطالبه ثبت می‌شود و موجودی نقد تغییر نمی‌کند.</p>
  <form class="f mt-10" data-submit="noop"><label>حساب وصول/پرداخت<select id="dAcc">${accOpts(false)}</select></label><label>تاریخ شمسی<input id="dDate" value="${jNow()}"></label></form></div>${tbl('recv')}${tbl('pay')}`;
}

/* ===== گزارش‌ها ===== */
function repFilter() {
  const cv = s => { if (!s.trim()) return ''; const i = Calc.jToIso(s); if (!i) throw new Error('تاریخ فیلتر نامعتبر است'); return i; };
  return { from: cv(RF.from), to: cv(RF.to), type: RF.type, category: RF.category.trim(), accountId: RF.accountId, party: RF.party.trim(), status: RF.status.trim() };
}
function reportsPage() {
  const sel = (n, o, blank) => `<select name="${esc(n)}">${blank ? '<option value="">' + esc(blank) + '</option>' : ''}${Object.entries(o).map(([k, v]) => `<option value="${esc(k)}" ${RF[n] === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`;
  const accs = Object.fromEntries(Accounts.all(true).map(a => [a.id, a.name + (a.archived ? ' (بایگانی)' : '')]));
  let filterErr = '';
  try { lastRes = Rep.run(RF.id, repFilter()); }
  catch (e) { filterErr = e.message || 'خطا در فیلتر گزارش'; lastRes = { title: 'خطا در فیلتر', cols: ['پیام'], rows: [[filterErr]], foot: null }; }
  const r = lastRes, v = n => esc(RF[n]);
  return `<div class="card noprint"><form class="f" data-submit="apply-report">
    <label>گزارش${sel('id', Rep.LIST)}</label>
    <label>از تاریخ<input name="from" data-kind="date" data-optional="1" value="${v('from')}" placeholder="1405/01/01"></label>
    <label>تا تاریخ<input name="to" data-kind="date" data-optional="1" value="${v('to')}" placeholder="1405/12/29"></label>
    <label>نوع تراکنش${sel('type', Tx.LABEL, 'همه')}</label>
    <label>دسته‌بندی<input name="category" value="${v('category')}"></label>
    <label>حساب${sel('accountId', accs, 'همه')}</label>
    <label>شخص/شرکت<input name="party" value="${v('party')}"></label>
    <label>وضعیت پرداخت<select name="status"><option value="">همه</option><option value="پرداخت نشده" ${RF.status === 'پرداخت نشده' ? 'selected' : ''}>پرداخت نشده</option><option value="پرداخت جزئی" ${RF.status === 'پرداخت جزئی' ? 'selected' : ''}>پرداخت جزئی</option><option value="پرداخت شده" ${RF.status === 'پرداخت شده' ? 'selected' : ''}>پرداخت شده</option><option value="سررسید گذشته" ${RF.status === 'سررسید گذشته' ? 'selected' : ''}>سررسید گذشته</option><option value="لغو شده" ${RF.status === 'لغو شده' ? 'selected' : ''}>لغو شده</option></select></label>
    <button type="submit" class="p">اعمال</button>
  </form>
  <div class="preset-row" role="group" aria-label="بازه‌های تاریخ آماده">
    <button type="button" data-action="rep-preset" data-id="today">امروز</button>
    <button type="button" data-action="rep-preset" data-id="7d">۷ روز اخیر</button>
    <button type="button" data-action="rep-preset" data-id="month">این ماه</button>
    <button type="button" data-action="rep-preset" data-id="year">امسال</button>
    <button type="button" data-action="rep-preset" data-id="clear">پاک‌کردن بازه</button>
  </div>
  ${filterErr ? `<div class="al-bad mt-8" role="alert">${esc(filterErr)}</div>` : ''}
  <div class="mt-8">
    <button type="button" data-action="print">چاپ / ذخیره PDF</button>
    <button type="button" data-action="exp-rep" data-kind="csv">CSV</button>
    <button type="button" data-action="exp-rep" data-kind="xls" title="جدول HTML با پسوند .xls (فایل XLSX باینری نیست؛ برای داده حساس از CSV استفاده کنید)">جدول HTML (.xls)</button>
  </div></div>
  <div class="card"><b>${esc(r.title)}</b> <small>(${esc(DB.get().settings.unit)}) ${RF.from || RF.to ? '| بازه: ' + esc(RF.from || '…') + ' تا ' + esc(RF.to || '…') : ''}</small><div class="tw"><table><thead><tr>${r.cols.map(c => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead><tbody>${r.rows.map(x => `<tr>${x.map(c => `<td>${esc(Rep.cell(c))}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${r.cols.length}">داده‌ای یافت نشد</td></tr>`}${r.foot ? `<tr>${r.foot.map(c => `<th scope="row">${esc(Rep.cell(c))}</th>`).join('')}</tr>` : ''}</tbody></table></div></div>`;
}
function expRep(kind) {
  if (!lastRes) return;
  const n = 'report-' + RF.id + '-' + Calc.todayIso();
  if (kind === 'csv') Backup.dl(n + '.csv', Rep.csv(lastRes), 'text/csv');
  else Backup.dl(n + '.xls', Rep.xls(lastRes), 'application/vnd.ms-excel');
}

/* ===== تقویم و اعلان‌ها ===== */
function calendarPage() {
  const g = Cal.grid(CAL.y, CAL.m), ev = Cal.all(), by = {};
  ev.forEach(e => (by[e.date] = by[e.date] || []).push(e));
  const t = Calc.todayIso(), sel = by[CAL.sel] || [];
  /* P2-4: خانه‌های تقویم دکمه واقعی با aria-label و aria-pressed هستند */
  const cells = Array(g.offset).fill('<div></div>').concat(g.days.map(d => {
    const l = by[d.iso] || [];
    const jLabel = Calc.isoToJ(d.iso) + (l.length ? ` — ${l.length} رویداد` : '');
    return `<button type="button" class="c ${d.iso === t ? 'td' : ''} ${d.iso === CAL.sel ? 'sel' : ''}" data-action="cal-sel" data-date="${d.iso}" aria-label="${esc(jLabel)}" aria-pressed="${d.iso === CAL.sel}"><span>${d.d}</span><span>${l.slice(0, 4).map(e => `<span class="dot k-${e.kind}"></span>`).join('')}${l.length > 4 ? '+' : ''}</span></button>`;
  }));
  return `<div class="card"><div class="noprint flex-row-sm"><button type="button" data-action="cal-go" data-delta="-1">قبلی</button> <b>${Cal.MN[CAL.m - 1]} ${CAL.y}</b> <button type="button" data-action="cal-go" data-delta="1">بعدی</button></div>
    <div class="cal">${['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'].map(h => `<div class="h">${h}</div>`).join('')}${cells.join('')}</div>
    <small><span class="dot k-inst-in"></span> دریافت <span class="dot k-inst-out"></span> پرداخت (کم‌رنگ: برنامه‌ریزی‌شده)</small></div>
    <div class="card"><b>رویدادهای ${Calc.isoToJ(CAL.sel)}</b>${sel.length ? `<div class="tw"><table><thead><tr><th scope="col">نوع</th><th scope="col">عنوان</th><th scope="col">مبلغ</th><th scope="col"></th></tr></thead><tbody>${sel.map(e => `<tr><td>${Cal.KIND[e.kind]}</td><td>${esc(e.text)}</td><td>${money(e.amount)}</td><td>${e.pid ? `<button type="button" data-action="real-plan" data-id="${e.pid}">ثبت واقعی</button> <button type="button" class="d" data-action="del-plan" data-id="${e.pid}">حذف</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p>رویدادی نیست.</p>'}</div>
    <div class="card"><b>افزودن برنامه مالی</b><form class="f" data-submit="add-plan">
      <label>نوع<select name="kind"><option value="income">درآمد برنامه‌ریزی‌شده</option><option value="expense">هزینه برنامه‌ریزی‌شده</option></select></label>
      <label>عنوان<input name="title" maxlength="160" required></label>
      <label>مبلغ<input name="amount" inputmode="numeric" required></label>
      <label>تاریخ شمسی<input name="date" value="${Calc.isoToJ(CAL.sel)}"></label>
      <button type="submit" class="p">افزودن</button>
    </form>
    <label class="fs-12">حساب برای «ثبت واقعی»: <select id="calAcc">${accOpts(false)}</select></label></div>${recurringCard()}`;
}
function notifPage() {
  const n = Notif.build();
  return `<div class="card"><b>اعلان‌ها (${n.length})</b> <small>تنظیم روزهای هشدار در «تنظیمات و پشتیبان»</small></div>` +
    (n.map(x => `<div class="card al-${x.level}">${esc(x.text)}</div>`).join('') || '<div class="card">اعلانی وجود ندارد.</div>');
}

/* ===== جستجوی سراسری و دسته‌بندی‌ها ===== */
function searchPage() {
  const g = Search.run(q);
  return `<div class="card"><b>نتایج جستجو برای «${esc(q)}»</b></div>` +
    (g.map(x => `<div class="card"><b>${x.title}</b> <small>(${x.items.length}${x.more ? '+' + x.more : ''})</small>${x.items.map(i => `<div><button type="button" class="link-ok" data-action="go" data-id="${i.page}">${esc(i.text)}</button> <small>${esc(i.sub)}</small></div>`).join('')}</div>`).join('') || '<div class="card">نتیجه‌ای یافت نشد.</div>');
}
function catCard() {
  const blk = (k, t) => `<div class="my-6"><b>${t}</b><div>${Cats.get(k).map(c => `<span class="cat-tag">${esc(c)} <button type="button" class="cat-rm" data-action="rm-cat" data-kind="${k}" data-name="${esc(c)}" aria-label="حذف دسته ${esc(c)}">✕</button></span>`).join('')}</div>
    <form class="f" data-submit="add-cat" data-kind="${k}"><label>دسته جدید<input name="n" maxlength="80"></label><button type="submit">افزودن</button></form></div>`;
  return `<div class="card"><b>دسته‌بندی‌های مالی</b>${blk('income', 'درآمد')}${blk('expense', 'هزینه')}<small>حذف دسته روی تراکنش‌های قبلی اثری ندارد.</small></div>`;
}

/* ===== نمودارهای داشبورد ===== */
function chartsBlock() {
  const c = Dash.compare(), pct = (a, b) => b ? Math.round((a - b) * 100 / b) + '٪' : '—';
  const row = (l, a, b) => `<tr><td>${l}</td><td>${money(a)}</td><td>${money(b)}</td><td>${pct(a, b)}</td></tr>`;
  const card = (t, h) => `<div class="card"><b>${t}</b><div class="mt-8">${h}</div></div>`;
  return `<div class="charts-grid">
    ${card('تغییرات سرمایه (موجودی نقد پایان ماه)', Charts.line(Charts.capitalSeries(Dash.getRange())))}
    ${card('وضعیت اقساط', Charts.donut(Charts.installmentStatus()))}
    ${card('سهم دسته‌های هزینه', Charts.donut(Dash.categorySpend(Dash.getRange())))}
  </div>
  <div class="card tw"><b>عملکرد ماه جاری نسبت به ماه قبل</b><table><thead><tr><th scope="col"></th><th scope="col">ماه جاری</th><th scope="col">ماه قبل (${c.prevKey})</th><th scope="col">تغییر</th></tr></thead><tbody>${row('درآمد', c.cur.i, c.prev.i)}${row('هزینه', c.cur.e, c.prev.e)}${row('سود/زیان عملیاتی', c.cur.n, c.prev.n)}</tbody></table></div>
  ${(() => {
    const [curY] = Calc.isoToJ(Calc.todayIso()).split('/').map(Number);
    const prevY = curY - 1;
    const sumY = y => {
      let i = 0, e = 0;
      for (const t of Calc.activeTx(DB.get().transactions)) {
        if (!t.date) continue;
        const ty = Number(Calc.isoToJ(t.date).slice(0, 4));
        if (ty !== y) continue;
        if (t.type === 'income') i = Calc.safeAdd(i, t.amount, 'درآمد مقایسه سالانه');
        else if (t.type === 'expense') e = Calc.safeAdd(e, t.amount, 'هزینه مقایسه سالانه');
      }
      return { i, e, n: Calc.safeSubtract(i, e, 'خالص مقایسه سالانه') };
    };
    const cy = sumY(curY), py = sumY(prevY);
    return `<div class="card tw"><b>مقایسه سال جاری (${curY}) با سال قبل (${prevY})</b><table><thead><tr><th scope="col"></th><th scope="col">سال ${curY}</th><th scope="col">سال ${prevY}</th><th scope="col">تغییر</th></tr></thead><tbody>${row('درآمد', cy.i, py.i)}${row('هزینه', cy.e, py.e)}${row('سود/زیان عملیاتی', cy.n, py.n)}</tbody></table></div>`;
  })()}`;
}

/* ===== سرمایه و دارایی ===== */
function capitalPage() {
  const s = Capital.summary();
  const assets = DB.get().assets;
  const opts = accOpts(false);
  const j = Calc.isoToJ(Calc.todayIso());
  const nonCashTypes = Object.entries(Capital.ATYPES).filter(([k]) => !['cash', 'bank'].includes(k));
  return `<div class="grid">
    <div class="kpi"><small>نقد و حساب‌ها</small><b>${money(s.cash)}</b></div>
    ${s.goals ? `<div class="kpi"><small>اهداف پس‌انداز</small><b>${money(s.goals)}</b></div>` : ''}
    <div class="kpi"><small>دارایی‌های غیرنقدی</small><b>${money(s.assets)}</b></div>
    <div class="kpi"><small>مطالبات + اقساط دریافتنی</small><b class="pos">${money(s.recv)}</b></div>
    <div class="kpi"><small>بدهی‌ها + اقساط پرداختنی</small><b class="neg">${money(s.liab)}</b></div>
    <div class="kpi"><small>ارزش خالص</small><b>${money(s.netWorth)}</b></div>
  </div>${s.partialHistorical ? '<p class="info-note">برخی دارایی‌ها یا اهداف قدیمی فاقد تاریخچه ارزش‌گذاری روزانه هستند و در گزارش‌های گذشته ممکن است مقدار فعلی نمایش داده شود.</p>' : ''}
  <div class="card"><b>ثبت حرکت سرمایه</b>
    <form class="f" data-submit="add-capital">
      <label>نوع<select name="cap">${Object.entries(Capital.CAP).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <label>مبلغ<input name="amount" inputmode="numeric" required></label>
      <label>حساب<select name="accountId">${opts}</select></label>
      <label>تاریخ<input name="date" value="${j}"></label>
      <button type="submit" class="p">ثبت</button>
    </form></div>
  <div class="card"><b>دارایی غیرنقدی جدید</b>
    <form class="f" data-submit="add-asset" data-preserve="assetForm">
      <label>عنوان<input name="title" maxlength="120" required></label>
      <label>نوع<select name="type">${nonCashTypes.map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <label>ارزش اولیه<input name="initial" value="0" inputmode="numeric"></label>
      <label>ارزش فعلی<input name="current" value="0" inputmode="numeric"></label>
      <label>تاریخ<input name="date" value="${j}"></label>
      <button type="submit" class="p">افزودن دارایی</button>
    </form>
    <p class="info-note">دارایی‌های نقدی و بانکی برای جلوگیری از شمارش مضاعف باید در بخش «حساب‌ها» ثبت شوند و از جمع دارایی‌های غیرنقدی مستثنی هستند.</p>
  </div>
  <div class="card tw"><b>دارایی‌ها</b>${assets.length ? `<table><thead><tr><th scope="col">عنوان</th><th scope="col">نوع</th><th scope="col">اولیه</th><th scope="col">فعلی</th><th scope="col">سود/زیان</th><th scope="col"></th></tr></thead><tbody>
  ${assets.map(a => `<tr><td>${esc(a.title)}</td><td>${esc(Capital.ATYPES[a.type] || a.type)}</td><td>${money(a.initial)}</td><td>${money(a.current)}</td><td class="${Capital.pl(a) >= 0 ? 'pos' : 'neg'}">${money(Capital.pl(a))}</td>
    <td><button type="button" data-action="set-asset-val" data-id="${esc(a.id)}">تغییر ارزش</button> <button type="button" class="d" data-action="del-asset" data-id="${esc(a.id)}">حذف</button></td></tr>`).join('')}
  </tbody></table>${assets.filter(a => Array.isArray(a.history) && a.history.length >= 2).map(a => `<div class="mt-8"><small>روند ارزش «${esc(a.title)}»</small>${Charts.line(a.history.map(h => ({ label: Calc.isoToJ(h.date), value: h.value })))}</div>`).join('')}` : '<div class="empty-cta"><p>هنوز دارایی غیرنقدی ثبت نشده است. از بخش «+ دارایی جدید» ملک، خودرو، طلا یا سایر دارایی‌ها را ثبت کنید.</p></div>'}</div>${goalsCard()}`;
}

/* ===== دسترسی سریع با نقش dialog، تله فوکوس، Escape و قفل اسکرول (P2-3) ===== */
function quickMenu() {
  const T = [
    ['income', 'arrowDown', 'ok', 'درآمد جدید'],
    ['expense', 'arrowUp', 'bad', 'هزینه جدید'],
    ['transfer', 'swap', 'n', 'انتقال بین حساب‌ها'],
    ['debt', 'users', 'ok', 'مطالبه یا بدهی']
  ];
  const ov = document.createElement('div');
  ov.className = 'ov';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.setAttribute('aria-labelledby', 'qm-title');
  const prevFocus = document.activeElement;
  const close = () => { ov.remove(); UI.unlockScroll(); if (prevFocus && prevFocus.focus) try { prevFocus.focus(); } catch (_) {} };
  ov.innerHTML = `<div class="pk" role="document"><div class="grab"></div><b id="qm-title">دسترسی سریع</b><div class="qa">${T.map(t => `<button type="button" data-q="${t[0]}"><span class="chip ${t[2]}">${UI.icon(t[1], 20)}</span>${t[3]}</button>`).join('')}</div><div class="modal-actions"><button type="button" class="flex-1" data-close>بستن</button></div></div>`;
  UI.lockScroll();
  document.body.appendChild(ov);
  UI.trapFocus(ov);
  ov.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.preventDefault(); close(); } });
  ov.onclick = ev => {
    if (ev.target === ov || ev.target.closest('[data-close]')) return close();
    const b = ev.target.closest('button[data-q]');
    if (!b) return;
    close();
    quickDo(b.dataset.q);
  };
  const first = ov.querySelector('button[data-q]');
  if (first) first.focus();
}
function quickDo(k) {
  if (k === 'income' || k === 'expense') return quickTx(k);
  if (k === 'transfer') return quickTransfer();
  if (k === 'debt') return quickDebt();
}
function needAcc() { if (Accounts.active().length) return false; toast('ابتدا یک حساب فعال بسازید'); go('accounts'); return true; }
async function quickTx(type) {
  if (needAcc()) return;
  const r = await UI.ask(type === 'income' ? 'ثبت درآمد جدید' : 'ثبت هزینه جدید', [{ name: 'title', label: 'عنوان' }, { name: 'amount', label: 'مبلغ', kind: 'money' }, { name: 'date', label: 'تاریخ', kind: 'date', value: jNow() }, { name: 'accountId', label: 'حساب', kind: 'select', options: accList() }, { name: 'category', label: 'دسته‌بندی', kind: 'select', optional: true, options: [['', 'بدون دسته']].concat(Cats.get(type).map(c => [c, c])) }, { name: 'tags', label: 'برچسب‌ها (اختیاری، با ویرگول جدا کنید)', optional: true }]);
  if (r) safe(async () => { await Tx.add({ type, title: r.title.trim(), amount: Calc.parseMoney(r.amount), date: Calc.jToIso(r.date), accountId: r.accountId, toAccountId: '', category: r.category, ref: '', tags: r.tags || '' }); toast('ثبت شد'); render(); });
}
async function quickTransfer() {
  if (needAcc()) return;
  const r = await UI.ask('انتقال بین حساب‌ها', [{ name: 'amount', label: 'مبلغ', kind: 'money' }, { name: 'from', label: 'از حساب', kind: 'select', options: accList() }, { name: 'to', label: 'به حساب', kind: 'select', options: accList() }, { name: 'date', label: 'تاریخ', kind: 'date', value: jNow() }]);
  if (r) safe(async () => { await Tx.add({ type: 'transfer', title: 'انتقال بین حساب‌ها', amount: Calc.parseMoney(r.amount), date: Calc.jToIso(r.date), accountId: r.from, toAccountId: r.to, category: '', ref: '' }); toast('ثبت شد'); render(); });
}
async function quickDebt() {
  const opts = [['', '— نقد تغییر نکند —']].concat(accList());
  const r = await UI.ask('مطالبه یا بدهی جدید', [{ name: 'kind', label: 'نوع', kind: 'select', options: [['recv', 'مطالبه (باید دریافت کنم)'], ['pay', 'بدهی (باید بپردازم)']] }, { name: 'party', label: 'نام طرف حساب' }, { name: 'total', label: 'مبلغ کل', kind: 'money' }, { name: 'due', label: 'سررسید (اختیاری)', kind: 'date', optional: true }, { name: 'cashAccountId', label: 'حرکت نقدی همزمان', kind: 'select', optional: true, options: opts }]);
  if (r) safe(async () => {
    let due = '';
    if (r.due.trim()) { due = Calc.jToIso(r.due); if (!due) throw new Error('تاریخ نامعتبر است'); }
    const cashOpts = r.cashAccountId ? { accountId: r.cashAccountId, date: Calc.todayIso() } : null;
    await Debts.add(r.kind, r.party, Calc.parseMoney(r.total), due, '', cashOpts);
    toast('ثبت شد'); render();
  });
}
async function quickPlan() {
  const r = await UI.ask('برنامه مالی جدید', [{ name: 'kind', label: 'نوع', kind: 'select', options: [['income', 'درآمد برنامه‌ریزی‌شده'], ['expense', 'هزینه برنامه‌ریزی‌شده']] }, { name: 'title', label: 'عنوان' }, { name: 'amount', label: 'مبلغ', kind: 'money' }, { name: 'date', label: 'تاریخ', kind: 'date', value: jNow() }]);
  if (r) safe(async () => { await Cal.addPlanned(r.kind, r.title, Calc.parseMoney(r.amount), Calc.jToIso(r.date)); toast('ثبت شد'); render(); });
}


const PAGES = {
  dashboard: 'داشبورد',
  transactions: 'تراکنش‌ها',
  debts: 'مطالبات و بدهی‌ها',
  installments: 'اقساط',
  capital: 'سرمایه و دارایی‌ها',
  calendar: 'تقویم مالی',
  notifications: 'اعلان‌ها',
  reports: 'گزارش‌ها',
  accounts: 'حساب‌ها',
  settings: 'تنظیمات و پشتیبانی'
};
(function () {
  const h = (location.hash || '').slice(1);
  if (PAGES[h]) page = h;
})();
