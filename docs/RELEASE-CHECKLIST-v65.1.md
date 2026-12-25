# Release checklist — v65.1.0

## قبل از انتشار
- [x] commit IndexedDB فقط پس از transaction completion موفقیت می‌دهد.
- [x] شکست persistence باعث rollback و عدم انتشار رویداد موفقیت می‌شود.
- [x] aggregateهای مالی حساس از helperهای safe integer استفاده می‌کنند.
- [x] Storage Status از نتیجهٔ آخرین persistence تأییدشده استفاده می‌کند.
- [x] نبود قفل/ذخیره‌سازی اتمیک باعث رد نوشتن مالی در مرورگر می‌شود.
- [x] CI برای Chromium وب‌سرور خودکار و artifact گزارش دارد.
- [x] شبیه‌ساز تراکنشی IndexedDB، commit/abort/conflict/reload-adapter را پوشش می‌دهد.
- [x] تست‌های Node و benchmark در `test:ci` هستند.
- [x] نسخهٔ package و Service Worker با هم هماهنگ‌اند.
- [ ] package-lock کامل در محیط دارای دسترسی npm ساخته و بررسی شود.
- [ ] Playwright E2E روی Chromium واقعاً اجرا و گزارش بررسی شود.
- [ ] تست هم‌زمانی واقعی دو tab با IndexedDB انجام شود.
- [ ] مسیر abort واقعی IndexedDB در مرورگر و قطع/بسته‌شدن صفحه آزموده شود.
- [ ] Safari iOS، Chrome Android و Firefox desktop تست شوند.
- [ ] NVDA/VoiceOver و axe روی تمام صفحات/تم‌ها اجرا شوند.
- [ ] نصب تازه، offline cold-start، update و rollback سرویس‌ورکر روی HTTPS تست شوند.
- [ ] هدرهای HTTP مقصد انتشار بررسی شوند.
- [ ] بازیابی بکاپ رمزگذاری‌شده روی پروفایل/مرورگر تازه انجام شود.

## سیاست پذیرش
نسخه تا تکمیل موارد علامت‌نخورده، در گزارش انتشار «بهبود‌یافته با محدودیت آزمون محیطی» است و نباید به‌عنوان تأیید کامل مرورگر/امنیت یا ممیزی penetration معرفی شود.
