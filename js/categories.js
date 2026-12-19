/* دسته‌بندی‌های مالی قابل تنظیم (پیش‌فرض‌ها از الزامات پروژه) */
const Cats = (() => {
  const D = { income: ['درآمد حاصل از قراردادها', 'سود سرمایه‌گذاری', 'سود اقساط', 'درآمد خدمات', 'درآمد فروش', 'درآمد متفرقه'], expense: ['هزینه‌های جاری', 'هزینه‌های اداری', 'هزینه‌های پرسنلی', 'هزینه‌های سرمایه‌گذاری', 'هزینه‌های قراردادها', 'کارمزد بانکی', 'جریمه‌ها', 'سایر هزینه‌ها'] };
  const get = k => (DB.get().settings.categories || {})[k] || D[k];
  const set = (k, list) => DB.commitWithLock(s => { s.settings.categories = s.settings.categories || {}; s.settings.categories[k] = list; });
  function add(k, name) { name = name.trim(); if (!name) throw new Error('نام دسته الزامی است'); if (get(k).includes(name)) throw new Error('این دسته قبلاً وجود دارد'); return set(k, [...get(k), name]); }
  const remove = (k, name) => set(k, get(k).filter(x => x !== name)); // تراکنش‌های قبلی متن دسته خود را نگه می‌دارند
  return { get, add, remove };
})();
