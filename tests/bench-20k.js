/* بنچمارک ۲۰ هزار تراکنش — اجرا: node tests/bench-20k.js */
global.localStorage = { _d: {}, getItem(k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } };
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const src = ['calculations', 'database', 'accounts', 'transactions', 'installments', 'debts', 'capital', 'categories', 'calendar', 'notifications', 'reports', 'search', 'charts', 'ui', 'dashboard', 'backup']
  .map(f => fs.readFileSync(path.join(root, 'js', f + '.js'), 'utf8')).join('\n');
eval(src + ';Object.assign(global,{UI,Calc,DB,Accounts,Tx,Inst,Debts,Capital,Cats,Cal,Notif,Rep,Search,Charts,Dash,Backup});');

const N = 20000;
const today = Calc.todayIso();
const seed = DB.empty();
const accA = { id: 'acca1', name: 'بانک اصلی', type: 'bank', opening: 1000000000, archived: false };
const accB = { id: 'accb1', name: 'صندوق نقدی', type: 'cash', opening: 500000000, archived: false };
seed.accounts.push(accA, accB);
for (let i = 0; i < N; i++) {
  const day = Calc.addDays(today, -(i % 365));
  const type = i % 3 === 0 ? 'income' : i % 3 === 1 ? 'expense' : 'transfer';
  seed.transactions.push({
    id: 't' + i,
    seq: i + 1,
    type,
    title: 'تراکنش ' + i,
    amount: 1000 + (i % 5000),
    date: day,
    accountId: i % 2 === 0 ? accA.id : accB.id,
    toAccountId: type === 'transfer' ? (i % 2 === 0 ? accB.id : accA.id) : '',
    category: type === 'expense' ? 'جاری' : 'خدمات',
    ref: ''
  });
}
seed.seq = N;

const t0 = Date.now();
DB.replace(seed);
const tLoad = Date.now() - t0;

const t1 = Date.now();
const b1 = Accounts.balance(DB.get().accounts[0]);
const b2 = Accounts.balance(DB.get().accounts[1]);
const tBalCold = Date.now() - t1;

const t2 = Date.now();
const b1c = Accounts.balance(DB.get().accounts[0]);
const b2c = Accounts.balance(DB.get().accounts[1]);
const tBalCached = Date.now() - t2;

const t3 = Date.now();
const pl = Rep.run('pl', {});
const tReport = Date.now() - t3;

const t4 = Date.now();
const st = Dash.stats();
const tDash = Date.now() - t4;

const stats = DB.storageStats();
console.log(JSON.stringify({
  transactions: N,
  storageBytes: stats.bytes,
  storageMB: +(stats.bytes / (1024 * 1024)).toFixed(2),
  storagePctOf5MB: stats.pct,
  nearLimit: stats.nearLimit,
  loadAndValidateMs: tLoad,
  balanceColdMs: tBalCold,
  balanceCachedMs: tBalCached,
  reportPLMs: tReport,
  dashboardStatsMs: tDash,
  balancesMatch: b1 === b1c && b2 === b2c,
  plRows: pl.rows.length,
  netWorth: st.nw.netWorth
}, null, 2));
