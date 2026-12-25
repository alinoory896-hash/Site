# نقشه راه معماری Capital Manager (پس از v58)

این سند طرح اجرایی فازهای معماری بعدی را که نیازمند تغییر ساختار در کل پروژه یا اجرای مرورگر واقعی هستند ثبت می‌کند.

## ۱. تفکیک ماژول‌ها و مهاجرت به ES Modules
هدف: جایگزینی اسکوپ سراسری ۲۳ فایل `<script defer>` با ES Modules استاندارد و قابل تست مستقل.

### تقسیم پیشنهادی `js/database.js` (~۱٬۲۴۵ خط)
- `js/core/vault.js`: رمزنگاری AES-GCM، PBKDF2 (`310000` iteration)، `enable`/`disable`/`unlock`/`refresh`/`flush` با rollback اتمیک.
- `js/core/schema.js`: `validate()`, `quarantineInvalidRecords()`, `assertReferentialIntegrity()`.
- `js/core/migrations.js`: `migrate()` و `normalize()` نسخه‌های `v1 -> v3`.
- `js/core/ledger.js`: `compareTx()`, `findBalanceViolations()`, `assertLedgerBalances()`.
- `js/core/storage.js`: آداپتور واحد ذخیره‌سازی (`localStorage` + `IndexedDB` + قفل Web Locks / lease مشورتی).

### تقسیم پیشنهادی `js/views.js` (~۷۰۵ خط)
- `js/views/dashboard.js`
- `js/views/transactions.js`
- `js/views/accounts.js`
- `js/views/installments.js`
- `js/views/debts.js`
- `js/views/capital.js` (شامل اهداف پس‌انداز و آرشیو/بازیابی)
- `js/views/reports.js` و `js/views/settings.js`

## ۲. مهاجرت IndexedDB به مخزن اصلی (حذف سقف ۵ مگابایت `localStorage`)
1. حفظ یک **read-cache همگام** در حافظه برای عملکرد سریع UI (`get()` همگام باقی می‌ماند).
2. تبدیل تمام نوشتن‌ها (`commitWithLock`, `replaceWithLock`, `recover`) به تراکنش‌های `readwrite` در IndexedDB با بررسی `rev`.
3. نگهداری فقط تنظیمات سبک (مثل تم، پرچم قفل و نسخه schema) در `localStorage`.
4. نوشتن تست مهاجرت یک‌طرفه و برگشت‌پذیر از `localStorage` به `IndexedDB` پیش از حذف کپی قدیمی.

## ۳. تست مرورگر واقعی و دسترس‌پذیری در CI
1. اجرای job `e2e` موجود در `.github/workflows/ci.yml` با Playwright Chromium.
2. افزودن `@axe-core/playwright` برای ممیزی خودکار WCAG AA روی تمام صفحات اصلی و تم‌های روشن، تیره و کنتراست بالا.
3. ماتریس تست دستی روی دستگاه واقعی: Safari iOS (نصب و آپدیت PWA)، VoiceOver و NVDA، و باز کردن هم‌زمان دو تب.
