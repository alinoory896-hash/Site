require('./_appsrc');
/* تست‌های UI/UX فاز P6: کنتراست WCAG، دسترس‌پذیری، زنجیره z-index، حالت حریم خصوصی و ابزارهای سریع */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'css/style.css'), 'utf8');
const app = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

function lum(hex) {
  const c = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map(i => {
    const v = parseInt(c.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(fg, bg) {
  const a = lum(fg), b = lum(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('✓', name); }
  catch (e) { fail++; console.error('✗', name, '→', e.message); }
}

test('P6-1: z-index پیام #toast بالاتر از .lock-screen است', () => {
  const t = css.match(/#toast\{[^}]*z-index:(\d+)/);
  const l = css.match(/\.lock-screen\{[^}]*z-index:(\d+)/);
  assert.ok(t && l, 'مقادیر z-index یافت نشدند');
  assert.ok(Number(t[1]) > Number(l[1]), `#toast (${t[1]}) باید بزرگ‌تر از .lock-screen (${l[1]}) باشد`);
});

test('P6-2: کنتراست رنگ --mut و --gold-d روی سفید >= 4.5 (WCAG AA)', () => {
  const mut = css.match(/--mut:(#[0-9a-fA-F]{6})/);
  const goldD = css.match(/--gold-d:(#[0-9a-fA-F]{6})/);
  assert.ok(mut && goldD);
  assert.ok(contrast(mut[1], '#FFFFFF') >= 4.5, `--mut contrast=${contrast(mut[1], '#FFFFFF').toFixed(2)}`);
  assert.ok(contrast(goldD[1], '#FFFFFF') >= 4.5, `--gold-d contrast=${contrast(goldD[1], '#FFFFFF').toFixed(2)}`);
});

test('P6-3: لینک‌های #nav a و #tabs a بدون underline هستند', () => {
  assert.match(css, /#nav a\{[^}]*text-decoration:none/);
  assert.match(css, /#tabs a\{[^}]*text-decoration:none/);
});

test('P6-4: textarea در موبایل font-size:16px دارد', () => {
  assert.match(css, /input,select,textarea\{font-size:16px\}/);
});

test('P6-5: index.html دارای skip-link و دکمه searchClear و privacyBtn است', () => {
  assert.match(html, /class="skip-link" href="#view"/);
  assert.match(html, /id="searchClear"/);
  assert.match(html, /id="privacyBtn"/);
});

test('P6-6: ناوبری دسکتاپ و موبایل aria-current="page" تنظیم می‌کند', () => {
  assert.ok((app.match(/aria-current="page"/g) || []).length >= 2);
});

test('P6-7: صفحه قفل PIN دارای #pinError درون‌فرمی و شمارنده معکوس است', () => {
  assert.match(app, /id="pinError"/);
  assert.match(app, /startCountdown/);
});

test('P6-8: داشبورد حالت خالی کارت راهنمای ۳مرحله‌ای دارد و گزارش‌ها بازه‌های آماده دارند', () => {
  assert.match(app, /onboard-steps/);
  assert.match(app, /rep-preset/);
  assert.match(sw, /'v65.2.3'/);
});

console.log(`\nنتیجه P6: ${pass} موفق، ${fail} ناموفق`);
process.exit(fail ? 1 : 0);
