/* نمودارهای سبک بدون وابستگی خارجی (CSS conic-gradient و SVG بدون inline style غیرضروری) */
const Charts = (() => {
  const COL_CLS = ['chart-c0', 'chart-c1', 'chart-c2', 'chart-c3', 'chart-c4', 'chart-c5', 'chart-c6', 'chart-c7'];
  const COL_HEX = ['var(--chart-c0)', 'var(--chart-c1)', 'var(--chart-c2)', 'var(--chart-c3)', 'var(--chart-c4)', 'var(--chart-c5)', 'var(--chart-c6)', 'var(--chart-c7)'];
  const e = Calc.esc;

  /* SVG دونات به‌جای conic-gradient در inline style تا CSP بدون unsafe-inline کاملاً سازگار بماند (P2-12) */
  function donut(items) {
    items = items.filter(x => x.value > 0);
    const t = items.reduce((a, x) => a + x.value, 0);
    if (!t) return '<small>داده‌ای نیست</small>';
    const r = 38, cx = 50, cy = 50, circ = 2 * Math.PI * r;
    let offset = 0;
    const slices = items.map((x, i) => {
      const frac = x.value / t;
      const dash = frac * circ;
      const el = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${COL_HEX[i % 8]}" stroke-width="20" stroke-dasharray="${dash.toFixed(2)} ${circ.toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 ${cx} ${cy})"><title>${e(x.label)}: ${Calc.fmt(x.value)}</title></circle>`;
      offset += dash;
      return el;
    }).join('');
    return `<div class="donut-wrap"><svg class="donut-svg" viewBox="0 0 100 100" role="img" aria-label="نمودار سهم">${slices}</svg><div class="donut-legend">${items.map((x, i) => `<div><span class="dot ${COL_CLS[i % 8]}"></span>${e(x.label)}: ${Calc.fmt(x.value)} (${Math.round(x.value * 100 / t)}٪)</div>`).join('')}</div></div>`;
  }

  function line(pts) {
    if (pts.length < 2) return '<small>برای رسم نمودار حداقل دو ماه داده لازم است</small>';
    const w = 300, h = 110, vs = pts.map(p => p.value), mn = Math.min(...vs), r = (Math.max(...vs) - mn) || 1;
    const xy = pts.map((p, i) => [10 + i * (w - 20) / (pts.length - 1), h - 10 - (p.value - mn) / r * (h - 25)]);
    return `<svg class="line-svg" viewBox="0 0 ${w} ${h + 14}" role="img" aria-label="نمودار روند"><polyline fill="none" stroke="var(--ok)" stroke-width="2" points="${xy.map(a => a.join(',')).join(' ')}"/>${xy.map((a, i) => `<circle cx="${a[0]}" cy="${a[1]}" r="3" fill="var(--ink)"><title>${Calc.fmt(pts[i].value)}</title></circle><text x="${a[0]}" y="${h + 10}" font-size="9" text-anchor="middle" fill="currentColor">${e(pts[i].label.slice(5))}</text>`).join('')}</svg>`;
  }

  /* P0-7: فقط تراکنش‌های فعال (ابطال‌نشده) */
  function capitalSeries(n) {
    const st = DB.get();
    const active = Calc.activeTx(st.transactions);
    const accIds = new Set(st.accounts.map(a => a.id));
    const netByMonth = Object.create(null);
    for (let i = 0; i < active.length; i++) {
      const t = active[i];
      if (!t.date) continue;
      const k = Calc.monthKey(t.date);
      let d = 0;
      if (accIds.has(t.accountId)) {
        if (Calc.IN_TYPES.includes(t.type)) d += t.amount;
        else if (Calc.OUT_TYPES.includes(t.type) || t.type === 'transfer') d -= t.amount;
      }
      if (t.type === 'transfer' && accIds.has(t.toAccountId)) d += t.amount;
      netByMonth[k] = (netByMonth[k] || 0) + d;
    }
    const allKeys = Object.keys(netByMonth).sort();
    const sliceKeys = allKeys.slice(-n);
    let running = st.accounts.reduce((a, x) => a + (x.opening || 0), 0);
    const out = [];
    const wanted = new Set(sliceKeys);
    for (let i = 0; i < allKeys.length; i++) {
      const k = allKeys[i];
      running += netByMonth[k];
      if (wanted.has(k)) out.push({ label: k, value: running });
    }
    return out;
  }

  function installmentStatus() {
    const m = {};
    Inst.all().forEach(c => c.installments.forEach(i => { const s = Inst.status(i); m[s] = (m[s] || 0) + 1; }));
    return Object.entries(m).map(([label, value]) => ({ label, value }));
  }

  function expenseShare() {
    const m = {};
    Calc.activeTx(DB.get().transactions).filter(t => t.type === 'expense').forEach(t => {
      const k = t.category || 'بدون دسته';
      m[k] = (m[k] || 0) + t.amount;
    });
    return Object.entries(m).map(([label, value]) => ({ label, value }));
  }

  return { donut, line, capitalSeries, installmentStatus, expenseShare };
})();
