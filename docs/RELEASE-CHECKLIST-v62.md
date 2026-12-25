# چک‌لیست انتشار و تست واقعی (Capital Manager v61+)

تمام تست‌های منطقی، امنیتی و ES Module در Node.js (۱۶/۱۶ مجموعه) و لینت ۱۶ گانه سبز هستند. موارد زیر باید روی مرورگر/دستگاه واقعی یا GitHub Actions تأیید شوند.

## ۱. اجرای خودکار Playwright و axe-core در CI
در مخزن GitHub، workflow فایل `.github/workflows/ci.yml` شامل دو job است:
- `test`: اجرای `npm run check`، `npm run lint`، `npm test` و `npm run test:bench` روی Node 20، 22 و 24.
- `e2e`: نصب `@playwright/test` و `@axe-core/playwright` و اجرای `npm run test:e2e`.

## ۲. تست دستی روی مرورگر و دستگاه واقعی
- **Safari / iOS PWA:**
  - نصب روی صفحه اصلی (Add to Home Screen)، قطع اینترنت و بررسی باز شدن آفلاین.
  - انتشار نسخه جدید (به‌روزرسانی `CACHE` در `sw.js`) و بررسی نمایش بنر آپدیت بدون گیر کردن روی نسخه قدیمی.
- **صفحه‌خوان‌ها (VoiceOver / NVDA):**
  - بررسی ناوبری با `Tab`، فوکوس قابل مشاهده، `aria-current="page"` و بسته شدن مودال‌ها با `Escape`.
  - بررسی خوانده شدن پیام‌های `role="alert"` در خطاهای PIN، Vault و فرم‌ها.
- **چندتب واقعی:**
  - باز کردن دو تب هم‌زمان در مرورگر دارای Web Locks (Chrome/Firefox/Safari مدرن) و بررسی ثبت بدون overwrite خاموش.
  - بررسی نمایش هشدار قفل مشورتی در مرورگری که `navigator.locks` را ندارد.
- **پشتیبان و بازیابی:**
  - استفاده از «تست سلامت پشتیبان (Dry-Run)» پیش از بازیابی واقعی.
  - بررسی خروجی و بازیابی پشتیبان رمزگذاری‌شده و خاموش/روشن کردن Vault.
