/* جستجوی سراسری: تراکنش‌ها، درآمدها، هزینه‌ها، قراردادها، اقساط، حساب‌ها و اشخاص/شرکت‌ها */
const Search = (() => {
  const norm = Calc.normText;
  function run(raw) {
    const q = norm(raw).trim(); if (!q) return [];
    const digits = q.replace(/[,٬\s]/g, ''), num = /^\d+$/.test(digits) ? parseInt(digits, 10) : null, S = DB.get();
    const hit = (amount, ...f) => (num !== null && amount === num) || f.some(x => norm(x).includes(q));
    const G = [], push = (title, items) => items.length && G.push({ title, items: items.slice(0, 30), more: Math.max(0, items.length - 30) });
    const accNames = new Map((S.accounts || []).map(a => [a.id, a.name || '—']));
    const accName = id => accNames.get(id) || '—';
    const txItem = t => ({ text: t.title + ' - ' + Tx.LABEL[t.type], sub: Calc.isoToJ(t.date) + ' | ' + Calc.fmt(t.amount) + ' | ' + accName(t.accountId), page: 'transactions' });
    const tx = Tx.sorted(false).filter(t => hit(t.amount, t.title, t.category, t.ref, Array.isArray(t.tags) ? t.tags.join(' ') : '', Calc.isoToJ(t.date), accName(t.accountId), Tx.LABEL[t.type]));
    push('درآمدها', tx.filter(t => t.type === 'income').map(txItem));
    push('هزینه‌ها', tx.filter(t => t.type === 'expense').map(txItem));
    push('تراکنش‌ها', tx.filter(t => !['income', 'expense'].includes(t.type)).map(txItem));
    push('قراردادها', S.contracts.filter(c => hit(c.total, c.title, c.party, c.number, c.notes)).map(c => ({ text: c.title, sub: c.party + ' | ' + Calc.fmt(c.total), page: 'installments' })));
    const ins = []; S.contracts.forEach(c => c.installments.forEach(i => { if (hit(i.amount, c.title, c.party, Calc.isoToJ(i.due), Inst.status(i))) ins.push({ text: c.title + ' - قسط ' + i.n, sub: Calc.isoToJ(i.due) + ' | مانده ' + Calc.fmt(Inst.rem(i)) + ' | ' + Inst.status(i), page: 'installments' }); }));
    push('اقساط', ins);
    push('حساب‌ها', S.accounts.filter(a => hit(Accounts.balance(a), a.name)).map(a => ({ text: a.name + (a.archived ? ' (بایگانی)' : ''), sub: 'موجودی ' + Calc.fmt(Accounts.balance(a)), page: 'accounts' })));
    const parties = {}; S.contracts.forEach(c => c.party && ((parties[c.party] = parties[c.party] || { c: 0, d: 0 }).c++)); S.debts.forEach(d => ((parties[d.party] = parties[d.party] || { c: 0, d: 0 }).d++));
    push('اشخاص و شرکت‌ها', Object.entries(parties).filter(([n]) => hit(-1, n)).map(([n, v]) => ({ text: n, sub: v.c + ' قرارداد | ' + v.d + ' مطالبه/بدهی', page: v.c ? 'installments' : 'debts' })));
    push('مطالبات و بدهی‌ها', (S.debts || []).filter(d => hit(d.total, d.party, d.notes, d.due ? Calc.isoToJ(d.due) : '')).map(d => ({ text: (d.kind === 'recv' ? 'مطالبه: ' : 'بدهی: ') + d.party, sub: 'مانده ' + Calc.fmt(Debts.rem(d)), page: 'debts' })));
    push('دارایی‌ها', (S.assets || []).filter(a => hit(a.current, a.title, a.notes)).map(a => ({ text: a.title, sub: 'ارزش فعلی ' + Calc.fmt(a.current), page: 'capital' })));
    push('اهداف پس‌انداز', (S.goals || []).filter(g => hit(g.target, g.title)).map(g => ({ text: g.title, sub: Calc.fmt(g.saved) + ' از ' + Calc.fmt(g.target), page: 'capital' })));
    push('برنامه‌ها و دوره‌ای‌ها', (S.planned || []).filter(p => !p.done && hit(p.amount, p.title)).map(p => ({ text: p.title, sub: Calc.isoToJ(p.date) + ' | ' + Calc.fmt(p.amount), page: 'calendar' })).concat((S.recurring || []).filter(r => hit(r.amount, r.title, r.category)).map(r => ({ text: r.title + ' (دوره‌ای)', sub: Calc.isoToJ(r.nextDate) + ' | ' + Calc.fmt(r.amount), page: 'calendar' }))));
    return G;
  }
  return { norm, run };
})();
