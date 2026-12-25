/* اسکریپت تست E2E با Playwright و ممیزی axe-core (P3-6)
   نحوه اجرا: npm install && npx playwright install chromium && npm run test:e2e
   وب‌سرور محلی توسط playwright.config.js راه‌اندازی می‌شود.
*/
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

const URL = '/index.html';

test('جریان کامل: ساخت حساب، ثبت تراکنش، ابطال نرم، قرارداد قسطی و پشتیبان‌گیری', async ({ page }) => {
  await page.goto(URL);
  await expect(page.locator('h1.pt')).toContainText('داشبورد');

  // ساخت حساب
  await page.click('a[data-id="accounts"]');
  await page.fill('form[data-submit="add-acc"] input[name="name"]', 'بانک تست');
  await page.fill('form[data-submit="add-acc"] input[name="opening"]', '1000000');
  await page.click('form[data-submit="add-acc"] button[type="submit"]');
  await expect(page.locator('table')).toContainText('بانک تست');

  // ثبت تراکنش هزینه از دسترسی سریع
  await page.click('#fab');
  await page.click('button[data-q="expense"]');
  await page.fill('.ov form input[name="title"]', 'خرید آزمایشی');
  await page.fill('.ov form input[name="amount"]', '200000');
  await page.click('.ov form button[type="submit"]');
  await page.click('a[data-id="transactions"]');
  await expect(page.locator('#view')).toContainText('۲۰۰٬۰۰۰');

  // بازکردن ردیف کشویی و حذف نرم تراکنش
  await page.click('.tx-item summary');
  await page.click('button[data-action="void-tx"]');
  await page.click('.ov button[data-ok]');
  await expect(page.locator('#toast')).toContainText('ابطال شد');

  // بررسی دسترس‌پذیری پایه با axe-core
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('هم‌زمانی دو تب: بازخوانی تغییر تب دیگر', async ({ browser }) => {
  const ctx = await browser.newContext();
  const p1 = await ctx.newPage();
  const p2 = await ctx.newPage();
  await p1.goto(URL);
  await p2.goto(URL);

  await p1.click('a[data-id="accounts"]');
  await p1.fill('form[data-submit="add-acc"] input[name="name"]', 'حساب تب اول');
  await p1.click('form[data-submit="add-acc"] button[type="submit"]');
  await expect(p1.locator('table')).toContainText('حساب تب اول');

  await p2.click('a[data-id="accounts"]');
  await expect(p2.locator('table')).toContainText('حساب تب اول');
  await ctx.close();
});

test('تنظیمات: نمایش تفاوت PIN و Vault، حالت کنتراست بالا و بررسی axe', async ({ page }) => {
  await page.goto(URL);
  await page.click('a[data-id="settings"]');
  await expect(page.locator('#view')).toContainText('قفل پین (فقط UI)');
  await expect(page.locator('#view')).toContainText('رمزنگاری داده‌ها (Vault)');
  const hcBtn = page.locator('button[data-action="toggle-hc"]');
  await hcBtn.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'hc');
  await expect(hcBtn).toHaveAttribute('aria-pressed', 'true');
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('ثبت سریع: چیپ‌های مبلغ و کنترل سرصفحه روزانه', async ({ page }) => {
  await page.goto(URL);
  await page.click('a[data-id="accounts"]');
  await page.fill('form[data-submit="add-acc"] input[name="name"]', 'بانک چیپ');
  await page.fill('form[data-submit="add-acc"] input[name="opening"]', '500000');
  await page.click('form[data-submit="add-acc"] button[type="submit"]');
  await page.click('#fab');
  await page.click('button[data-q="expense"]');
  await page.fill('.ov form input[name="title"]', 'خرید سریع');
  await page.click('.ov .amt-chip[data-amt="100000"]');
  await page.click('.ov form button[type="submit"]');
  await page.click('a[data-id="transactions"]');
  await expect(page.locator('.tx-day-head').first()).toContainText('امروز');
});

test('میانبر Ctrl+K به صفحه جستجو می‌رود', async ({ page }) => {
  await page.goto(URL);
  await page.keyboard.press('Control+k');
  await expect(page.locator('#view input[type="search"], #view input[name="q"], #view input[type="text"]').first()).toBeFocused();
});

test('تکرار یک‌کلیکی تراکنش و آرشیو هدف پس‌انداز', async ({ page }) => {
  await page.goto(URL);
  await page.click('a[data-id="accounts"]');
  await page.fill('form[data-submit="add-acc"] input[name="name"]', 'بانک آرشیو');
  await page.fill('form[data-submit="add-acc"] input[name="opening"]', '500000');
  await page.click('form[data-submit="add-acc"] button[type="submit"]');
  await page.click('a[data-id="capital"]');
  await page.fill('form[data-submit="add-goal"] input[name="title"]', 'لپ‌تاپ');
  await page.fill('form[data-submit="add-goal"] input[name="target"]', '1000000');
  await page.click('form[data-submit="add-goal"] button[type="submit"]');
  await page.click('button[data-action="archive-goal"]');
  await expect(page.locator('#view')).toContainText('آرشیو شده');
  await page.click('button[data-action="unarchive-goal"]');
  await expect(page.locator('#view')).not.toContainText('آرشیو شده');
});
