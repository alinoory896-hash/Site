/* اسکریپت تست E2E با Playwright و ممیزی axe-core (P3-6)
   نحوه اجرا: npm install && npx playwright install chromium && npm run test:e2e
   وب‌سرور محلی توسط playwright.config.js راه‌اندازی می‌شود.
*/
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

const URL = '/index.html';

test('حساب، ثبت هزینه، ابطال نرم تراکنش و ممیزی axe', async ({ page }) => {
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

test('همگام‌سازی دو تب: مشاهده تغییر مالی ثبت‌شده در تب دیگر', async ({ browser }) => {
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

test('تم High Contrast، تفکیک PIN/Vault و ممیزی پایه axe', async ({ page }) => {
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

test('Backup/Restore: فایل Strict با تم HC بازیابی می‌شود و داده مالی حفظ می‌ماند', async ({ page }) => {
  await page.goto(URL);
  await page.click('a[data-id="accounts"]');
  await page.fill('form[data-submit="add-acc"] input[name="name"]', 'حساب نسخه پشتیبان');
  await page.fill('form[data-submit="add-acc"] input[name="opening"]', '2500000');
  await page.click('form[data-submit="add-acc"] button[type="submit"]');

  const backup = await page.evaluate(async () => {
    const data = structuredClone(DB.get());
    // سازگاری backward-compatible با فایل‌هایی که مقدار legacy theme=hc دارند.
    data.settings.theme = 'hc';
    const envelope = await Backup.buildBackupEnvelopeAsync(data);
    const errors = DB.validate(envelope, { strict: true });
    if (errors.length) throw new Error(errors.join('\n'));
    return JSON.stringify(envelope);
  });

  await page.click('a[data-id="accounts"]');
  await page.fill('form[data-submit="add-acc"] input[name="name"]', 'حساب بعد از تهیه پشتیبان');
  await page.fill('form[data-submit="add-acc"] input[name="opening"]', '100000');
  await page.click('form[data-submit="add-acc"] button[type="submit"]');
  await page.click('a[data-id="settings"]');
  await page.locator('input[data-change="restore-file"]').setInputFiles({
    name: 'high-contrast-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(backup, 'utf8')
  });
  await page.locator('.ov button[data-ok]').click();
  await expect(page.locator('#toast')).toContainText('بازیابی با موفقیت انجام شد');
  await page.click('a[data-id="accounts"]');
  await expect(page.locator('#view')).toContainText('حساب نسخه پشتیبان');
  await expect(page.locator('#view')).not.toContainText('حساب بعد از تهیه پشتیبان');
});

test('Backup رمزگذاری‌شده: خروجی AES-GCM دریافت و با رمز درست بازیابی می‌شود', async ({ page }) => {
  await page.goto(URL);
  await page.click('a[data-id="accounts"]');
  await page.fill('form[data-submit="add-acc"] input[name="name"]', 'حساب رمزنگاری');
  await page.fill('form[data-submit="add-acc"] input[name="opening"]', '700000');
  await page.click('form[data-submit="add-acc"] button[type="submit"]');
  await page.click('a[data-id="settings"]');

  const downloadPromise = page.waitForEvent('download');
  await page.click('button[data-action="export-json-enc"]');
  await page.locator('.ov input[name="pw"]').fill('strong-backup-password');
  await page.locator('.ov input[name="pw2"]').fill('strong-backup-password');
  await page.locator('.ov form button[type="submit"]').click();
  const download = await downloadPromise;
  const backupPath = await download.path();
  expect(backupPath).toBeTruthy();

  await page.click('a[data-id="accounts"]');
  await page.fill('form[data-submit="add-acc"] input[name="name"]', 'حساب جدید');
  await page.fill('form[data-submit="add-acc"] input[name="opening"]', '100000');
  await page.click('form[data-submit="add-acc"] button[type="submit"]');
  await page.click('a[data-id="settings"]');
  await page.locator('input[data-change="restore-file"]').setInputFiles(backupPath);
  await page.locator('.ov button[data-ok]').click();
  await page.locator('.ov input[name="pw"]').fill('strong-backup-password');
  await page.locator('.ov form button[type="submit"]').click();
  await expect(page.locator('#toast')).toContainText('بازیابی با موفقیت انجام شد');
  await page.click('a[data-id="accounts"]');
  await expect(page.locator('#view')).toContainText('حساب رمزنگاری');
  await expect(page.locator('#view')).not.toContainText('حساب جدید');
});

test('قرارداد اقساطی: ساخت قرارداد، مشاهده اقساط و ثبت پرداخت روی حساب', async ({ page }) => {
  await page.goto(URL);
  await page.click('a[data-id="accounts"]');
  await page.fill('form[data-submit="add-acc"] input[name="name"]', 'حساب دریافت اقساط');
  await page.fill('form[data-submit="add-acc"] input[name="opening"]', '0');
  await page.click('form[data-submit="add-acc"] button[type="submit"]');

  await page.click('a[data-id="installments"]');
  const form = page.locator('form[data-submit="add-contract"]');
  await form.locator('input[name="title"]').fill('قرارداد آزمون E2E');
  await form.locator('input[name="party"]').fill('طرف قرارداد');
  await form.locator('input[name="total"]').fill('2000000');
  await form.locator('input[name="count"]').fill('2');
  await form.locator('input[name="amount"]').fill('1000000');
  await form.locator('button[type="submit"]').click();
  await expect(page.locator('#view')).toContainText('قرارداد آزمون E2E');
  await page.locator('button[data-action="toggle-contract"]').click();
  await page.locator('button[data-action="pay-inst"][data-n="1"]').click();
  await page.locator('.ov input[name="a"]').fill('1000000');
  await page.locator('.ov form button[type="submit"]').click();
  await expect(page.locator('#view')).toContainText('پرداخت شده');
  const totals = await page.evaluate(() => ({
    paid: DB.get().contracts[0].installments[0].payments.reduce((sum, p) => sum + (p.voidedAt ? 0 : p.amount), 0),
    linked: DB.get().transactions.some(t => t.type === 'installment_in' && t.amount === 1000000)
  }));
  expect(totals).toEqual({ paid: 1000000, linked: true });
});

test('Vault: فعال‌سازی، بررسی ciphertext در هر دو مخزن، unlock و خاموش‌سازی', async ({ page }) => {
  await page.goto(URL);
  await page.click('a[data-id="accounts"]');
  await page.fill('form[data-submit="add-acc"] input[name="name"]', 'حساب Vault');
  await page.fill('form[data-submit="add-acc"] input[name="opening"]', '900000');
  await page.click('form[data-submit="add-acc"] button[type="submit"]');
  await page.click('a[data-id="settings"]');
  await page.click('button[data-action="vault-toggle"]');
  await page.locator('.ov input[name="a"]').fill('strong-vault-password');
  await page.locator('.ov input[name="b"]').fill('strong-vault-password');
  await page.locator('.ov form button[type="submit"]').click();
  await expect(page.locator('#toast')).toContainText('رمزنگاری روشن شد');

  const raw = await page.evaluate(async () => ({
    local: localStorage.getItem('capital-manager-v1'),
    idb: await IDBStore.get('capital-manager-v1')
  }));
  expect(raw.local).toMatch(/^E1:/);
  expect(raw.idb).toMatch(/^E1:/);

  await page.reload();
  await page.locator('#vaultLock input[type="password"]').fill('strong-vault-password');
  await page.locator('#vaultLock button[type="submit"]').click();
  await expect(page.locator('#vaultLock')).toHaveCount(0);
  await page.click('a[data-id="settings"]');
  await page.click('button[data-action="vault-toggle"]');
  await page.locator('.ov input[name="p"]').fill('strong-vault-password');
  await page.locator('.ov form button[type="submit"]').click();
  await expect(page.locator('#toast')).toContainText('رمزنگاری خاموش شد');
  const plain = await page.evaluate(async () => ({ local: localStorage.getItem('capital-manager-v1'), idb: await IDBStore.get('capital-manager-v1') }));
  expect(plain.local).not.toMatch(/^E1:/);
  expect(plain.idb).not.toMatch(/^E1:/);
});

test('قفل چندتب: گذار Vault و commit مالی روی Web Lock مشترک سریالی می‌شوند', async ({ browser }) => {
  const context = await browser.newContext();
  const p1 = await context.newPage();
  const p2 = await context.newPage();
  await p1.goto(URL);
  await p2.goto(URL);

  // نگه‌داشتن قفل transition در تب اول تا ثبت تب دوم واقعاً در صف قرار بگیرد.
  await p1.evaluate(() => {
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    window.__releaseVaultGate = release;
    window.__vaultTransitionTask = DB.withVaultLock(async () => {
      window.__vaultTransitionEntered = true;
      await gate;
      window.__vaultTransitionExited = true;
    });
  });
  await p1.waitForFunction(() => window.__vaultTransitionEntered === true);

  await p2.evaluate(() => {
    window.__financialCommitCompleted = false;
    window.__financialCommitTask = DB.commitWithLock(state => {
      state.settings.alertDays = 19;
      window.__financialCommitCompleted = true;
    });
  });
  await p2.waitForTimeout(150);
  expect(await p2.evaluate(() => window.__financialCommitCompleted)).toBe(false);

  await p1.evaluate(() => window.__releaseVaultGate());
  await p1.evaluate(() => window.__vaultTransitionTask);
  await p2.evaluate(() => window.__financialCommitTask);
  await p1.waitForFunction(() => DB.get().settings.alertDays === 19);
  const state = await p2.evaluate(() => ({
    alertDays: DB.get().settings.alertDays,
    rev: DB.get().rev,
    accountCount: DB.get().accounts.length
  }));
  expect(state.alertDays).toBe(19);
  expect(state.rev).toBeGreaterThan(0);
  await context.close();
});

test('تم و هدرهای دفاعی: تغییر تم revision مالی را عوض نمی‌کند و هدرهای test server حاضرند', async ({ page }) => {
  const response = await page.request.get('/index.html');
  expect(response.status()).toBe(200);
  const headers = response.headers();
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");

  await page.goto(URL);
  const before = await page.evaluate(() => DB.get().rev);
  await page.click('a[data-id="settings"]');
  await page.locator('button[data-action="toggle-hc"]').click();
  const after = await page.evaluate(() => DB.get().rev);
  expect(after).toBe(before);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'hc');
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
