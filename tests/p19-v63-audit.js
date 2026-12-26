/* تست‌های رگرسیون نسخه v65 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('✓', name); }
  catch (e) { fail++; console.error('✗', name, '—', e.message); }
}

test('boot.js رویداد pagehide را به DB.flushIDB متصل کرده است', () => {
  const boot = read('js/boot.js');
  assert.ok(boot.includes("addEventListener('pagehide'"));
  assert.ok(boot.includes('DB.flushIDB()'));
});

test('views.js کارت مقایسه سالانه و نمایش برچسب تراکنش را دارد', () => {
  const views = read('js/views.js');
  assert.ok(views.includes('مقایسه سال جاری'));
  assert.ok(views.includes('برچسب‌ها'));
});

test('نسخه sw.js برابر v65.2.2 و package.json برابر 65.2.2 است', () => {
  assert.ok(read('sw.js').includes("CACHE_PREFIX + 'v65.2.2'"));
  assert.ok(read('package.json').includes('"version": "65.2.2"'));
});

console.log(`\nنتیجه p19-v65-audit: ${pass} موفق، ${fail} ناموفق`);
if (fail > 0) process.exit(1);
