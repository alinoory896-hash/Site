# چک‌لیست انتشار Capital Manager v65.2.1

تاریخ بازبینی: ۲۶ دسامبر ۲۰۲۶

## موارد تکمیل‌شده در سورس

- [x] قرارداد Schema برای تم‌های `light`، `dark` و `hc` در اعتبارسنجی تنظیمات و مسیرهای Backup/Restore هماهنگ شد.
- [x] تغییر تم از commit دیتابیس مالی و افزایش revision جدا شد؛ ترجیح تم در کلید مستقل نگهداری می‌شود.
- [x] transitionهای Vault تحت Web Lock مشترک عملیات مالی قرار گرفتند.
- [x] بعد از گرفتن قفل، revision و payload تازه بررسی می‌شوند.
- [x] mirror اصلی و snapshotهای حساس IndexedDB در Vault با جایگزینی اتمیک، تأیید read-back و مسیر fail-closed مدیریت می‌شوند.
- [x] unlock، enable و disable در برابر شکست‌های ذخیره‌سازی مسیر خطا/rollback دارند.
- [x] تست‌های Node برای HC، backup round-trip، دادهٔ قدیمی، فایل خراب، IDB set/remove/read-back، rollback، lock مشترک و fallback CSS اضافه شدند.
- [x] نسخهٔ برنامه و Service Worker به 65.2.1 ارتقا یافت.
- [x] پاسخ سرور تست، هدرهای امنیتی را صادر می‌کند.
- [x] fallbackهای `vh`/`dvh`، رنگ‌های `color-mix`، selector جایگزین برای `:has` و backdrop بدون فیلتر افزوده شدند.

## تست‌هایی که در این محیط واقعاً اجرا شدند

- [x] `npm run check` — موفق (`SYNTAX_OK`).
- [x] `npm run lint` — موفق؛ تمام invariantهای تعریف‌شده پاس شدند.
- [x] `npm test` — موفق؛ 24/24 مجموعهٔ Node، از جمله 16/16 آزمون hardening جدید.
- [x] `npm run test:bench` — موفق؛ 20,000 تراکنش، `balancesMatch: true`.
- [x] بنچمارک تکمیلی 100,000 تراکنش — موفق؛ `balancesMatch: true`.
- [x] بررسی دستی HTTP test server — `HTTP 200` و هدرهای دفاعی مورد انتظار دریافت شدند.

## موانع قبل از انتشار عمومی

- [ ] تولید و commit کردن `package-lock.json` معتبر در محیط دارای دسترسی به npm registry.
- [ ] تغییر CI از `npm install` به `npm ci` پس از اضافه‌شدن lockfile.
- [ ] اجرای موفق `npm run test:security` و رسیدگی به هر آسیب‌پذیری گزارش‌شده.
- [ ] نصب وابستگی‌های محلی Playwright و اجرای کامل `npm run test:e2e` در CI.
- [ ] اجرای axe روی جریان‌ها/صفحات اصلی و رفع یافته‌ها.
- [ ] بررسی دستی keyboard/focus trap/Escape/focus return، زوم 200٪، فونت بزرگ و صفحه‌خوان.
- [ ] آزمایش Chrome/Edge/Firefox، Safari/iOS و Chrome Android و چرخهٔ نصب/به‌روزرسانی PWA.
- [ ] بررسی پاسخ HTTP میزبان production برای CSP و سایر headerها؛ پیکربندی HSTS فقط پس از تأیید HTTPS و همهٔ زیردامنه‌های مشمول.
- [ ] آزمون واقعی quota، بسته‌شدن ناگهانی مرورگر و بازیابی در حین migration روی مرورگرهای هدف.

## یادداشت تصمیم

این نسخه در تست‌های Node و بنچمارک‌های مصنوعی اجراشده موفق بوده، اما به دلیل نبود lockfile، اجرا نشدن npm audit و E2E/axe واقعی، و نبود دسترسی به میزبان production، **تأیید نهایی انتشار عمومی صادر نمی‌شود**. این چک‌لیست بخشی از تحویل است و وضعیت موارد باز را شفاف نگه می‌دارد.
