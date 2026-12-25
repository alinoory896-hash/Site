# گزارش فنی اصلاحات Capital Manager v65.1.0

**تاریخ:** 2026-12-25  
**مبنای کار:** ZIP سورس `Capital Manager v65` و گزارش `Capital Manager v65 Audit` ارائه‌شده در همین گفتگو.  
**وضعیت کلی:** اصلاحات هستهٔ persistence، کنترل سرریز تجمیعی، کنترل revision و زیرساخت تست اعمال شده‌اند. تست‌های Node و lint موفق‌اند؛ اما اجرای واقعی Playwright، ماتریس دستگاه/مرورگر و ممیزی نفوذ در این محیط تکمیل نشده است. این نسخه را نباید «تأیید نهایی امنیتی یا cross-browser» معرفی کرد.

## 1. خلاصهٔ اجرایی

نسخهٔ اصلاحی `65.1.0` تولید شد. مشکل اصلی گزارش ممیزی در مسیر `localStorage quota → IndexedDB write` اصلاح شد: IndexedDB payload و revision را در یک transaction اتمیک می‌نویسد و تنها پس از `transaction.oncomplete` نتیجهٔ پایدار تأیید می‌شود. در صورت error، abort یا conflict، state و revision به snapshot قبلی برمی‌گردند و رویداد commit موفق منتشر نمی‌شود.

محاسبات تجمیعی حساب‌ها، سرمایه، داشبورد، گزارش‌ها، اقساط، بدهی‌ها، پس‌انداز، نمودارها، اعلان‌ها و بودجه به guardهای integer-safe متصل شدند. چند مسیر پنهان دیگر نیز در بازبینی مجدد پیدا شد؛ از جمله جمع هزینهٔ بودجه و جمع نقدینگی اعلان‌ها.

**شواهد محلی:** `npm run test:ci` با موفقیت پایان یافت؛ 22 مجموعهٔ تست Node اجرا شدند و 214 بررسی/سناریوی گزارش‌شده در خروجی مجموعه‌ها موفق بود. 16 invariant در lint موفق‌اند. بنچمارک 20,000 تراکنش اجرا شد و تطابق محاسبهٔ مانده‌ها `true` بود.

## 2. اصلاحات انجام‌شده

### 2.1 Persistence و IndexedDB — اصلاح P1

فایل‌های اصلی: `js/database.js`, `js/storage-idb.js`, `js/boot.js` و تست‌های جدید.

- تابع `putWithRev` در IndexedDB، مقدار revision فعلی و payload قبلی را در یک transaction از نوع `readwrite` می‌خواند؛ مقایسهٔ revision و نوشتن payload/revision در همان transaction انجام می‌شود.
- موفقیت نوشتن فقط در `tx.oncomplete` اعلام می‌شود؛ `error`, `abort`, `blocked` و conflict به rejection یا نتیجهٔ conflict مشخص تبدیل می‌شوند.
- در commit عادی، رویداد موفقیت، revision نهایی، timestamp و به‌روزرسانی mirror محلی قبل از تأیید IndexedDB انجام نمی‌شوند.
- اگر IndexedDB شکست بخورد، state، revision و cache epoch به snapshot بازمی‌گردند؛ خطا به caller منتقل می‌شود و success event ارسال نمی‌شود.
- اگر IndexedDB موفق باشد اما نوشتن mirror در localStorage با quota شکست بخورد، وضعیت به `IndexedDB-only` تغییر می‌کند. در این حالت ثبت موفق است، چون مخزن اصلی پیش‌تر transaction را تأیید کرده است.
- اگر IndexedDB موجود نباشد، localStorage مخزن اصلی است؛ شکست نوشتن آن عملیات را رد و state را rollback می‌کند.
- `get()` نیز اکنون نتیجه را بعد از تکمیل transaction خواندن برمی‌گرداند، نه صرفاً پس از موفقیت request.
- در مسیر Vault، اعلان commit تا تکمیل `Vault.flush()` معوق می‌ماند؛ شکست flush وضعیت Storage را `error` می‌کند و زمان/revision آخرین ذخیرهٔ تأییدشده حفظ می‌شود.

### 2.2 محاسبات امن مالی — اصلاح P2

فایل‌های اصلی: `js/calculations.js`, `accounts.js`, `capital.js`, `dashboard.js`, `reports.js`, `installments.js`, `debts.js`, `savings.js`, `charts.js`, `notifications.js`, `views.js`, `database.js`.

- helperهای مشترک `Calc.safeAdd`, `Calc.safeSum` و `Calc.safeSubtract` اضافه شدند.
- هر جمع/تفاضل مالی باید ورودی و نتیجهٔ صحیح امن داشته باشد؛ overflow به خطای مشخص تبدیل می‌شود و مقدار تقریبی یا بریده‌شده به UI گزارش نمی‌شود.
- جمع چندحسابی و مجموع دارایی/بدهی/مطالبات/ارزش خالص محافظت شد.
- داشبورد درآمد/هزینه و ماه جاری اکنون با یک پیمایش aggregate می‌شود.
- گزارش سود و زیان با یک پیمایش دسته‌بندی می‌کند و جمع کل را از مجموع دسته‌ها می‌سازد؛ آرایه‌های فیلتر میانی تکراری حذف شدند.
- کنترل سرریز در پرداخت‌های اقساط هنگام schema validation، جمع هزینهٔ بودجه، نمودارها، سری تاریخی سرمایه و نقدینگی اعلان‌ها نیز اضافه شد.

### 2.3 هم‌زمانی چندتب — اصلاح P2

- در مرورگر دارای Web Locks، قفل انحصاری Web Locks استفاده می‌شود.
- در حالت غیر Vault، transaction اتمیک IndexedDB نقش compare-and-swap revision را دارد؛ دو commit با revision قدیمی نمی‌توانند یکدیگر را بی‌صدا overwrite کنند.
- lease مبتنی بر localStorage صرفاً advisory باقی مانده و دیگر به‌عنوان قفل اتمیک معرفی نمی‌شود.
- اگر مرورگر واقعی Web Locks و CAS تراکنشی امن IndexedDB نداشته باشد، نوشتن مالی با پیام صریح متوقف می‌شود.
- در حالت Vault، در نبود Web Locks نوشتن چندتب مجاز نیست؛ چون مسیر اصلی IndexedDB در این حالت فعال نیست.

**محدودیت آزمون:** آزمون واقعی دو صفحهٔ مستقل Chromium در این محیط اجرا نشد؛ سناریوی دو تب در Playwright حفظ شده و CI برای اجرای آن آماده شده است.

### 2.4 گزارش وضعیت Storage — اصلاح P2

در `js/database.js` و `js/views.js`:

- وضعیت‌ها به‌صورت واقعی تفکیک شده‌اند: `localStorage-primary`, `dual-write`, `IndexedDB-only`, `degraded`, `error`.
- وضعیت بر اساس نتیجهٔ آخرین persistence تأییدشده است، نه فقط وجود `indexedDB` API.
- تنظیمات زمان آخرین ذخیرهٔ پایدار، revision آن و خطای آخر را نشان می‌دهد.
- محدودیت قفل چندتب در UI روشن‌تر توضیح داده می‌شود.

### 2.5 CI و E2E

- `playwright.config.js` اضافه شد؛ `webServer` وب‌سرور محلی را خودکار اجرا می‌کند و `baseURL` یکپارچه است.
- `tests/serve.js` با Node built-in نوشته شد؛ مسیر درخواست را به ریشهٔ پروژه محدود می‌کند و برای پاسخ‌ها MIME و `X-Content-Type-Options` می‌فرستد.
- تست E2E به baseURL مشترک منتقل شد و راهنمای قدیمی وابسته به `http-server` حذف شد.
- CI jobهای Node 20/22/24 و Chromium E2E دارد؛ در شکست E2E گزارش HTML/JUnit و آثار شکست upload می‌شوند.
- نسخه‌های مستقیم devDependencies در `package.json` دقیق pin شده‌اند: `@playwright/test` برابر `1.66.1` و `@axe-core/playwright` برابر `4.14.1`.

**محدودیت:** `package-lock.json` ایجاد نشد؛ دسترسی شبکهٔ npm در محیط ساخت با خطای DNS (`EAI_AGAIN registry.npmjs.org`) در دسترس نبود. برای اینکه CI به علت نبود lockfile با `npm ci` شکست نخورد، workflow از `npm install` همراه نسخه‌های مستقیم pin‌شده استفاده می‌کند. این کار هنوز جای lockfile کامل و تثبیت نسخهٔ وابستگی‌های transitives را نمی‌گیرد؛ ساخت و commit کردن lockfile در محیط دارای دسترسی npm در چک‌لیست باقی است.

### 2.6 نسخه و مستندات

- نسخهٔ package به `65.1.0` ارتقا یافت.
- نسخهٔ Cache در Service Worker به `v65.1` تغییر کرد تا دارایی‌های تغییرکرده cache قدیمی را reuse نکنند.
- README قدیمی با ارجاع‌های v54/v35 و پارامتر رمزنگاری قدیمی بازنویسی شد.
- `CHANGELOG.md`, `docs/ARCHITECTURE-v65.1.md`, `docs/RELEASE-CHECKLIST-v65.1.md` اضافه شدند.
- قرارداد commit، persistence، concurrency و محدودیت مهاجرت به ES Modules مستند شد.

## 3. فهرست فایل‌های اصلی تغییرکرده

- ذخیره‌سازی/دامنه: `js/database.js`, `js/storage-idb.js`, `js/calculations.js`, `js/accounts.js`, `js/capital.js`, `js/dashboard.js`, `js/reports.js`, `js/installments.js`, `js/debts.js`, `js/savings.js`, `js/charts.js`, `js/notifications.js`, `js/views.js`.
- کیفیت و انتشار: `package.json`, `sw.js`, `.github/workflows/ci.yml`, `playwright.config.js`, `tests/serve.js`, `tests/e2e/app.spec.js`, `tests/lint-check.js`, `tests/run-all.js`.
- تست‌های موجود با cache/version جدید همگام شدند؛ `tests/p22-v66-hardening.js` و `tests/p23-idb-transaction.js` اضافه شدند.
- مستندات: `README.md`, `CHANGELOG.md`, `docs/ARCHITECTURE-v65.1.md`, `docs/RELEASE-CHECKLIST-v65.1.md`.

در مقایسهٔ محتوایی با ZIP ورودی، **34 فایل تغییر کرده و 8 فایل جدید افزوده شده است** (در مجموع 42 مسیر فایل)؛ tree نهایی 81 فایل دارد. هیچ فایل قبلی حذف نشده و هیچ قابلیت فعلی عمداً حذف نشده است.

## 4. گزارش تست

| آزمون | نتیجه |
|---|---|
| `npm run check` | موفق — `SYNTAX_OK` |
| `npm run lint` | موفق — 16 invariant |
| `npm test` | موفق — 22/22 مجموعه، 214 بررسی/سناریوی گزارش‌شده، صفر شکست |
| `npm run test:bench` | موفق — 20,000 تراکنش، `balancesMatch: true` |
| HTTP smoke test وب‌سرور | موفق — `GET /index.html` پاسخ HTTP 200 و `text/html` داد |
| `npm run test:e2e` | اجرا نشد — Playwright محلی نصب نبود؛ اجرای CLI موجود خطای `unknown command 'test'` داد |
| اجرای headless Chromium | نامکمل — اجرای dump-dom در محیط به timeout رسید؛ DOM مرورگر به‌عنوان pass ثبت نشده است |

### تست‌های جدید

- `p22-v66-hardening.js`: 9 سناریو شامل quota + شکست IndexedDB، conflict، تأخیر قبل از success event، IndexedDB-only، localStorage failure، محدودیت مرورگر فاقد قفل اتمیک، overflow در جمع‌ها، نمودار/اعلان/پرداخت قسط/بودجه.
- `p23-idb-transaction.js`: 6 سناریو شامل تکمیل transaction، CAS conflict، abort بدون partial write، read پس از transaction completion، بازیابی با adapter جدید (شبیه reload) و حالت open blocked.

شبیه‌ساز IndexedDB قرارداد transaction را آزمون می‌کند، اما جایگزین تست transaction واقعی در Chromium/Firefox/Safari نیست.

## 5. گزارش Performance

مقایسه روی همین محیط Node و همان harness `tests/bench-20k.js` انجام شد. برای کاهش اثر نوسان محیط، هر نسخه پنج بار اجرا و median گزارش شده است.

| سنجه | نسخهٔ اولیه v65 | نسخهٔ اصلاحی v65.1 | تغییر median |
|---|---:|---:|---:|
| بارگذاری و اعتبارسنجی | 1,403 ms | 1,330 ms | حدود 5.2٪ سریع‌تر |
| محاسبهٔ سرد موجودی | 15 ms | 11 ms | حدود 26.7٪ سریع‌تر |
| محاسبهٔ cached موجودی | 0 ms | 0 ms | بدون تغییر قابل اندازه‌گیری |
| گزارش سود و زیان | 90 ms | 84 ms | حدود 6.7٪ سریع‌تر |
| آمار داشبورد | 58 ms | 40 ms | حدود 31٪ سریع‌تر |

Dataset: 20,000 تراکنش؛ payload حدود `407,252` بایت (`0.39 MiB`)، تقریباً 8٪ سقف فرضی 5 MiB. این اندازه‌گیری Node است، نه trace مرورگر. سناریوهای 1k/10k/50k/100k و پروفایل حافظه/Long Task مرورگر اجرا نشدند.

## 6. گزارش امنیت

### کنترل‌های موجود/تأییدشده در کد و lint

- CSP متای HTML و فایل `_headers` در پروژه حفظ شده‌اند.
- lint وجود `eval`, `new Function`, `document.write`, تغییرات `.style`, inline style در JS و استفاده از `Math.random()` را بررسی می‌کند؛ این invariantها در اجرای نهایی pass شدند.
- escaping HTML و guard خروجی CSV/XLS در پروژه وجود دارد.
- Backup و Vault از AES-GCM/PBKDF2 استفاده می‌کنند؛ پارامتر فعلی ایجاد backup، `310,000` تکرار PBKDF2-SHA256 است.
- توضیح تفاوت PIN و رمزنگاری داده در رابط کاربری حفظ شده است: PIN فقط قفل UI است.

### محدودیت ارزیابی

- penetration test، fuzzing امنیتی و بررسی runtime همهٔ مسیرهای import/restore انجام نشد.
- `npm audit` و بررسی آسیب‌پذیری transitives به دلیل عدم دسترسی npm registry انجام نشد.
- هدر HTTP واقعی میزبان انتشار، CORS و CSP روی domain نهایی بررسی نشدند.
- مدل تهدید دسترسی local DevTools یا کد مخرب same-origin را به‌طور مطلق پوشش نمی‌دهد.

در این کار آسیب‌پذیری exploit-ready جدیدی اثبات نشد؛ این عبارت گواهی «بدون آسیب‌پذیری» نیست.

## 7. گزارش UI/UX، Accessibility و PWA

### انجام‌شده

- صفحهٔ تنظیمات وضعیت Storage را با mode واقعی، آخرین زمان/revision پایدار و خطای آخر نمایش می‌دهد.
- هشدار محدودیت چندتب در مرورگرهای فاقد قفل اتمیک واضح‌تر شده است.
- ساختار فعلی RTL، تم‌ها، navigation، فرم‌ها و قابلیت‌های قبلی حفظ شده‌اند.
- Service Worker با نسخهٔ cache `v65.1` به‌روزرسانی شده است.

### انجام‌نشده/تأییدنشده

- بازطراحی سراسری Material Design 3، onboarding/wizard و بازچینی کامل داشبورد اجرا نشد.
- تست بصری و responsive واقعی در عرض‌های مختلف، zoom 200٪ و حالت landscape اجرا نشد.
- axe روی همهٔ صفحات/تم‌ها، NVDA، VoiceOver و صفحه‌خوان‌ها اجرا نشد.
- نصب PWA، offline cold-start، update، rollback، تب قدیمی و restore در مرورگر واقعی اجرا نشدند.

## 8. امتیازدهی مجدد (برآورد مهندسی بر اساس شواهد موجود)

| حوزه | امتیاز از 100 |
|---|---:|
| Architecture | 80 |
| Code Quality | 78 |
| Financial Logic | 85 |
| Data Integrity | 89 |
| Security | 77 |
| Performance | 85 |
| UI/UX | 76 |
| Responsive Design | 76 |
| Accessibility | 72 |
| Testing & QA | 83 |
| PWA | 72 |
| Maintainability | 79 |
| **میانگین تقریبی** | **79/100** |

این امتیاز، ارزیابی فنی نسخهٔ فعلی بر اساس سورس و تست‌های قابل اجرای این محیط است؛ نه ممیزی مستقل امنیتی یا تأیید runtime چندمرورگری.

## 9. موارد باقی‌مانده و نقشه راه

1. تولید و commit `package-lock.json` در محیط دارای دسترسی npm، سپس تبدیل CI به `npm ci` و اجرای واقعی GitHub Actions.
2. اجرای کامل Playwright/axe در Chromium و توسعهٔ تست E2E برای restore، quota، دو تب هم‌زمان و Vault.
3. تست دستی Firefox، Safari iOS، Chrome Android، NVDA و VoiceOver؛ تست واقعی PWA install/offline/update/rollback.
4. Property-based tests برای انتقال، دفتر کل، پرداخت چندقسطی، void، تبدیل واحد و backup restore.
5. آزمون performance در 50k/100k تراکنش و profiling حافظه/DOM در مرورگر.
6. تکمیل امنیت runtime، dependency audit و تست tamper/restore در پروفایل تازه.
7. مهاجرت تدریجی به ES Modules فقط پس از contract-test و حذف منبع حقیقت دوگانه؛ در این نسخه برای کاهش ریسک regression انجام نشد.
8. قابلیت‌های محصولی مثل مغایرت‌گیری بانکی، Import CSV مرحله‌ای، گزارش PDF، داشبورد قابل تنظیم و onboarding در این بسته پیاده‌سازی نشدند.

## 10. نتیجهٔ پذیرش

- **P1 persistence:** اصلاح کد و تست‌های regression/adapter انجام شد؛ تأیید نهایی transaction واقعی مرورگر باقی است.
- **Overflow تجمیعی:** در مسیرهای شناسایی‌شده guard و تست اضافه شد.
- **Concurrency:** CAS revision و محدودسازی مرورگر ناامن اعمال شد؛ تست دو تب واقعی باقی است.
- **Storage Status:** اصلاح شد.
- **CI/E2E:** زیرساخت CI و webServer آماده است؛ اجرای واقعی E2E در این محیط انجام نشد.
- **Backup/PWA/Accessibility/UX کامل:** تنها بخشی از مستندات و نقاط وضعیت اصلاح شد؛ ماتریس کامل قابل ادعا نیست.

**توصیهٔ انتشار:** برای آزمون داخلی و ادامهٔ QA مناسب‌تر شده است؛ انتشار به‌عنوان محصول مالی کاملاً تأییدشده را به تولید lockfile، اجرای واقعی E2E و آزمون browser/device matrix موکول کنید.
