/* جستجوی سراسری: تراکنش‌ها، درآمدها، هزینه‌ها، قراردادها، اقساط، حساب‌ها و اشخاص/شرکت‌ها */
const Search = (() => {
  const norm = Calc.normText;
  function run(raw) {
    const q = norm(raw).trim(); if (!q) return [];
    const digits = q.replace(/[,٬\s]/g, ''), num = /^\d+$/.test(digits) ? parseInt(digits, 10) : null, S = DB.get();
    const hit = (amount, ...f) => (num !== null && amount === num) || f.some(x => norm(x).includes(q));
    const G = [], push = (title, items) => items.length && G.push({ title, items: items.slice(0, 30), more: Math.max(0, items.length - 30) });
    const txItem = t => ({ text: t.title + ' - ' + Tx.LABEL[t.type], sub: Calc.isoToJ(t.date) + ' | ' + Calc.fmt(t.amount) + ' | ' + Accounts.name(t.accountId), page: 'transactions' });
    const tx = Tx.sorted(false).filter(t => hit(t.amount, t.title, t.category, t.ref, Calc.isoToJ(t.date), Accounts.name(t.accountId), Tx.LABEL[t.type]));
    push('درآمدها', tx.filter(t => t.type === 'income').map(txItem));
    push('هزینه‌ها', tx.filter(t => t.type === 'expense').map(txItem));
    push('تراکنش‌ها', tx.filter(t => !['income', 'expense'].includes(t.type)).map(txItem));
    push('قراردادها', S.contracts.filter(c => hit(c.total, c.title, c.party, c.number, c.notes)).map(c => ({ text: c.title, sub: c.party + ' | ' + Calc.fmt(c.total), page: 'installments' })));
    const ins = []; S.contracts.forEach(c => c.installments.forEach(i => { if (hit(i.amount, c.title, c.party, Calc.isoToJ(i.due), Inst.status(i))) ins.push({ text: c.title + ' - قسط ' + i.n, sub: Calc.isoToJ(i.due) + ' | مانده ' + Calc.fmt(Inst.rem(i)) + ' | ' + Inst.status(i), page: 'installments' }); }));
    push('اقساط', ins);
    push('حساب‌ها', S.accounts.filter(a => hit(Accounts.balance(a), a.name)).map(a => ({ text: a.name + (a.archived ? ' (بایگانی)' : ''), sub: 'موجودی ' + Calc.fmt(Accounts.balance(a)), page: 'accounts' })));
    const parties = {}; S.contracts.forEach(c => c.party && ((parties[c.party] = parties[c.party] || { c: 0, d: 0 }).c++)); S.debts.forEach(d => ((parties[d.party] = parties[d.party] || { c: 0, d: 0 }).d++));
    push('اشخاص و شرکت‌ها', Object.entries(parties).filter(([n]) => hit(-1, n)).map(([n, v]) => ({ text: n, sub: v.c + ' قرارداد | ' + v.d + ' مطالبه/بدهی', page: v.c ? 'installments' : 'debts' })));
    return G;
  }
  return { norm, run };
})();
