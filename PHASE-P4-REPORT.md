# گزارش فاز P4 — اصلاحات جامع درستی مالی، یکپارچگی داده، دسترس‌پذیری و امنیت

این گزارش خلاصه دقیق تغییرات انجام‌شده روی پروژه **Capital Manager | مدیریت سرمایه** در فاز P4 (Schema نسخه ۳) است.

## قواعد غیرقابل‌تغییر رعایت‌شده
1. هیچ فریم‌ورک یا bundler اضافه نشد؛ همان ماژول‌های کلاسیک و همان ترتیب بارگذاری اسکریپت‌ها حفظ شد.
2. همه مبالغ عدد صحیح امن (`Number.isSafeInteger`) هستند و هیچ اعشاری وارد دفتر کل نمی‌شود.
3. توابع تبدیل تاریخ شمسی در `js/calculations.js` (`toJalali`، `toGregorian`، `monthDaysJ`، `isValidJ`، `jToIso`) بدون تغییر باقی ماندند.
4. CSP سخت‌گیرانه‌تر شد (`style-src 'self'` و `script-src 'self'` بدون `'unsafe-inline'`).
5. نسخه schema به **۳** ارتقا یافت و `DB.migrate()` از نسخه ۱ ← ۲ ← ۳ پشتیبانی می‌کند.
6. همه نوشتن‌های برنامه از `DB.commitWithLock()` عبور می‌کنند (از جمله `DB.log`).
7. پیش از رفع باگ‌های P0، تست‌های شکست‌خورنده در `tests/p4-regression.js` نوشته و اجرا شد (۰ موفق، ۹ ناموفق)، سپس رفع و سبز شد (۱۷ موفق، ۰ ناموفق).

---

## تصمیم‌های حسابداری و توجیه آن‌ها

### P0-3: معنای دقیق پیش‌پرداخت ابطال‌شده
- **گزینه‌های بررسی‌شده:**
  1. ابطال پیش‌پرداخت فقط تراکنش نقدی را باطل کند و قرارداد دست‌نخورده بماند (رفتار قبلی — باعث می‌شد ارزش خالص به‌اندازه پیش‌پرداخت ناپدید شود).
  2. ابطال پیش‌پرداخت `prepayRegistered = false` کند، مبلغ آن را به مانده مطالبه/بدهی قرارداد اضافه کند و از سود تحقق‌یافته کم کند.
- **انتخاب:** گزینه ۲.
- **توجیه:** وقتی پول پیش‌پرداخت از نقد خارج (یا برگردانده) می‌شود، تعهد/مطالبه طرف قرارداد هنوز برقرار است؛ بنابراین انتقال مبلغ از بخش نقد به مانده قرارداد باعث می‌شود **ارزش خالص تغییر کاذب نکند** و سود تحقق‌یافته فقط روی مبالغ وصول‌شدهٔ واقعی محاسبه شود.

### P0-8: رفتار حساب نوع `credit` و کنترل کف موجودی
- حساب‌های نوع `credit` (خط اعتباری/بدهی) مجازند بدون فعال‌کردن `allowOverdraft` موجودی منفی داشته باشند، ولی همچنان تحت کنترل `Number.isSafeInteger` هستند.
- کنترل کف موجودی روی **مانده پایان روز** انجام می‌شود و فقط **نقض‌های جدید** نسبت به snapshot قبلی مسدود می‌شوند؛ بنابراین تاریخچه منفی قدیمی مانع خاموش‌کردن `allowOverdraft` یا اصلاحات غیرمرتبط نمی‌شود.

---

## فهرست تغییرات به تفکیک فایل

| فایل | تغییرات اصلی |
|---|---|
| `js/calculations.js` | افزودن ابزارهای مشترک `IN_TYPES`, `OUT_TYPES`, `ALL_TX_TYPES`, `esc`, `normText`, `activeTx`, `trimLimit`, `safeCsvCell` (اعداد واقعی عدد می‌مانند — P0-1)، `safeXlsCell`, `fnv1a` (checksum). توابع تبدیل تاریخ شمسی دست‌نخورده ماندند. |
| `js/database.js` | ارتقا به Schema v3، شمارنده `seq` یکنواخت برای تراکنش‌ها (P0-8)، `migrate()` v1→v2→v3 با پیش‌فرض اقساط (`penalty:0, discount:0, cancelled:false, payments:[]` — P0-5)، ثبات ارجاعی پیش از commit (P0-2)، کنترل کف پایان روز + مقایسه با snapshot قبلی + معافیت حساب `credit` (P0-8)، به‌روزرسانی درجا در `checkRemote()` با migrate/quarantine/normalize (P1-1)، هدایت `DB.log` از `commitWithLock` (P1-2)، `storageStats()` برای هشدار ظرفیت ۷۰٪ (P1-8)، `saveAutoSnapshot` در localStorage (P1-6)، اعتبارسنجی `lastBackupAt` و `quarantine`. |
| `js/accounts.js` | منع حذف حساب دارای هرگونه تراکنش حتی ابطال‌شده (P0-2)، افزودن `archive()` و `rename()`، بررسی نام تکراری، کش موجودی مبتنی بر `cacheEpoch` (P1-8)، پشتیبانی از همه ۵ نوع حساب و معافیت `credit` از `assertCanDebit`. |
| `js/transactions.js` | تخصیص `seq`، trim و سقف طول `title/category/ref`، ثبت `updatedAt` و audit trail در `Tx.update` و `Tx.voidTx` (P1-3)، مرتب‌سازی `(date, seq, id)` و استفاده از `Calc.activeTx`. |
| `js/installments.js` | اصلاح `voidPrepay` (`prepayRegistered=false` و بازگشت مبلغ به `remaining` — P0-3)، مشتق‌سازی `contractStatus(c)` از اقساط (P0-6)، اعتبارسنجی صریح `Number.isSafeInteger(discount)` در `settle` (P0-5)، خطای فارسی روشن در `setDue/cancelInst`، توزیع پرداخت چندقسطی بر اساس قدیمی‌ترین سررسید (`due, n`)، کنترل `date >= startDate`، و fallback بدون BigInt در `realized()` (P1-4). |
| `js/debts.js` | گزینه اختیاری `cashOpts = { accountId, date }` برای ثبت اتمیک حرکت نقدی همزمان (P0-9)، audit trail و `updatedAt` در `Debts.update` (P1-3)، اصلاح `alerts(0)` (P2-9). |
| `js/capital.js` | نادیده‌گرفتن تراکنش ابطال‌شده در بررسی «سرمایه اولیه» (P0-4)، افزودن `seq`، مستندسازی مستثنی‌بودن `cash/bank` در دارایی‌ها. |
| `js/reports.js` | حذف پرداخت‌های ابطال‌شده در `instRows(payMode)` (P0-7)، استفاده از `Calc.safeCsvCell`، `Calc.safeXlsCell` و `Calc.normText` (P0-1، P3-1)، تفکیک عنوان «سود/زیان عملیاتی». |
| `js/backup.js` | استفاده از `Calc.safeCsvCell` مشترک، ثبت `settings.lastBackupAt` پس از export JSON موفق (P1-6)، checksum FNV-1a و سقف ۱۰ مگابایت، ذخیره autosnap در localStorage، رمزنگاری اختیاری AES-GCM با Web Crypto (P3-5)، `exportQuarantine()` (P1-5)، ایمن‌سازی `clearDemo` و افزودن تراکنش پیش‌پرداخت دمو (P1-7). |
| `js/charts.js` | حذف تراکنش‌های ابطال‌شده در `expenseShare` و `capitalSeries` (P0-7)، تبدیل دونات به SVG بدون inline style (P2-12). |
| `js/calendar.js` | استفاده از `Calc.monthDaysJ`، `Inst.contractStatus(c)` و تخصیص `seq`. |
| `js/notifications.js` | بازاستفاده از `Accounts.balanceAt` (P3-1). |
| `js/dashboard.js` | استفاده از `Calc.activeTx` و نمایش مجزای `realizedProfit` در کنار سود عملیاتی (P3-2). |
| `js/search.js` | استفاده از `Calc.normText` و برچسب `(بایگانی)` برای حساب‌های بایگانی‌شده. |
| `js/ui.js` | باز کردن انتخابگر تاریخ با Enter/Space (P2-1)، شمارنده قفل اسکرول `lockCount` (P2-2)، محدودکردن `MutationObserver` ارقام فارسی (P2-8)، حذف inline styleها و export کردن `trapFocus`. |
| `js/app.js` | حذف کامل `dispatchLegacy`/`LEGACY_METHODS`/`window.*` و جایگزینی با نگاشت صریح `ACTIONS`/`SUBMITS`/`CHANGES` (P2-7)، حذف inline styleها و نمودار میله‌ای SVG (P2-12)، `quickMenu` با نقش dialog/focus trap/Escape/scroll lock (P2-3)، خانه‌های تقویم به‌صورت `<button>` با `aria-label`/`aria-pressed` (P2-4)، انتقال فوکوس به عنوان صفحه، حفظ فرم در به‌روزرسانی remote، حذف toast جانبی از `reportsPage` (P2-6)، همسان‌سازی بازه‌های `saveSet` با `validate` و `alertDays ?? 7` و انتقال تم به کلید `capital-manager-theme` (P2-9)، فرم کامل ۵ نوع حساب + تغییر نام + بایگانی (P2-10)، بنر به‌روزرسانی SW و `window.onerror` بدون فروبردن خطا (P2-11)، `history.pushState` (P3-3)، نام‌گذاری شفاف «جدول HTML (.xls)» (P3-4)، قفل اختیاری PIN با PBKDF2-SHA256 (P3-5)، مدیریت قرنطینه و نوار مصرف حافظه `<progress>` (P1-5، P1-8). |
| `css/style.css` | افزودن کلاس‌های جایگزین inline style برای `style-src 'self'`. |
| `index.html` | حذف `'unsafe-inline'` از `style-src`، حذف `<h1>` تکراری، حذف `aria-live` از `#view`، لینک به آیکن‌های PNG، `id="themeColorMeta"`. |
| `manifest.json` | آیکن‌های واقعی PNG (`192`, `512`, `maskable 512`) با `purpose` مجزا. |
| `sw.js` | نسخه `v3`، شامل آیکن‌های PNG، استراتژی `stale-while-revalidate` برای دارایی‌های ثابت. |
| `icons/*.png` | ۴ آیکن PNG واقعی (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`). |

---

## تست‌های اضافه‌شده و نتایج اجرا

| مجموعه تست | دستور | نتیجه |
|---|---|---|
| تست‌های هسته (۶۳ تست) | `node tests/run-tests.js` | **63 موفق، 0 ناموفق** |
| تست‌های P2 و SW (۱۲ تست) | `node tests/p2-tests.js` | **12 موفق، 0 ناموفق** |
| تست‌های رگرسیون P4 + P1 + fuzz (۱۷ تست) | `node tests/p4-regression.js` | **17 موفق، 0 ناموفق** |
| بنچمارک ۲۰٬۰۰۰ تراکنش | `node tests/bench-20k.js` | **اجرا شد (موفق)** |
| تست E2E مرورگر و axe-core | `tests/e2e/app.spec.js` | **تست‌نشده** (در این محیط مرورگر/Playwright نصب نیست) |

### نتایج بنچمارک ۲۰٬۰۰۰ تراکنش (`node tests/bench-20k.js`)
- زمان بارگذاری و اعتبارسنجی (`DB.replace`): **341 ms**
- محاسبه موجودی سرد (Cold): **12 ms**
- محاسبه موجودی با کش (Cached): **4 ms**
- گزارش سود و زیان (`Rep.run('pl', {})`): **11 ms**
- آمار داشبورد (`Dash.stats()`): **24 ms**
- مصرف تخمینی حافظه (`localStorage` UTF-16): **6.36 MB** (`nearLimit: true` در سقف ۵ مگابایت — تأیید نیاز به مهاجرت به IndexedDB برای حجم‌های بالای ~۱۵ هزار تراکنش).

---

## موارد باز و «تست‌نشده» (صادقانه)
1. **تست E2E مرورگر (Playwright) و ممیزی axe-core:** فایل `tests/e2e/app.spec.js` ایجاد شده ولی در این محیط بدون مرورگر **تست‌نشده** است.
2. **ثبت واقعی Service Worker، نصب PWA و تست دو تب واقعی در مرورگر:** در Node شبیه‌سازی شده ولی روی مرورگر واقعی/HTTPS **تست‌نشده** است.
3. **قفل PIN و پشتیبان رمزگذاری‌شده AES-GCM (Web Crypto):** کد آن با استاندارد Web Crypto API نوشته شده ولی اجرای تعاملی آن در مرورگر **تست‌نشده** است. همچنین چون کلید/هش در همان مرورگر نگهداری می‌شود، این قابلیت مانع دسترسی فرد دارای دسترسی کامل به سیستم/DevTools نیست.
4. **مهاجرت واقعی به IndexedDB:** مسیر و هشدار ظرفیت ۷۰٪ پیاده‌سازی شده، اما مهاجرت خودکار داده به IndexedDB هنوز پیاده‌سازی نشده است.
5. **خروجی XLSX باینری واقعی:** طبق گزینه مجاز P3-4، دکمه خروجی به‌صراحت «جدول HTML (.xls)» نام‌گذاری و دارای راهنمای هشدار است.
