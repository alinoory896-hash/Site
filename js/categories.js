/* دسته‌بندی‌های مالی قابل تنظیم (پیش‌فرض‌ها از الزامات پروژه) */
const Cats = (() => {
  const D = { income: ['درآمد حاصل از قراردادها', 'سود سرمایه‌گذاری', 'سود اقساط', 'درآمد خدمات', 'درآمد فروش', 'درآمد متفرقه'], expense: ['هزینه‌های جاری', 'هزینه‌های اداری', 'هزینه‌های پرسنلی', 'هزینه‌های سرمایه‌گذاری', 'هزینه‌های قراردادها', 'کارمزد بانکی', 'جریمه‌ها', 'سایر هزینه‌ها'] };
  const checkKind = k => { if (!['income', 'expense'].includes(k)) throw new Error('نوع دسته‌بندی نامعتبر است'); };
  const get = k => (DB.get().settings.categories || {})[k] || D[k];
  const set = (k, list, auditAction, auditDetail) => DB.commitWithLock(s => {
    s.settings.categories = s.settings.categories || {};
    s.settings.categories[k] = list;
    if (auditAction && DB.pushAudit) DB.pushAudit(s, auditAction, auditDetail);
  });
  function add(k, name) {
    checkKind(k);
    name = Calc.trimLimit(name, 80);
    if (!name) throw new Error('نام دسته الزامی است');
    if (get(k).some(x => Calc.normText(x) === Calc.normText(name))) throw new Error('این دسته قبلاً وجود دارد');
    return set(k, [...get(k), name], 'cat_add', k + ': ' + name);
  }
  const remove = (k, name) => {
    checkKind(k);
    return set(k, get(k).filter(x => x !== name), 'cat_del', k + ': ' + name);
  };
  return { get, add, remove };
})();
