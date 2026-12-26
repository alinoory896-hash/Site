# Release checklist — v65.2.0

## انجام‌شده در این محیط

- [x] Design System مرکزی Material 3 به‌صورت stylesheet محلی اضافه شد.
- [x] Light، Dark و High Contrast tokens تعریف شدند.
- [x] Navigation، cards، KPI، forms، buttons، tables، calendar، overlays، toasts و charts بازطراحی شدند.
- [x] الگوهای Desktop، Tablet و Mobile در breakpointهای مشخص تعریف شدند.
- [x] Focus Visible، target size، Reduced Motion و RTL در لایهٔ طراحی پوشش داده شدند.
- [x] آیکون‌های محلی معنایی تکمیل شدند و fallback ایموجی ابزار حریم خصوصی حذف شد.
- [x] Service Worker stylesheet جدید را precache می‌کند و cache version به v65.2 ارتقا یافت.
- [x] `npm run check` موفق.
- [x] `npm run lint` موفق.
- [x] `npm test` موفق: 23/23 مجموعه.
- [x] `npm run test:bench` موفق: 20,000 تراکنش، خروجی محاسبات معتبر.
- [x] CSS parser برای هر دو stylesheet بدون خطای parse.

## نیازمند محیط مرورگر/دستگاه

- [ ] Playwright E2E: بسته‌های Playwright در محیط حاضر نصب نیستند.
- [ ] Chromium screenshot/render smoke: اجرای headless در محیط حاضر timeout شد؛ خطای UI قابل مشاهده‌ای از آن به‌دست نیامد.
- [ ] axe روی تمام صفحه‌ها و تم‌ها.
- [ ] Keyboard و NVDA/VoiceOver روی مسیرهای فرم/دیالوگ/ناوبری.
- [ ] Safari iOS، Chrome Android، Firefox و Zoom 200٪.
- [ ] PWA install، offline cold-start، update و rollback روی HTTPS.

**وضعیت پذیرش:** تست‌های ایستا، Node و benchmark سبز هستند؛ تأیید چندمرورگری و Accessibility runtime هنوز انجام نشده است.
