# Changelog

## 65.1.0 — 2026-12-25

### اصلاحات پایداری و صحت مالی
- IndexedDB اکنون payload و revision را در یک تراکنش اتمیک ذخیره می‌کند و فقط بعد از `transaction.oncomplete` موفقیت را اعلام می‌کند.
- شکست IndexedDB، abort و conflict باعث rollback حافظه و عدم انتشار رویداد موفقیت می‌شود.
- عبور جمع‌های مالی تجمیعی از محدودهٔ `Number.MAX_SAFE_INTEGER` با helperهای مرکزی رد می‌شود.
- در مرورگر فاقد Web Locks و CAS تراکنشی IndexedDB، نوشتن مالی مسدود می‌شود تا قفل غیراتمیک localStorage تضمین کاذب نسازد.
- تنظیمات، mode ذخیره‌سازی و آخرین revision/زمان persistence تأییدشده را نمایش می‌دهد.

### QA و انتشار
- آزمون‌های سخت‌سازی persistence، IndexedDB transaction و overflow اضافه شدند؛ اکنون 22 مجموعه تست Node اجرا می‌شود.
- پیکربندی Playwright دارای webServer داخلی، baseURL ثابت و خروجی گزارش/آثار شکست است.
- CI تست‌های Node و job جداگانهٔ Chromium E2E را اجرا می‌کند.
- Service Worker cache به `v65.1` افزایش یافت.
- README و مستندات معماری/انتشار برای نسخهٔ جاری بازنویسی/به‌روزرسانی شدند.

### محدودیت انتشار
- تولید lockfile کامل در محیط ساخت به دلیل عدم دسترسی شبکه به npm registry ممکن نشد. نسخهٔ مستقیم devDependencies در `package.json` دقیق pin شده و CI از `npm install` استفاده می‌کند؛ lockfile باید در محیط دارای دسترسی npm تولید و commit شود.
- E2E واقعی و ماتریس دستگاه/مرورگر در این محیط اجرا نشدند.
