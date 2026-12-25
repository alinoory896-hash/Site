# معماری و قراردادهای فنی — Capital Manager 65.1.0

## 1. مرزهای مسئولیت

- **Domain:** ماژول‌های حساب، تراکنش، اقساط، بدهی، سرمایه، گزارش و داشبورد؛ قواعد مالی باید مستقل از DOM باقی بمانند.
- **Persistence:** `database.js` مسئول اعتبارسنجی، revision، invariantهای دفتر کل، snapshot، commit/rollback و هماهنگی مخازن است.
- **IndexedDB adapter:** `storage-idb.js` فقط ذخیره‌سازی key/value را انجام می‌دهد؛ قواعد دامنه در آن قرار نمی‌گیرند.
- **Presentation:** `views.js` تولید نمای صفحه را برعهده دارد؛ `actions.js` ورودی کاربر را به توابع دامنه متصل می‌کند.

## 2. قرارداد commit

1. پیش از mutation، snapshot حافظه و revision فعلی گرفته می‌شود.
2. mutation و اعتبارسنجی‌های referential-integrity و ledger اجرا می‌شوند.
3. `nextRev = oldRev + 1` محاسبه و payload serialize می‌شود.
4. در حالت IndexedDB-primary، payload و revision در یک transaction `readwrite` خوانده/مقایسه/نوشته می‌شوند.
5. تا پیش از `tx.oncomplete` هیچ success event، revision نهایی یا پیام موفقیت نباید منتشر شود.
6. در خطا/abort/conflict، snapshot و revision برمی‌گردند و خطا به فراخواننده منتقل می‌شود.
7. پس از persistence تأییدشده، mirror محلی best-effort است؛ شکست mirror باید به mode `IndexedDB-only` و نمایش هشدار منجر شود، نه rollback یک ذخیرهٔ پایدار.
8. در حالت localStorage-primary، نوشتن synchronous باید قبل از تأیید موفقیت تمام شود؛ quota/error به rollback منجر می‌شود.

## 3. Concurrency

- Web Locks قفل سطح برنامه را برای عملیات چندتب فراهم می‌کند.
- در حالت IndexedDB غیر Vault، مقایسهٔ revision و نوشتن payload در یک transaction اتمیک انجام می‌شود؛ حتی اگر دو تب هم‌زمان برسند، فقط یک revision مورد انتظار پذیرفته می‌شود.
- lease مبتنی بر localStorage صرفاً advisory است و تضمین اتمیک ندارد.
- اگر Web Locks و مسیر CAS امن هر دو در دسترس نباشند، عملیات مالی در مرورگر واقعی رد می‌شود.
- حالت Vault که در این نسخه از مسیر IndexedDB-primary خارج است، برای نوشتن چندتب به Web Locks نیاز دارد.

## 4. قرارداد محاسبات مالی

تمام جمع‌ها و تفاضل‌های پولی باید integer-safe باقی بمانند. `Calc.safeAdd`, `Calc.safeSum` و `Calc.safeSubtract` خطای مشخص می‌دهند اگر ورودی یا حاصل خارج از محدودهٔ صحیح امن باشد. تبدیل overflow به عدد تقریبی یا رشتهٔ مبهم مجاز نیست.

## 5. ملاحظات مهاجرت

- API `DB.get()` برای UI فعلی sync باقی مانده؛ نوشتن‌های مسیر IndexedDB async هستند و caller باید Promise را await کند.
- مسیرهای `commitWithLock`, `replace`, `recover` و عملیات مرتبط باید تا اتمام persistence await شوند.
- مسیر کلاسیک script/global همچنان نقطهٔ ورود فعال است. پوشه‌های ESM/Core آزمایشی/تدریجی‌اند و نباید بدون contract test به منبع حقیقت دوم تبدیل شوند.
- تغییر Schema باید با migration صریح و بکاپ قبل از تغییر همراه باشد.

## 6. کارهای معماری باز

- مهاجرت کامل دامنه به ES Modules پس از پوشش contract test.
- شکستن `database.js`, `views.js` و `actions.js` به فایل‌های کوچک‌تر بدون تغییر رفتار.
- تولید package-lock و سیاست به‌روزرسانی کنترل‌شدهٔ dependencyهای توسعه.
- تست IndexedDB واقعی، دو صفحهٔ مرورگر و مسیر Vault چندتب در CI.
