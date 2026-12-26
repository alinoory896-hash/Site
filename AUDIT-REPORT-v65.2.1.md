# گزارش ممیزی و اصلاح فنی Capital Manager v65.2.1

**تاریخ:** ۲۶ دسامبر ۲۰۲۶  
**نسخهٔ مبنا:** Capital Manager v65.2.0 + `AUDIT-REPORT-v65.2.md`  
**نسخهٔ اصلاح‌شده:** 65.2.1  
**امتیاز ممیزی قبلی:** 79/100

## 1. خلاصهٔ اجرایی

دو نقص بحرانی گزارش قبلی در سورس اصلاح شدند. تم High Contrast اکنون در مسیر اعتبارسنجی/Backup/Restore معتبر است و تغییر تم دیگر دادهٔ مالی یا revision را commit نمی‌کند. چرخهٔ Vault نیز بازطراحی سخت‌گیرانه‌تری دارد: گذارهای روشن/خاموش با قفل مشترک commitهای مالی هماهنگ می‌شوند، داده پس از گرفتن قفل دوباره خوانده می‌شود، mirror و snapshotهای حساس IndexedDB رمزنگاری و read-back می‌شوند و شکست در پاک‌سازی/جایگزینی/تأیید، موفقیت اعلام نمی‌کند.

مجموعهٔ Node شامل ۲۴ suite با موفقیت اجرا شد. بنچمارک ۲۰هزار تراکنشی و سناریوی تکمیلی ۱۰۰هزار تراکنشی نیز بدون اختلاف مانده موفق شدند. بااین‌حال، اجرای Playwright E2E و axe در محیط حاضر کامل نشد، `npm audit` به‌دلیل نبود lockfile اجرا نشد و هدرهای میزبان واقعی قابل تأیید نبودند. ازاین‌رو نسخه از نظر اصلاحات کد و تست‌های Node بهتر شده، اما هنوز release approval کامل برای انتشار عمومی دریافت نمی‌کند.

## 2. تغییرات اعمال‌شده بر مبنای یافته‌های گزارش

### P1-01 — High Contrast و Backup/Restore

**وضعیت: اصلاح‌شده در کد و پوشش Node.**

- مقادیر تم معتبر در Schema شامل `light`، `dark` و `hc` شدند.
- قرارداد اعتبارسنجی تنظیمات به مسیر commit و strict validation اعمال شد.
- مسیر Backup/Restore از همان اعتبارسنجی استفاده می‌کند و round-trip واقعی در آزمون‌های Node پوشش داده شده است.
- تست‌های افزوده‌شده حالت HC، backup معتبر، restore، فایل checksum خراب و backup قدیمی بدون checksum را بررسی می‌کنند.

### P1-02 — plaintext باقی‌مانده در IndexedDB

**وضعیت: سخت‌سازی‌شده و آزمون خطا اضافه شده؛ اجرای مرورگر واقعی هنوز لازم است.**

- `storage-idb.js` قابلیت خواندن کلیدها و جایگزینی/حذف چند رکورد در یک transaction را اضافه کرد.
- هنگام فعال‌سازی Vault، رکورد اصلی و snapshotها/آرشیوهای حساس رمزنگاری شده و mirror با ciphertext جایگزین می‌شود.
- داده‌های snapshot قدیمی و آرشیویِ IDB نیز در فهرست مهاجرت قرار می‌گیرند؛ orphanها بررسی می‌شوند.
- پس از جایگزینی، read-back انجام می‌شود تا ciphertext بودن داده‌ها تأیید شود.
- شکست `set`، `remove`، transaction و read-back موجب اعلام موفقیت نمی‌شود؛ وضعیت fail-closed و قفل یکپارچگی در نظر گرفته شده است.
- unlock نیز قبل از آشکارکردن داده‌ها، mirror را بررسی و در صورت نیاز امن‌سازی می‌کند.
- مسیر خاموش‌کردن Vault تا پیش از تأیید mirror plaintext، کلید را پاک نمی‌کند؛ rollback تلاش می‌کند ciphertext را بازگرداند و اگر قابل اثبات نباشد، برنامه در حالت قفل امن می‌ماند.

**محدودیت:** آزمون‌های خطا در harness Node و storage mock تزریق شده‌اند؛ آزمون قطع ناگهانی مرورگر و IndexedDB واقعی روی دستگاه کاربر انجام نشده است.

### P2-03 — قفل چندتب Vault

**وضعیت: اصلاح‌شده در مسیر کد و آزمون قراردادی Node؛ E2E واقعی اجرا نشده.**

- API مشترک `withVaultLock` از همان نام Web Lock عملیات commit استفاده می‌کند.
- بعد از گرفتن قفل، revision و محتوای تازه دوباره خوانده و اعتبارسنجی می‌شوند تا snapshot قدیمی روی state جدید نوشته نشود.
- پیام `BroadcastChannel` تغییر وضعیت Vault را به تب‌های دیگر اطلاع می‌دهد؛ مسیر storage event نیز برای همگام‌سازی در دسترس است.
- نبود Web Locks در مسیر Vault به‌صورت fail-closed مدیریت می‌شود.

### P2-04 — جداسازی تنظیمات تم از دیتابیس

**وضعیت: اصلاح‌شده.**

- `THEME_KEY` در localStorage منبع حقیقت ترجیح تم است.
- مهاجرت یک‌باره از `settings.theme` قدیمی هنگام نبود کلید ترجیح انجام می‌شود.
- `toggleTheme` و `toggle-hc` دیگر DB commit انجام نمی‌دهند.
- آزمون بررسی می‌کند تغییر تم در منطق برنامه به `DB.commit` وابسته نباشد.

### P2-05 — تکمیل تست‌های E2E

**وضعیت: سناریوها اضافه/تفکیک شده‌اند؛ اجرا نشده‌اند.**

- عنوان تست‌های موجود دقیق‌تر شدند.
- سناریوهای جداگانه برای Backup/Restore با HC، Backup رمزگذاری‌شده، ساخت/پرداخت قرارداد، چرخه Vault، قفل چندتب، تم و header test server اضافه شدند.
- `node --check` برای فایل E2E موفق است.
- خود Playwright اجرا نشد: package محلی `@playwright/test` در محیط موجود نبود و فرمان موجود `playwright test` را به‌عنوان دستور معتبر نشناخت.

### P2-06 — lockfile و SCA در CI

**وضعیت: ناقص / مانع انتشار.**

- نسخهٔ مستقیم `@playwright/test` و `@axe-core/playwright` در `package.json` دقیق pin شده‌اند.
- `npm run test:security` و گام SCA در CI اضافه شده‌اند.
- بااین‌حال `package-lock.json` ساخته نشد. تلاش `npm install --package-lock-only` با خطای DNS یعنی `EAI_AGAIN` برای `registry.npmjs.org` شکست خورد.
- `npm ci` هنوز قابل استفاده نیست و workflow فعلاً از `npm install` استفاده می‌کند. این حالت در CI غیرقطعی بودن درخت dependencyهای انتقالی را کاملاً رفع نمی‌کند.
- اجرای محلی `npm run test:security` با خطای `ENOLOCK` متوقف شد؛ بنابراین هیچ ادعایی دربارهٔ نبود آسیب‌پذیری dependencyها مطرح نمی‌شود.

### P2-07 — هدرهای امنیتی

**وضعیت: test server و CSP سخت‌سازی شده؛ تأیید production باز است.**

- CSP در `index.html` محدودتر شد.
- پاسخ `tests/serve.js` هدرهای X-Content-Type-Options، X-Frame-Options، Referrer-Policy، Permissions-Policy و CSP شامل `frame-ancestors` می‌فرستد.
- پاسخ محلی با `curl -I`، کد `HTTP 200` و هدرهای فوق را برگرداند.
- فایل `_headers` موجود در سورس از قبل این هدرها را تعریف می‌کرد؛ چون تغییری در آن لازم نبود، دست‌نخورده باقی ماند.
- HSTS اضافه نشد؛ چون HTTPS/دامنهٔ استقرار تولید در این محیط ارائه نشده و فعال‌سازی اشتباه HSTS می‌تواند دسترسی را مختل کند.

### P3-08 — CSS و مرورگرهای قدیمی‌تر

**وضعیت: fallbackهای کد اضافه شده؛ ماتریس مرورگر واقعی انجام نشده.**

- `100vh` پیش از `100dvh` قرار گرفت.
- برای رنگ‌های مبتنی بر `color-mix()` fallback ثابت در نظر گرفته شد.
- استفادهٔ مستقیم از `:has()` در آن بخش با کلاس وضعیت DOM جایگزین شد.
- برای نبود `backdrop-filter` fallback تعریف شد.
- آزمون Node وجود این fallbackها را کنترل می‌کند.

### P3-09 — معماری و ESM

**وضعیت: مهاجرت گسترده عمداً انجام نشد.**

- ماژول‌بندی کامل `database.js`/`views.js`/`actions.js` و انتقال نقطهٔ ورود به ESM در این اصلاح انجام نشد؛ این کار فراتر از رفع نقص‌های بحرانی است و ریسک regression بالایی در برنامه‌ای با اسکریپت‌های classic و globalهای تثبیت‌شده دارد.
- مسیر ESM فعلی حذف یا به نسخهٔ موازی جدید تبدیل نشد. این مورد به‌عنوان اقدام معماری مرحله‌ای باقی می‌ماند.

## 3. فایل‌های تغییرکرده

### کد و پیکربندی برنامه

- `.github/workflows/ci.yml` — افزودن مرحلهٔ SCA/audit و توضیح محدودیت lockfile فعلی.
- `README.md` — نسخه، شیوهٔ اجرای تست‌ها و محدودیت‌های انتشار 65.2.1.
- `CHANGELOG.md` — ثبت تغییرات و محدودیت‌های نسخه.
- `index.html` — CSP محدودتر.
- `package.json` — نسخهٔ 65.2.1 و script امنیتی.
- `sw.js` — افزایش نسخهٔ cache به `v65.2.1`.
- `css/material3.css` — fallbackهای CSS.
- `js/actions.js` و `js/app.js` — انتقال تم به منبع مستقل بدون commit مالی.
- `js/boot.js` — orchestration چرخهٔ Vault، قفل، تأیید و fail-closed.
- `js/database.js` — schema، validation، قفل چندتب، backup/recovery mirror و مدیریت Vault.
- `js/storage-idb.js` — APIهای transaction و read-back برای چند رکورد.
- `js/ui.js` — کلاس وضعیت table-card برای جایگزینی `:has()`.

### تست و QA

- `tests/e2e/app.spec.js` — سناریوهای E2E افزوده و عنوان‌های اصلاح‌شده؛ اجرا نشده.
- `tests/serve.js` — headerهای امنیتی در پاسخ سرور تست.
- `tests/run-all.js` — افزودن suite جدید hardening.
- `tests/p25-v652-hardening.js` — ۱۶ آزمون جدید برای HC، Vault، IDB، Backup و CSS.
- فایل‌های تستی نسخه‌های قبلی که assertion نسخهٔ برنامه/کش را بررسی می‌کنند، به نسخهٔ 65.2.1 همگام شدند: `tests/lint-check.js`, `tests/p2-tests.js`, `tests/p5-audit-fixes.js`, `tests/p6-ui-ux.js`, `tests/p7-final-audit.js`, `tests/p8-features.js`, `tests/p10-idb-storage.js`, `tests/p12-v41-audit.js`, `tests/p13-v55-audit.js`, `tests/p15-v59-audit.js`, `tests/p16-v60-esm-idb.js`, `tests/p17-v61-audit.js`, `tests/p18-v62-audit.js`, `tests/p19-v63-audit.js`, `tests/p20-v64-tags.js`, `tests/p21-v65-audit.js`, `tests/p24-material3.js`.
- `docs/RELEASE-CHECKLIST-v65.2.1.md` — چک‌لیست تحویل/موارد باز.

فایل `_headers` تغییر نکرد؛ headerهای لازم از قبل در آن وجود داشتند. فایل‌های مالی/منطق تراکنش‌ها و ساختار کلی Schema مالی عمداً بازنویسی نشده‌اند.

## 4. خروجی واقعی تست‌ها

| فرمان / بررسی | نتیجه | جزئیات |
|---|---|---|
| `npm run check` | PASS | `SYNTAX_OK` |
| `npm run lint` | PASS | تمام invariantهای اختصاصی پروژه |
| `npm test` | PASS | 24/24 مجموعه؛ suite جدید 16/16 |
| `npm run test:bench` | PASS | 20,000 تراکنش؛ تطبیق مانده برقرار |
| بنچمارک تکمیلی 100,000 تراکنش | PASS | `balancesMatch: true` |
| HTTP test server | PASS محدود | 200 و هدرها در پاسخ محلی |
| `npm run test:e2e` | NOT RUN / BLOCKED | Playwright محلی موجود نبود؛ `playwright test` با `unknown command 'test'` متوقف شد |
| `npm run test:security` | NOT RUN / BLOCKED | `ENOLOCK` به‌دلیل نبود package-lock |
| ساخت lockfile | BLOCKED | `EAI_AGAIN` در DNS مربوط به npm registry |
| Chromium headless smoke | NOT CONFIRMED | باینری سیستم نصب بود، اما اجرای `--dump-dom` در مهلت محیط تکمیل نشد و خروجی DOM تولید نشد |
| axe، صفحه‌خوان، Safari/iOS، Android، Firefox، PWA واقعی | NOT RUN | ابزار/دستگاه/میزبان واقعی در دسترس نبود |

### داده‌های Performance

**20,000 تراکنش (اجرای نهایی):**

- اندازهٔ دادهٔ گزارش‌شده: 407,004 بایت، حدود 0.39MB
- بارگذاری و اعتبارسنجی: 1,028ms
- محاسبهٔ سرد مانده: 8ms؛ کش‌شده: 0ms در دقت گزارش
- گزارش سود و زیان: 63ms
- آمار داشبورد: 27ms
- `balancesMatch: true`

**100,000 تراکنش (اجرای تکمیلی قبلی در همین محیط):**

- اندازهٔ دادهٔ گزارش‌شده: 2,021,648 بایت، حدود 1.93MB
- بارگذاری و اعتبارسنجی: 5,535ms
- محاسبهٔ سرد مانده: 30ms؛ کش‌شده: 0ms در دقت گزارش
- گزارش سود و زیان: 373ms
- آمار داشبورد: 111ms
- `balancesMatch: true`

این‌ها سناریوهای مصنوعی Node در محیط فعلی هستند؛ اندازه‌گیری حافظهٔ heap مرورگر، عملکرد موبایل واقعی، network waterfall یا چندصد هزار تراکنش مرورگری محسوب نمی‌شوند.

## 5. امتیاز جدید

**امتیاز ارزیابی مجدد: 83/100 (موقت و مبتنی بر کد/تست‌های قابل اجرا).**

| حوزه | قبلی | جدید | توضیح |
|---|---:|---:|---|
| معماری و جداسازی مسئولیت‌ها | 82 | 82 | گذار Vault امن‌تر شد؛ refactor بزرگ ESM عمداً deferred است |
| منطق مالی و قواعد دامنه | 87 | 87 | مسیر محاسبات مالی دستکاری نشده؛ بنچمارک‌ها مانده‌ها را تطبیق دادند |
| تمامیت داده و Backup | 73 | 91 | HC round-trip و transitionهای Vault با rollback/read-back سخت‌سازی شدند |
| امنیت و حریم خصوصی | 80 | 86 | fail-closed و mirror encryption بهتر؛ audit dependency هنوز اجرا نشده |
| Performance | 88 | 89 | بنچمارک 20k و 100k موجود؛ داده‌ها فقط Node مصنوعی هستند |
| UI/UX و Design System | 84 | 84 | اصلاحات محدود و regression-safe؛ usability واقعی انجام نشده |
| Responsive | 75 | 78 | fallbackهای CSS اضافه شدند؛ دستگاه واقعی تأیید نشده |
| Accessibility | 70 | 70 | تست‌های axe موجود اما اجرا نشده‌اند؛ امتیاز بدون تغییر |
| Browser/PWA | 69 | 73 | fallbackها و header test server؛ ماتریس مرورگر و PWA واقعی باز است |
| QA و تست‌پذیری | 82 | 88 | Node suite 24/24 سبز؛ E2E هنوز اجرا نشده |

میانگین سادهٔ حوزه‌های فوق 83 است. افزایش چهار امتیازی نشانهٔ پیشرفت کد و coverage قابل‌اجراست، نه تضمین انطباق WCAG 2.2 AA یا certification امنیتی.

## 6. ریسک‌ها و کارهای باقی‌مانده

1. **مانع انتشار: lockfile/SCA** — lockfile ساخته نشد؛ npm audit اجرا نشد. ابتدا در محیط شبکه‌دار lockfile بسازید، آن را بازبینی و commit کنید، CI را به `npm ci` تغییر دهید و audit واقعی انجام دهید.
2. **تأیید مرورگر:** تست‌های Playwright نوشته شده‌اند اما اجرا نشده‌اند. اجرای E2E و axe در CI باید قبل از اعلام نسخهٔ release انجام شود.
3. **تأیید چندتب واقعی:** تست قفل قراردادی در Node وجود دارد؛ سناریوی چندتب واقعی Playwright به‌دلیل محدودیت محیط اجرا نشده است.
4. **Production headers:** تست محلی هدر دارد؛ میزبان نهایی باید جداگانه بررسی شود. HSTS صرفاً پس از HTTPS کامل.
5. **Accessibility/Responsive:** صفحه‌خوان، فوکوس دیالوگ، زوم 200٪، عرض 320px، landscape و safe-area فیزیکی تأیید نشده‌اند.
6. **PWA و قطع ناگهانی:** offline cold start، update، quota و kill ناگهانی مرورگر روی دستگاه واقعی تأیید نشده‌اند.
7. **ESM refactor:** برای جلوگیری از بازنویسی پرریسک در این نسخه انجام نشد؛ به‌صورت پروژهٔ مستقل مرحله‌ای پیشنهاد می‌شود.

## 7. نتیجه

نقص‌های P1 در منطق سورس اصلاح و برای مسیرهای کلیدی تست Node اضافه شده‌اند؛ تغییر تم دیگر روی revision مالی اثر ندارد؛ transitionهای Vault تحت قفل مشترک و با تأیید storage اجرا می‌شوند. با این وجود، به علت فقدان lockfile و عدم اجرای واقعی E2E/axe و audit dependency، نسخهٔ 65.2.1 را **نسخهٔ اصلاح‌شده برای ارزیابی و QA نهایی** می‌دانم، نه نسخه‌ای که انتشار عمومی آن بدون شرط تأیید شده باشد.
