require('./_appsrc');
/* اجرا: node tests/run-tests.js — تست منطق مالی (بدون مرورگر) */
global.localStorage = { _d: {}, getItem(k) { return this._d[k] || null; }, setItem(k, v) { this._d[k] = v; } };
global.esc = s => String(s);
const fs = require('fs'), path = require('path'), assert = require('assert'), vm = require('vm');
const src = ['calculations', 'database', 'accounts', 'transactions', 'installments', 'debts', 'capital', 'categories', 'calendar', 'notifications', 'reports', 'search', 'charts', 'ui', 'dashboard', 'backup'].map(f => fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8')).join('\n');
eval(src + ';Object.assign(global,{UI,Calc,DB,Accounts,Tx,Inst,Debts,Capital,Cats,Cal,Notif,Rep,Search,Charts,Dash,Backup});');
let pass = 0, fail = 0;
const T = (name, fn) => { DB.replace(DB.empty()); try { fn(); pass++; console.log('PASS', name); } catch (e) { fail++; console.log('FAIL', name, '-', e.message); } };
const today = Calc.todayIso(), S = () => DB.get(), bal = i => Accounts.balance(S().accounts[i]);
const acct = (n, o) => { Accounts.add(n, 'bank', o, 0); return S().accounts.at(-1).id; };
const contract = (o = {}) => { Inst.create({ title: 'C', party: 'P', total: 1000000, prepay: 0, count: 3, amount: 300000, startDate: today, firstDue: Calc.addDays(today, -40), period: 'monthly', direction: 'receive', ...o }); return S().contracts.at(-1); };
T('ثبت درآمد و به‌روزرسانی داشبورد', () => { const a = acct('A', 1000000); Tx.add({ type: 'income', title: 'i', amount: 500000, date: today, accountId: a }); assert.equal(Dash.stats().inc, 500000); assert.equal(Dash.stats().capital, 1500000); });
T('ثبت هزینه و کاهش موجودی حساب', () => { const a = acct('A', 1000000); Tx.add({ type: 'expense', title: 'e', amount: 250000, date: today, accountId: a }); assert.equal(bal(0), 750000); });
T('تولید برنامه اقساط و جمع دقیق (قسط آخر باقی‌مانده را جذب می‌کند)', () => { const c = contract({ prepay: 0, amount: 333333 }); assert.equal(c.installments.length, 3); assert.equal(c.installments.reduce((s, i) => s + i.amount, 0), 1000000); assert.equal(c.installments[2].amount, 333334); });
T('رد قرارداد ناسازگار', () => { assert.throws(() => contract({ amount: 500000 })); });
T('پرداخت کامل و جزئی قسط و مانده واقعی', () => { const a = acct('A', 0), c = contract({ firstDue: Calc.addDays(today, 5) }); Inst.pay(c.id, 300000, a, today, 1); Inst.pay(c.id, 100000, a, today, 2); const f = S().contracts[0].installments; assert.equal(Inst.status(f[0]), 'پرداخت شده'); assert.equal(Inst.status(f[1]), 'پرداخت جزئی'); assert.equal(Inst.rem(f[1]), 200000); assert.equal(Inst.sumC(S().contracts[0]).remaining, 600000); assert.equal(bal(0), 400000); });
T('پرداخت بیش از مانده رد و حالت اتمیک حفظ می‌شود', () => { const a = acct('A', 0), c = contract(); const before = JSON.stringify(S()); assert.throws(() => Inst.pay(c.id, 5000000, a, today)); assert.equal(JSON.stringify(S()), before); });
T('پرداخت چند قسط هم‌زمان', () => { const a = acct('A', 0), c = contract(); Inst.pay(c.id, 700000, a, today); assert.equal(Inst.sumC(S().contracts[0]).paidCount, 2); assert.equal(S().transactions.length, 3); const g = S().transactions[0].payGroupId; assert.ok(g && S().transactions.every(t => t.payGroupId === g)); assert.equal(S().transactions.reduce((x, t) => x + t.amount, 0), 700000); });
T('تسویه زودتر با تخفیف', () => { const a = acct('A', 0), c = contract(); Inst.settle(c.id, 50000, a, today); assert.equal(Inst.sumC(S().contracts[0]).remaining, 0); assert.equal(bal(0), 950000); });
T('انتقال بین حساب‌ها درآمد/هزینه نیست', () => { const a = acct('A', 1000), b = acct('B', 0); Tx.add({ type: 'transfer', title: 't', amount: 400, date: today, accountId: a, toAccountId: b }); assert.equal(Dash.stats().inc, 0); assert.equal(Dash.stats().exp, 0); assert.equal(Dash.stats().capital, 1000); assert.equal(bal(1), 400); });
T('انتقال به حساب ناموجود یا افزودن مقصد به تراکنش غیرانتقالی رد می‌شود', () => { const a = acct('A', 100); assert.throws(() => Tx.add({ type: 'transfer', title: 'bad transfer', amount: 10, date: today, accountId: a, toAccountId: 'missing' }), /حساب مقصد/); assert.throws(() => Tx.add({ type: 'income', title: 'bad income', amount: 10, date: today, accountId: a, toAccountId: 'other' }), /فقط برای انتقال/); assert.equal(S().transactions.length, 0); });
T('جلوگیری از تراکنش تکراری', () => { const a = acct('A', 0); Tx.add({ type: 'income', title: 'i', amount: 1, date: today, accountId: a, ref: 'X' }); assert.throws(() => Tx.add({ type: 'income', title: 'i', amount: 1, date: today, accountId: a, ref: 'X' })); });
T('موجودی از دفتر تراکنش‌ها قابل بازسازی است', () => { const a = acct('A', 500); Tx.add({ type: 'income', title: 'i', amount: 300, date: today, accountId: a }); Tx.add({ type: 'withdraw', title: 'w', amount: 100, date: today, accountId: a }); assert.equal(bal(0), 500 + S().transactions.reduce((s, t) => s + (t.type === 'income' ? t.amount : -t.amount), 0)); });
T('پشتیبان‌گیری و بازیابی', () => { const a = acct('A', 100); const snap = JSON.parse(JSON.stringify(S())); Tx.add({ type: 'income', title: 'i', amount: 5, date: today, accountId: a }); DB.replace(snap); assert.equal(bal(0), 100); assert.throws(() => DB.replace({ x: 1 })); });
T('مبالغ عدد صحیح‌اند', () => { assert.equal(Calc.parseMoney('۱٬۲۳۴'), 1234); assert.ok(isNaN(Calc.parseMoney('1.5'))); const a = acct('A', 0); assert.throws(() => Tx.add({ type: 'income', title: 'i', amount: 1.5, date: today, accountId: a })); });
T('مبالغ خارج از محدوده عدد صحیح امن در همه APIهای مالی رد می‌شوند', () => { const huge = Number.MAX_SAFE_INTEGER + 1; assert.throws(() => Accounts.add('Unsafe', 'bank', huge, false), /موجودی اولیه نامعتبر/); const a = acct('A', 0); assert.throws(() => Tx.add({ type: 'income', title: 'unsafe', amount: huge, date: today, accountId: a }), /عدد صحیح مثبت/); assert.throws(() => Debts.add('recv', 'Unsafe', huge, '', ''), /مبلغ نامعتبر/); assert.throws(() => Capital.record('initial', huge, a, today), /مبلغ نامعتبر/); assert.throws(() => Cal.addPlanned('income', 'unsafe', huge, today), /مبلغ نامعتبر/); assert.throws(() => Inst.build({ title: 'unsafe', total: huge, prepay: 0, count: 1, amount: huge, startDate: today, firstDue: today, period: 'monthly', direction: 'receive' }), /مبالغ و تعداد/); });
T('کنترل دفتر کل از سرریز موجودی فراتر از MAX_SAFE_INTEGER جلوگیری می‌کند', () => { const a = acct('حداکثر', Number.MAX_SAFE_INTEGER); const before = JSON.stringify(S()); assert.throws(() => Tx.add({ type: 'income', title: 'overflow', amount: 1, date: today, accountId: a }), /محدوده عدد صحیح امن/); assert.equal(JSON.stringify(S()), before); });
T('گزارش و فیلتر', () => { const a = acct('A', 0); Tx.add({ type: 'income', title: 'old', amount: 10, date: '2026-01-05', accountId: a, category: 'x' }); Tx.add({ type: 'income', title: 'new', amount: 20, date: today, accountId: a }); assert.equal(Rep.run('income', { from: '2026-06-01' }).foot[5], 20); assert.equal(Rep.run('income', { category: 'x' }).rows.length, 1); assert.ok(Rep.csv(Rep.run('income', {})).includes('old')); });
T('همه ۱۴ گزارش بدون خطا', () => { const a = acct('بانک', 50000000); Tx.add({ type: 'income', title: 'فروش', amount: 12000000, date: today, accountId: a, category: 'فروش' }); Tx.add({ type: 'expense', title: 'اجاره', amount: 8000000, date: today, accountId: a, category: 'جاری' }); contract({ prepay: 100000, prepayAccountId: a }); Capital.addAsset('طلا', 'gold', 30000000, 34500000, today, ''); Debts.add('recv', 'مشتری', 9000000, today, ''); Object.keys(Rep.LIST).forEach(id => Rep.run(id, {})); });
T('مطالبات و بدهی‌ها: جزئی، بیش از مانده، ویرایش', () => { const a = acct('A', 1000); Debts.add('recv', 'X', 400, '', ''); Debts.add('pay', 'Y', 300, '', ''); const [r, p] = S().debts; Debts.pay(r.id, 150, a, today); assert.equal(Debts.rem(S().debts[0]), 250); assert.throws(() => Debts.pay(r.id, 999, a, today)); assert.throws(() => Debts.update(r.id, { party: 'X', total: 100 })); Debts.update(r.id, { party: 'X2', total: 500 }); assert.equal(Debts.rem(S().debts[0]), 350); Debts.pay(p.id, 300, a, today); assert.equal(bal(0), 850); assert.equal(Dash.stats().exp, 0); });
T('سرمایه، دارایی و ارزش خالص', () => { const a = acct('A', 0); Capital.record('initial', 1000, a, today); assert.throws(() => Capital.record('initial', 1, a, today)); assert.throws(() => Capital.record('withdrawal', 9999, a, today)); Capital.addAsset('g', 'gold', 300, 450, today, ''); assert.equal(Capital.pl(S().assets[0]), 150); assert.equal(Capital.summary().netWorth, 1450); });
T('تفکیک سود قرارداد از اصل', () => { const a = acct('A', 0); const c = contract({ profit: 200000, prepay: 100000, prepayAccountId: a }); Inst.pay(c.id, 300000, a, today, 1); assert.equal(Inst.realized(S().contracts[0]), 80000); });
T('تقویم کبیسه و اعلان‌ها', () => { assert.equal(Cal.monthDays(1403, 12), 30); assert.equal(Cal.monthDays(1404, 12), 29); contract(); assert.ok(Notif.build().some(n => n.level === 'bad')); });
T('حذف/ویرایش تراکنش وابسته به قسط مسدود است', () => { const a = acct('A', 0), c = contract(); Inst.pay(c.id, 100000, a, today); const id = S().transactions[0].id; assert.throws(() => Tx.remove(id)); assert.throws(() => Tx.update(id, { type: 'income', title: 'x', amount: 1, date: today, accountId: a })); });
T('ویرایش تراکنش، جستجو و دسته‌ها', () => { const a = acct('A', 1000); Tx.add({ type: 'expense', title: 'اجاره', amount: 100, date: today, accountId: a }); const id = S().transactions[0].id; Tx.update(id, { type: 'expense', title: 'اجاره', amount: 300, date: today, accountId: a }); assert.equal(bal(0), 700); assert.ok(Search.run('اجاره').length > 0); Cats.add('income', 'نو'); assert.throws(() => Cats.add('income', 'نو')); });
T('نمودارها داده خالی و پر را تحمل می‌کنند', () => { assert.ok(Charts.donut([]).includes('داده')); const a = acct('بانک', 1000000); Tx.add({ type: 'income', title: 'فروش', amount: 500000, date: today, accountId: a }); contract({ prepay: 0 }); assert.ok(Charts.donut(Charts.installmentStatus()).includes('donut-svg')); assert.ok(Charts.line(Charts.capitalSeries(6)).length > 0); assert.ok(Dash.compare().prevKey); });
T('قابلیت بارگذاری داده نمونه به‌طور کامل حذف شده است', () => { assert.equal(Backup.loadDemo, undefined); assert.equal(Backup.clearDemo, undefined); });
T('جداکننده هزارگان و رد صریح اعشار/منفی', () => { assert.equal(Calc.parseMoney('۱٬۲۳۴'), 1234); assert.equal(Calc.parseMoney('۱،۲۳۴'), 1234); assert.ok(isNaN(Calc.parseMoney('1.5'))); assert.ok(isNaN(Calc.parseMoney('-500'))); const a = acct('A', 0); assert.throws(() => Tx.add({ type: 'income', title: 'i', amount: 1.5, date: today, accountId: a })); assert.equal(UI.fmtDigits('۱۲۳۴۵۶۷'), '1,234,567'); assert.equal(UI.fmtDigits('1234567.89'), null); assert.equal(UI.fmtDigits('-500'), null); assert.equal(UI.fmtDigits('abc'), null); assert.equal(Calc.parseMoney(UI.fmtDigits('9876543210')), 9876543210); });
T('ابطال نرم پرداخت قسط و بازگشت موجودی', () => { const a = acct('A', 0); const c = contract({ prepay: 0, firstDue: today }); Inst.pay(c.id, 300000, a, today, 1); assert.equal(bal(0), 300000); const inst = S().contracts[0].installments[0]; const payId = inst.payments[0].id; Inst.voidPay(c.id, 1, payId, 'تست'); assert.equal(Inst.paid(S().contracts[0].installments[0]), 0); assert.equal(bal(0), 0); assert.ok(S().transactions.some(t => t.voidedAt)); });


T('ابطال نرم تراکنش پایه و بازگشت موجودی', () => {
  const a = acct('A', 1000);
  Tx.add({ type: 'expense', title: 'تست', amount: 200, date: today, accountId: a });
  assert.equal(bal(0), 800);
  const id = S().transactions[0].id;
  Tx.voidTx(id, 'تست');
  assert.equal(bal(0), 1000);
  assert.ok(S().transactions.some(t => t.id === id && t.voidedAt));
});
T('بازیابی پشتیبان ناقص رد می‌شود', () => {
  assert.throws(() => DB.replace({ accounts: [], transactions: [] }));
});
T('شبکه انتخابگر تاریخ و رفت‌وبرگشت شمسی', () => { const g = Cal.grid(1405, 9); assert.equal(g.days.length, 30); assert.equal(Calc.isoToJ(g.days[10].iso), '1405/09/11'); assert.equal(Calc.jToIso('1405/09/11'), g.days[10].iso); });
T('اعتبارسنجی مستقل ISO و ورودی‌های API تاریخ/نوع نامعتبر را رد می‌کند', () => { assert.equal(Calc.isValidIso('2026-02-28'), true); assert.equal(Calc.isValidIso('2026-02-31'), false); assert.equal(Calc.isValidIso('2026/02/28'), false); const a = acct('Date', 0); assert.throws(() => Tx.add({ type: 'income', title: 'bad date', amount: 1, date: '2026-02-31', accountId: a }), /تاریخ شمسی نامعتبر/); assert.throws(() => Debts.add('unknown', 'X', 10, '', ''), /نوع بدهی/); assert.throws(() => Capital.record('unknown', 10, a, today), /نوع عملیات سرمایه/); assert.throws(() => Cal.addPlanned('unknown', 'X', 10, today), /نوع برنامه مالی/); });

T('اعتبارسنجی schema بدون تغییر ورودی و بررسی opening', () => { const x = DB.empty(); x.accounts.push({ id: 'a1', name: 'A', type: 'bank', opening: '100' }); const before = JSON.stringify(x); assert.ok(DB.validate(x).some(e => e.includes('موجودی اولیه'))); assert.equal(JSON.stringify(x), before); });
T('مهاجرت پشتیبان نسخه ۱ به schema نسخه ۳', () => { const old = DB.empty(); old.version = 1; const migrated = DB.migrate(1, old); assert.equal(migrated.version, 3); assert.equal(old.version, 1); });
T('مهاجرت نسخه ۱ فیلدهای جدید تنظیمات و آرایه‌های غایب را با پیش‌فرض امن می‌سازد', () => { const old = { version: 1, accounts: [{ id: 'old1', name: 'Old', type: 'bank' }] }; const migrated = DB.migrate(1, old); assert.equal(migrated.settings.allowOverdraft, false); assert.equal(migrated.settings.unit, 'تومان'); assert.ok(Array.isArray(migrated.transactions)); assert.ok(Array.isArray(migrated.assets)); assert.ok(Array.isArray(migrated.audit)); assert.equal(DB.validate(migrated, { strict: true }).length, 0); });
T('rollback درجا ارجاع state و rev را حفظ می‌کند', () => { acct('A', 10); const ref = DB.get(), rev = ref.rev; assert.throws(() => DB.commit(s => { s.accounts[0].name = 'خراب'; throw new Error('test'); })); assert.strictEqual(DB.get(), ref); assert.equal(DB.get().accounts[0].name, 'A'); assert.equal(DB.get().rev, rev); });
T('تعارض revision تب دیگر، عملیات stale را متوقف و state جدید را نگه می‌دارد', () => { acct('A', 10); const remote = JSON.parse(localStorage.getItem(DB.KEY)); remote.rev += 5; remote.accounts[0].name = 'FromOtherTab'; localStorage.setItem(DB.KEY, JSON.stringify(remote)); assert.throws(() => DB.commit(s => s.accounts.push({ id: 'b2', name: 'Local', type: 'bank', opening: 0 })), /تب دیگری/); assert.equal(DB.get().accounts[0].name, 'FromOtherTab'); assert.equal(DB.get().accounts.length, 1); });


T('کنترل مرکزی دفتر: ویرایش هزینه با همان مبلغ مجاز است', () => { const a = acct('A', 1000); Tx.add({ type: 'expense', title: 'e', amount: 500, date: today, accountId: a }); const id = S().transactions[0].id; Tx.update(id, { type: 'expense', title: 'edited', amount: 500, date: today, accountId: a }); assert.equal(bal(0), 500); });
T('کنترل مرکزی دفتر: ابطال درآمدی که هزینه بعدی را بی‌پشتوانه می‌کند rollback می‌شود', () => { const a = acct('A', 0); Tx.add({ type: 'income', title: 'i', amount: 500, date: '2026-01-01', accountId: a }); Tx.add({ type: 'expense', title: 'e', amount: 500, date: '2026-01-02', accountId: a }); const id = S().transactions[0].id; const before = JSON.stringify(S()); assert.throws(() => Tx.voidTx(id, 'test'), /منفی‌شدن موجودی/); assert.equal(JSON.stringify(S()), before); });
T('حذف سخت تراکنش ممنوع و ابطال سرمایه مجاز است', () => { const a = acct('A', 1000); Capital.record('initial', 500, a, today); const id = S().transactions[0].id; assert.throws(() => Tx.remove(id), /حذف سخت/); Tx.voidTx(id, 'اصلاح'); assert.ok(S().transactions[0].voidedAt); });
T('پیش‌پرداخت بدون حساب رد می‌شود و با حذف قرارداد ابطال نرم می‌شود', () => { const a = acct('A', 1000); assert.throws(() => Inst.create({ title: 'x', total: 1000, prepay: 100, count: 1, amount: 900, startDate: today, firstDue: today, period: 'monthly', direction: 'receive' }), /انتخاب حساب/); const c = Inst.build({ title: 'x', total: 1000, prepay: 100, count: 1, amount: 900, startDate: today, firstDue: today, period: 'monthly', direction: 'receive' }); DB.commit(s => { s.contracts.push(c); s.transactions.push({ id: DB.uid(), type: 'installment_in', title: 'pre', amount: 100, date: today, accountId: a, prepayOf: c.id }); }); Inst.remove(c.id); assert.ok(S().transactions[0].voidedAt); });


T('دو نمونه DB با localStorage مشترک: تب stale داده تب دیگر را بازخوانی می‌کند', () => { const shared = { value: null, getItem() { return this.value; }, setItem(k,v) { this.value = v; }, removeItem() { this.value = null; } }; const source = fs.readFileSync(path.join(__dirname, '../js/database.js'), 'utf8') + ';DB'; const make = () => vm.runInNewContext(source, { localStorage: shared, console, Date, Math, JSON, Set, Error }); const A = make(), B = make(); A.commit(s => s.accounts.push({ id: 'a1', name: 'A', type: 'bank', opening: 0 })); assert.throws(() => B.commit(s => s.accounts.push({ id: 'b1', name: 'B', type: 'bank', opening: 0 })), /تب دیگری/); assert.equal(B.get().accounts[0].name, 'A'); assert.equal(JSON.parse(shared.value).accounts.length, 1); });
T('داده JSON خراب در شروع قفل می‌شود و نسخه خام حفظ می‌شود', () => { const raw = '{broken-json'; const store = { getItem() { return raw; }, setItem(k,v) { this.saved = v; }, removeItem() {} }; const source = fs.readFileSync(path.join(__dirname, '../js/database.js'), 'utf8') + ';DB'; const isolated = vm.runInNewContext(source, { localStorage: store, console, Date, Math, JSON, Set, Error }); assert.equal(isolated.downloadCorruptRaw(), raw); assert.equal(isolated.recoveryInfo().writeLocked, true); assert.throws(() => isolated.commit(() => {}), /قفل شده/); assert.equal(store.saved, raw); });


T('بازیابی پشتیبان از حالت قفل داده خراب را جایگزین و نسخه خام را نگه می‌دارد', () => { const raw = '{broken'; const store = { value: raw, getItem() { return this.value; }, setItem(k,v) { if (k === 'capital-manager-v1') this.value = v; else this.rawCopy = v; }, removeItem(k) { if (k === 'capital-manager-v1') this.value = null; } }; const source = fs.readFileSync(path.join(__dirname, '../js/database.js'), 'utf8') + ';DB'; const isolated = vm.runInNewContext(source, { localStorage: store, console, Date, Math, JSON, Set, Error }); const backup = isolated.empty(); backup.accounts.push({ id: 'a1', name: 'Recovered', type: 'bank', opening: 25 }); isolated.recover(backup); assert.equal(isolated.get().accounts[0].name, 'Recovered'); assert.ok(store.rawCopy === raw); assert.equal(isolated.recoveryInfo().writeLocked, false); });
T('بازیابی اتمیک است: اگر نوشتن نسخه جدید شکست بخورد کلید فعال قبلی حذف نمی‌شود', () => { const raw = '{broken'; let active = raw; const store = { getItem() { return active; }, setItem(k,v) { if (k === 'capital-manager-v1') throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' }); this.rawCopy = v; }, removeItem() { throw new Error('نباید removeItem فراخوانی شود'); } }; const source = fs.readFileSync(path.join(__dirname, '../js/database.js'), 'utf8') + ';DB'; const isolated = vm.runInNewContext(source, { localStorage: store, console, Date, Math, JSON, Set, Error }); const backup = isolated.empty(); backup.accounts.push({ id: 'a2', name: 'Recovered', type: 'bank', opening: 25 }); assert.throws(() => isolated.recover(backup), /quota/); assert.equal(active, raw); assert.equal(isolated.recoveryInfo().writeLocked, true); assert.equal(store.rawCopy, raw); });


T('ارزش خالص دارایی نقدی تکراری را نمی‌شمارد و پرداخت آینده را رد می‌کند', () => { const a = acct('A', 1000); Capital.addAsset('cash mirror', 'cash', 1000, 1000, today, ''); Capital.addAsset('gold', 'gold', 400, 500, today, ''); assert.equal(Capital.summary().netWorth, 1500); Debts.add('pay', 'Vendor', 500, '', ''); const d = S().debts[0]; assert.throws(() => Debts.pay(d.id, 100, a, Calc.addDays(today, 3)), /تاریخ آینده/); assert.equal(Debts.rem(d), 500); });


T('Tx.add و Tx.update فقط فیلدهای مجاز را می‌پذیرند', () => { const a = acct('A', 100); Tx.add({ type: 'income', title: 'safe', amount: 10, date: today, accountId: a, id: 'forced', voidedAt: today, createdAt: 'fake' }); const tx = S().transactions[0]; assert.notEqual(tx.id, 'forced'); assert.equal(tx.voidedAt, undefined); assert.notEqual(tx.createdAt, 'fake'); const id = tx.id; Tx.update(id, { type: 'income', title: 'updated', amount: 10, date: today, accountId: a, id: 'other', voidedAt: today }); assert.equal(tx.id, id); assert.equal(tx.voidedAt, undefined); });
T('اعتبارسنجی رکوردهای تو در توی خراب را بدون crash گزارش می‌کند', () => { const x = DB.empty(); x.contracts = [{ id: 'c1', total: 1, direction: 'bad', period: 'bad', installments: [null] }]; x.debts = [null]; assert.doesNotThrow(() => DB.validate(x)); assert.ok(DB.validate(x).length > 0); });
T('اعتبارسنجی پشتیبان انتقال بدون مقصد، مقصد هم‌حساب و شناسه تکراری را رد می‌کند', () => { const x = DB.empty(); x.accounts.push({ id: 'a1', name: 'A', type: 'bank', opening: 100 }, { id: 'a2', name: 'B', type: 'bank', opening: 0 }); const base = { id: 'tx1', type: 'transfer', title: 'T', amount: 10, date: today, accountId: 'a1' }; x.transactions.push({ ...base }); assert.ok(DB.validate(x, { strict: true }).some(e => e.includes('مقصد'))); x.transactions = [{ ...base, toAccountId: 'a1' }]; assert.ok(DB.validate(x, { strict: true }).some(e => e.includes('مقصد'))); x.transactions = [{ ...base, id: 'a1', toAccountId: 'a2' }]; assert.ok(DB.validate(x, { strict: true }).some(e => e.includes('شناسه حساب و تراکنش'))); });
T('پشتیبان تنظیمات اضافه‌برداشت غیر بولی و نوع دارایی ناشناخته را رد می‌کند', () => { const x = DB.empty(); x.settings.allowOverdraft = 'false'; assert.ok(DB.validate(x, { strict: true }).some(e => e.includes('اضافه‌برداشت'))); assert.throws(() => DB.replace(x), /اضافه‌برداشت/); x.settings.allowOverdraft = false; x.assets.push({ id: 'asset1', title: 'bad', type: 'script', initial: 1, current: 1 }); assert.ok(DB.validate(x, { strict: true }).some(e => e.includes('نوع دارایی'))); });
T('بارگذاری تنظیمات قدیمی/خراب، اجازه اضافه‌برداشت را به false محدود می‌کند', () => { const seed = DB.empty(); seed.settings.allowOverdraft = 'false'; seed.settings.unit = '<img src=x>'; const store = { value: JSON.stringify(seed), getItem() { return this.value; }, setItem(k,v) { this.value = v; }, removeItem() {} }; const source = fs.readFileSync(path.join(__dirname, '../js/database.js'), 'utf8') + ';DB'; const isolated = vm.runInNewContext(source, { localStorage: store, console, Date, Math, JSON, Set, Error }); assert.equal(isolated.get().settings.allowOverdraft, false); assert.equal(isolated.get().settings.unit, 'تومان'); });
T('revision غیرصحیح/بزرگ در پشتیبان رد و در normalize امن‌سازی می‌شود', () => { const x = DB.empty(); x.rev = Number.MAX_SAFE_INTEGER + 1; assert.ok(DB.validate(x, { strict: true }).some(e => e.includes('بازبینی'))); const isolated = vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/database.js'), 'utf8') + ';DB', { localStorage: { getItem() { return JSON.stringify(x); }, setItem() {}, removeItem() {} }, console, Date, Math, JSON, Set, Error }); assert.equal(isolated.get().rev, 0); });

T('بارگذاری localStorage رکورد ناسازگار را قرنطینه و رکورد سالم را نگه می‌دارد', () => {
  const seed = DB.empty();
  seed.accounts.push({ id: 'accok', name: 'سالم', type: 'bank', opening: 20 });
  seed.transactions.push({ id: 'txbad', type: 'expense', amount: '20', date: '2026-02-31', accountId: 'accok' });
  seed.transactions.push({ id: 'txok', type: 'income', amount: 5, date: today, accountId: 'accok' });
  const store = { value: JSON.stringify(seed), getItem() { return this.value; }, setItem(k,v) { this.value = v; }, removeItem() {} };
  const source = fs.readFileSync(path.join(__dirname, '../js/database.js'), 'utf8') + ';DB';
  const isolated = vm.runInNewContext(source, { localStorage: store, console, Date, Math, JSON, Set, Error });
  assert.equal(isolated.get().transactions.length, 1);
  assert.equal(isolated.get().transactions[0].id, 'txok');
  assert.equal(isolated.get().quarantine.length, 1);
  assert.equal(isolated.get().quarantine[0].record.id, 'txbad');
});

T('قرنطینه رکورد خراب بدون حذف رکوردهای سالم', () => {
  const x = DB.empty();
  x.accounts.push({ id: 'good1', name: 'سالم', type: 'bank', opening: 100 });
  x.transactions.push({ id: 'bad1', type: 'expense', amount: 'صد', date: '2026-99-99', accountId: 'missing' });
  x.transactions.push({ id: 'good2', type: 'income', amount: 10, date: today, accountId: 'good1' });
  const fixed = DB.quarantineInvalidRecords(x);
  assert.equal(fixed.transactions.length, 1);
  assert.equal(fixed.transactions[0].id, 'good2');
  assert.equal(fixed.quarantine.length, 1);
  assert.equal(fixed.quarantine[0].record.id, 'bad1');
  assert.ok(fixed.quarantine[0].reason);
  assert.equal(x.transactions.length, 2);
});
T('CSP بدون unsafe-inline و حذف event handler اجرایی از HTML/JS', () => {
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '../js/app.js'), 'utf8');
  assert.ok(/script-src 'self'/.test(html));
  assert.ok(!/script-src[^;]*unsafe-inline/.test(html));
  assert.ok(!/\bon(?:click|submit|change)=/.test(html + app));
  assert.ok(!app.includes('dispatchLegacy') && app.includes('const ACTIONS ='));
});

T('اجازه اضافه‌برداشت کنترل سرریز دفتر کل را غیرفعال نمی‌کند', () => {
  DB.commit(s => { s.settings.allowOverdraft = true; });
  const a = acct('حداکثر با اضافه‌برداشت', Number.MAX_SAFE_INTEGER);
  const before = JSON.stringify(S());
  assert.throws(() => Tx.add({ type: 'income', title: 'overflow with overdraft', amount: 1, date: today, accountId: a }), /محدوده عدد صحیح امن/);
  assert.equal(JSON.stringify(S()), before);
});
T('موجودی بازسازی‌شده نیز سرریز عدد صحیح امن را گزارش می‌کند', () => {
  const a = acct('حساب امن', 0);
  S().transactions.push({ id: 'manualone', type: 'income', title: 'a', amount: Number.MAX_SAFE_INTEGER, date: today, accountId: a });
  S().transactions.push({ id: 'manualtwo', type: 'income', title: 'b', amount: 1, date: today, accountId: a });
  assert.throws(() => Accounts.balance(S().accounts[0]), /محدوده عدد صحیح امن/);
});
T('خروجی CSV در برابر فرمول با فاصله، تب و خط جدید محافظت می‌شود', () => {
  for (const value of ['=1+1', '  =1+1', '\t=1+1', '\r@SUM(A1:A2)', '\n+cmd']) {
    assert.ok(Backup.safeCsvCell(value).startsWith('\"\''), JSON.stringify(value));
    assert.ok(Rep.safeCsvCell(value).startsWith('\"\''), JSON.stringify(value));
  }
  assert.ok(Backup.safeCsvCell('عنوان عادی').startsWith('\"عنوان'));
});
T('خروجی HTML شبه Excel فرمول‌های آغازشده پس از نویسه کنترلی را خنثی می‌کند', () => {
  const html = Rep.xls({ cols: ['عنوان'], rows: [['\t=1+1']] });
  assert.ok(html.includes("'\t=1+1") || html.includes("&#39;\t=1+1"));
  assert.ok(!html.includes('<td>\t=1+1</td>'));
});

(async () => {
  try {
    const shared = { value: null, getItem() { return this.value; }, setItem(k, v) { this.value = v; }, removeItem() { this.value = null; } };
    const source = fs.readFileSync(path.join(__dirname, '../js/database.js'), 'utf8') + ';DB';
    let requested = '';
    const ctx = { localStorage: shared, console, Date, Math, JSON, Set, Error,
      navigator: { locks: { request: async (name, options, cb) => { requested = name + ':' + options.mode; return cb(); } } } };
    const lockedDB = vm.runInNewContext(source, ctx);
    await lockedDB.commitWithLock(s => { s.settings.name = 'serialized'; });
    assert.equal(requested, 'capital-manager-v1:commit:exclusive');
    assert.equal(lockedDB.get().settings.name, 'serialized');
    pass++; console.log('PASS مسیر commit با Web Locks در صورت پشتیبانی');
    const sharedStore = { value: null, getItem() { return this.value; }, setItem(k,v) { this.value = v; }, removeItem() { this.value = null; } };
    const queues = new Map();
    const locks = { request: async (name, options, cb) => { const prior = queues.get(name) || Promise.resolve(); let release; const gate = new Promise(r => release = r); queues.set(name, prior.then(() => gate)); await prior; try { return await cb(); } finally { release(); } } };
    const make = () => vm.runInNewContext(source + ';DB', { localStorage: sharedStore, console, Date, Math, JSON, Set, Error, navigator: { locks } });
    const tabA = make(), tabB = make();
    const results = await Promise.allSettled([
      tabA.commitWithLock(s => s.accounts.push({ id: 'tabA', name: 'A', type: 'bank', opening: 0 })),
      tabB.commitWithLock(s => s.accounts.push({ id: 'tabB', name: 'B', type: 'bank', opening: 0 }))
    ]);
    assert.equal(results.filter(x => x.status === 'fulfilled').length, 1);
    assert.equal(JSON.parse(sharedStore.value).accounts.length, 1);
    pass++; console.log('PASS رقابت هم‌زمان دو نمونه با Web Locks بدون overwrite خاموش');

    // تست مسیر واقعی ماژول‌ها: Accounts.add و Tx.add باید قفل را درخواست کنند.
    const moduleSource = ['calculations','database','accounts','transactions'].map(f => fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8')).join('\n') + ';({DB,Accounts,Tx,Calc})';
    const lockedStore = { value: null, getItem() { return this.value; }, setItem(k,v) { this.value = v; }, removeItem() { this.value = null; } };
    const acquired = [];
    const moduleLocks = { request: async (name, options, cb) => { acquired.push([name, options.mode]); await Promise.resolve(); return cb(); } };
    const appModules = vm.runInNewContext(moduleSource, { localStorage: lockedStore, console, Date, Math, JSON, Set, Error, navigator: { locks: moduleLocks } });
    await appModules.Accounts.add('قفل واقعی', 'bank', 100, false);
    const accountId = appModules.DB.get().accounts[0].id;
    await appModules.Tx.add({ type: 'income', title: 'تست مسیر قفل', amount: 10, date: appModules.Calc.todayIso(), accountId, category: '', ref: '' });
    assert.equal(acquired.length, 2);
    assert.ok(acquired.every(x => x[0] === 'capital-manager-v1:commit' && x[1] === 'exclusive'));
    assert.equal(JSON.parse(lockedStore.value).transactions.length, 1);
    pass++; console.log('PASS API واقعی حساب و تراکنش از قفل Web Locks عبور می‌کند');

    const sourceFiles = ['accounts','transactions','installments','debts','capital','categories','calendar','backup','app'].map(f => fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8'));
    assert.ok(sourceFiles.every(x => !/\bDB\.commit\s*\(/.test(x)), 'مسیر commit مستقیم در ماژول برنامه باقی مانده است');
    assert.ok(sourceFiles.every(x => !/\bDB\.commitWithLock\s*\(/.test(x) || /DB\.commitWithLock/.test(x)));
    pass++; console.log('PASS تمام مسیرهای نوشتن برنامه از API قفل‌دار عبور می‌کنند');
  } catch (e) { fail++; console.log('FAIL مسیر commit با Web Locks در صورت پشتیبانی -', e.message); }
  console.log(`\nنتیجه: ${pass} موفق، ${fail} ناموفق`); process.exit(fail ? 1 : 0);
})();
