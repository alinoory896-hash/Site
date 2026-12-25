/* ماژول ES مستقل برای ثوابت و اعتبارسنجی‌های پایه schema */
export const SCHEMA_VERSION = 3;
export const IN_TYPES = ['deposit', 'income', 'installment_in', 'capital_in', 'recv_in'];
export const OUT_TYPES = ['withdraw', 'expense', 'installment_out', 'capital_out', 'pay_out'];
export const ALL_TX_TYPES = [...IN_TYPES, ...OUT_TYPES, 'transfer'];

export function idOk(id) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id);
}

export function validIso(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const y = Number(s.slice(0, 4));
  const m = Number(s.slice(5, 7));
  const d = Number(s.slice(8, 10));
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
