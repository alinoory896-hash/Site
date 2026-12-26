# Design System — Material Design 3

مرجع مرکزی سیستم طراحی برنامه در `css/material3.css` قرار دارد و پس از `css/style.css` بارگذاری می‌شود. استایل‌های پایه و کلاس‌های سازگاری موجود حفظ شده‌اند؛ تمام تصمیم‌های بصری جدید در لایهٔ مرکزی انجام می‌شوند.

## Color roles

| Role | Light | Dark | کاربرد |
|---|---|---|---|
| `--bg` / `--surface` | `#F7F8FC` | `#111318` | بوم برنامه |
| `--card` | `#FFFFFF` | `#1A1C22` | سطح محتوای مستقل |
| `--s1` | `#F1F3F9` | `#1A1C22` | سطح کم‌ارتفاع / ورودی |
| `--s2` | `#EBEEF5` | `#20232A` | سطح ثانویه / پس‌زمینه کنترل |
| `--s3` | `#E5E8F0` | `#292D35` | Hover و سطوح بالاتر |
| `--pri` | `#405F91` | `#B2C7FF` | اقدام اصلی و تعامل |
| `--on-pri` | `#FFFFFF` | `#082F60` | متن روی Primary |
| `--pri-c` | `#D8E2FF` | `#244777` | Container منتخب / Hero |
| `--on-pri-c` | `#001B3E` | `#D9E2FF` | متن روی Primary Container |
| `--sec-c` | `#DAE2F8` | `#41495D` | اقدام/سطح ثانویه |
| `--ter-c` | `#FAD8F7` | `#593E5D` | تأکید سوم / هشدار غیرخطا |
| `--ok` | `#176B4D` | `#83D6B0` | موفقیت و ورودی مالی |
| `--err` | `#BA1A1A` | `#FFB4AB` | خطا و اقدام مخرب |

## Typography

- Headline Small: `--headline-s` — تیتر صفحه.
- Title Large: `--title-l` — عنوان بخش.
- Title Medium: `--title-m` — عنوان کارت و زیر‌بخش.
- Body و Label از فونت محلی Vazirmatn و وزن‌های موجود پروژه استفاده می‌کنند.
- اعداد پولی و داده‌های عددی از `tabular-nums` استفاده می‌کنند.

## Shape, spacing, elevation and motion

- Shape: `--shape-xs=4px`, `--shape-s=8px`, `--shape-m=12px`, `--shape-l=16px`, `--shape-xl=24px`, `--shape-full=999px`.
- Spacing: `--space-1=4px`, `--space-2=8px`, `--space-3=12px`, `--space-4=16px`, `--space-5=20px`, `--space-6=24px`, `--space-8=32px`.
- Elevation: `--sh` برای سطوح، `--e1` برای عناصر کم‌ارتفاع، `--e3` برای پنجره‌ها و عناصر شناور.
- Motion: `--motion-short=140ms`, `--motion-medium=220ms`, easing مشترک `--ease`; در حالت Reduced Motion حرکت‌ها تقریباً حذف می‌شوند.

## Component contracts

- Filled: `button.p` برای اقدام اصلی.
- Outlined: دکمهٔ پیش‌فرض برای اقدام استاندارد.
- Tonal: `button.s` و `button.g` برای اقدام ثانویه/موفقیت.
- Destructive: `button.d` برای حذف/ابطال.
- Fields: ورودی‌ها حداقل 48px ارتفاع، Label مستقل و Focus واضح دارند.
- Cards/KPI: از سطوح و Radius مشترک استفاده می‌کنند؛ کارت‌ها در موبایل padding و عرض واکنش‌گرا دارند.
- Navigation: سایدبار دسکتاپ، Rail تبلت، Drawer و Bottom Navigation موبایل.
- Data: جدول دسکتاپ با Header پایدار و ردیف‌های قابل اسکن در موبایل.

## Breakpoints

| محدوده | الگو |
|---|---|
| `> 1100px` | سایدبار کامل و محتوای مرکزی |
| `801–1100px` | Navigation Rail تبلت |
| `≤ 800px` | Drawer و Bottom Navigation، فرم‌ها و جداول موبایلی |
| `≤ 480px` | فرم تک‌ستونه و تراکم کنترل‌شده |
| `≤ 360px` | KPI تک‌ستونه برای جلوگیری از فشردگی |

## Themes

`data-theme="light"`، `data-theme="dark"` و `data-theme="hc"` روی عنصر ریشه قرار می‌گیرند. منطق انتخاب و ذخیرهٔ ترجیح قالب در `js/app.js` است؛ این فایل فقط مقادیر ارائه را تعریف می‌کند.
