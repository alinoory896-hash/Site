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

test('database.js متد flushIDB و هشدارهای rollback در Vault را دارد', () => {
  const db = read('js/database.js');
  assert.ok(db.includes('flushIDB:'));
  assert.ok(db.includes('Vault enable rollback error:'));
  assert.ok(db.includes('Vault disable rollback error:'));
});

test('views.js بنر یادآوری پشتیبان‌گیری ۱۴ روزه و دکمه چاپ/ذخیره PDF را دارد', () => {
  const views = read('js/views.js');
  assert.ok(views.includes('function backupReminderBanner()'));
  assert.ok(views.includes('ageDays < 14'));
  assert.ok(views.includes('data-action="print"'));
});

test('نسخه sw.js برابر v65.1 و package.json برابر 65.1.0 است', () => {
  assert.ok(read('sw.js').includes("CACHE_PREFIX + 'v65.1'"));
  assert.ok(read('package.json').includes('"version": "65.1.0"'));
});

console.log(`\nنتیجه p18-v65-audit: ${pass} موفق، ${fail} ناموفق`);
if (fail > 0) process.exit(1);
